/**
 * Lot fabric generator, v1 (SPEC section 7.3). For rectilinear blocks:
 *  1. Find the block's street-fronting edges (edges that face a right-of-way).
 *  2. Turn the block so its main frontage runs along x. A block with street
 *     frontage on both long sides splits at mid-depth; otherwise lots run the
 *     full depth.
 *  3. Walk each frontage strip and place typology modules (a detached lot, a
 *     semi-detached pair, a townhouse row), always choosing the typology
 *     furthest below its mix target, until the strip is full; spread the
 *     leftover across the strip's lots so nothing is wasted.
 *  4. Cut lots perpendicular to the frontage, place the building envelope
 *     from the setbacks, and check every lot against the rules.
 *
 * Every dimension comes from the ruleset (frontage, area, setbacks, building
 * depth and length) or from the user's design choices (target frontage,
 * townhouse row length). Pure function.
 */
import {
  bounds, centroid, difference, intersection, pointInPolygon, polygon, polygonArea, pt, rect, rotatePolygon, union,
  type Polygon, type Pt,
} from '../../geometry/index.ts';
import {
  check, resolve, resolveIfApplicable, resolveParameter, type ComplianceMode, type LoadedRuleset, type Requirement,
  type ResolveOptions, type Violation,
} from '../../rules/index.ts';

export type TypologyKind = 'detached' | 'semi-detached' | 'townhouse';

export interface Typology {
  id: string;
  kind: TypologyKind;
  label?: string;
  /** Zone the typology is placed in (by-law zone code, e.g. RD, RS, RT). */
  zone: string;
  /** Zone label values from the zoning map (0 when absent). */
  labelFrontage?: number;
  labelArea?: number;
  /** Lot Coverage Overlay value (0 when absent). */
  overlayCoverage?: number;
  /** The frontage the designer wants per lot; never below the by-law minimum unless in relief mode. */
  targetFrontage?: number;
  /** Townhouse only: units per row, and whether each unit has its own driveway. */
  unitsPerRow?: { min: number; max: number };
  individualDriveway?: boolean;
  /** Target share in the mix, any positive numbers (normalised). */
  share: number;
}

export type MixBasis = 'units' | 'frontage' | 'lots';

export interface LotInput {
  blocks: Polygon[];
  /** Right-of-way polygons: block edges facing these are street frontage. */
  row: Polygon[];
  typologies: Typology[];
  mixBasis: MixBasis;
  rules: LoadedRuleset;
  mode: ComplianceMode;
  resolveOptions?: ResolveOptions;
  /** Lots drawn or pinned by hand; generation works around them. */
  pinned?: Polygon[];
  /** First lot number. */
  startNumber?: number;
}

export interface Lot {
  id: string;
  number: number;
  block: number;
  typology: string;
  kind: TypologyKind;
  zone: string;
  polygon: Polygon;
  envelope: Polygon | null;
  frontage: number;
  depth: number;
  area: number;
  corner: boolean;
  units: number;
  status: 'pass' | 'relief';
  requirements: Record<string, Requirement>;
  violations: Violation[];
}

export interface MixRow {
  typology: string;
  target: number;
  achieved: number;
  units: number;
  lots: number;
  frontage: number;
}

export interface LotResult {
  lots: Lot[];
  remnants: { polygon: Polygon; reason: string }[];
  mix: MixRow[];
  /** Largest gap between achieved and target share, percentage points. */
  maxMixGap: number;
  metrics: { lots: number; units: number; blockArea: number; lotArea: number; unitsPerHa: number };
  violations: Violation[];
  notes: string[];
}

interface Strip {
  block: number;
  poly: Polygon;          // in the rotated frame
  theta: number;          // rotation back to world
  pivot: Pt;
  front: number;          // y of the front lot line
  back: number;           // y of the rear lot line
  facesDown: boolean;     // street below (front at min y)
  x0: number; x1: number;
  cornerLeft: boolean;
  cornerRight: boolean;
}

interface Sizing {
  typology: Typology;
  frontageReq: Requirement;
  width: number;          // per-lot width before stretching
  module: number;         // lots per module (1, 2, or units per row)
  violations: Violation[];
}

const SIDE_TOL = 10 * Math.PI / 180; // edges within 10 degrees count as parallel to the frontage

export function generateLots(input: LotInput): LotResult {
  const { rules, mode, typologies } = input;
  const opts = input.resolveOptions ?? {};
  const notes: string[] = [];
  const rowUnion = union(input.row);
  const totalShare = typologies.reduce((s, t) => s + Math.max(0, t.share), 0) || 1;
  const target = new Map(typologies.map((t) => [t.id, Math.max(0, t.share) / totalShare]));

  const strips: Strip[] = [];
  const remnants: LotResult['remnants'] = [];
  input.blocks.forEach((b, bi) => {
    const usable = input.pinned?.length ? difference([b], input.pinned) : [b];
    for (const piece of usable) {
      const s = stripsOf(piece, rowUnion, bi + 1);
      if (!s.length) remnants.push({ polygon: piece, reason: 'No street frontage' });
      strips.push(...s);
    }
  });

  const placed: { strip: Strip; t: Typology; units: number; lots: { x0: number; x1: number; openLeft: boolean; openRight: boolean }[] }[] = [];
  const achieved = new Map<string, number>(typologies.map((t) => [t.id, 0]));
  const weight = (t: Typology, lots: number, width: number) => (input.mixBasis === 'frontage' ? lots * width : lots);

  // Longest strips first, so the big runs set the mix and short ones top it up.
  const order = [...strips].sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0));
  for (const strip of order) {
    const depth = Math.abs(strip.back - strip.front);
    const sizing = typologies.filter((t) => t.share > 0).map((t) => size(t, depth, rules, mode, opts));
    let x = strip.x0;
    const stripLots: typeof placed = [];
    for (;;) {
      const remaining = strip.x1 - x;
      const total = [...achieved.values()].reduce((s, v) => s + v, 0);
      const candidates = sizing
        .map((s) => ({ s, n: moduleFor(s, remaining) }))
        .filter((c) => c.n > 0)
        .sort((a, b) => deficit(b.s.typology) - deficit(a.s.typology));
      function deficit(t: Typology) { return (target.get(t.id) ?? 0) - (total ? (achieved.get(t.id) ?? 0) / total : 0); }
      const pick = candidates[0];
      if (!pick) break;
      const { s, n } = pick;
      const lots = Array.from({ length: n }, (_, k) => ({
        x0: x + k * s.width, x1: x + (k + 1) * s.width,
        openLeft: s.typology.kind === 'detached' || k === 0,
        openRight: s.typology.kind === 'detached' || k === n - 1,
      }));
      stripLots.push({ strip, t: s.typology, units: n, lots });
      achieved.set(s.typology.id, (achieved.get(s.typology.id) ?? 0) + weight(s.typology, n, s.width));
      x += n * s.width;
    }
    // Spread the leftover so the strip is fully used.
    const all = stripLots.flatMap((m) => m.lots);
    if (!all.length) { remnants.push({ polygon: rotatePolygon(strip.poly, strip.theta, strip.pivot), reason: 'Frontage too short for any typology' }); continue; }
    const extra = (strip.x1 - x) / all.length;
    let shift = 0;
    for (const l of all) { l.x0 += shift; shift += extra; l.x1 += shift; }
    if (input.mixBasis === 'frontage') {
      for (const m of stripLots) achieved.set(m.t.id, (achieved.get(m.t.id) ?? 0) + extra * m.lots.length);
    }
    placed.push(...stripLots);
  }

  // Cut, envelope and check each lot, in block then strip order.
  const lots: Lot[] = [];
  let number = input.startNumber ?? 1;
  const sorted = [...placed].sort((a, b) => a.strip.block - b.strip.block || strips.indexOf(a.strip) - strips.indexOf(b.strip) || a.lots[0]!.x0 - b.lots[0]!.x0);
  for (const m of sorted) {
    const { strip, t } = m;
    m.lots.forEach((l, k) => {
      const corner = (k === 0 && l.openLeft && Math.abs(l.x0 - strip.x0) < 1e-6 && strip.cornerLeft) || (l.openRight && Math.abs(l.x1 - strip.x1) < 1e-6 && strip.cornerRight);
      lots.push(buildLot(strip, t, l, corner, number++, rules, mode, opts));
    });
  }

  const unitsBy = new Map<string, number>(), lotsBy = new Map<string, number>(), frontBy = new Map<string, number>();
  for (const l of lots) {
    unitsBy.set(l.typology, (unitsBy.get(l.typology) ?? 0) + l.units);
    lotsBy.set(l.typology, (lotsBy.get(l.typology) ?? 0) + 1);
    frontBy.set(l.typology, (frontBy.get(l.typology) ?? 0) + l.frontage);
  }
  const basisOf = (id: string) => (input.mixBasis === 'frontage' ? frontBy.get(id) ?? 0 : input.mixBasis === 'lots' ? lotsBy.get(id) ?? 0 : unitsBy.get(id) ?? 0);
  const basisTotal = typologies.reduce((s, t) => s + basisOf(t.id), 0) || 1;
  const mix: MixRow[] = typologies.map((t) => ({
    typology: t.id, target: (target.get(t.id) ?? 0) * 100, achieved: (basisOf(t.id) / basisTotal) * 100,
    units: unitsBy.get(t.id) ?? 0, lots: lotsBy.get(t.id) ?? 0, frontage: frontBy.get(t.id) ?? 0,
  }));
  const maxMixGap = Math.max(0, ...mix.map((r) => Math.abs(r.achieved - r.target)));
  if (maxMixGap > 5) notes.push(`The mix is ${maxMixGap.toFixed(1)} points from target: frontage runs are too short to balance typologies with these module sizes.`);
  if (remnants.length) notes.push(`${remnants.length} remnant area(s) with no lots: assign them as walkway, landscape or a future development block.`);
  notes.push('Lot depth is measured perpendicular to the frontage; curved frontages, lanes and through-lot rules are not handled yet.');

  const blockArea = input.blocks.reduce((s, b) => s + polygonArea(b), 0);
  const units = lots.reduce((s, l) => s + l.units, 0);
  return {
    lots, remnants, mix, maxMixGap,
    metrics: { lots: lots.length, units, blockArea, lotArea: lots.reduce((s, l) => s + l.area, 0), unitsPerHa: blockArea ? units / (blockArea / 10000) : 0 },
    violations: lots.flatMap((l) => l.violations),
    notes,
  };
}

// ---------------------------------------------------------------------------


/** Split a block into frontage strips in a rotated frame. */
function stripsOf(block: Polygon, row: Polygon[], blockNo: number): Strip[] {
  const ring = block.outer;
  const fronting: { a: Pt; b: Pt; len: number; dir: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    // Outward normal of a CCW ring is (dy, -dx); probe just outside the edge midpoint.
    const m = pt((a.x + b.x) / 2 + ((b.y - a.y) / len) * 0.05, (a.y + b.y) / 2 - ((b.x - a.x) / len) * 0.05);
    if (row.some((r) => pointInPolygon(m, r))) fronting.push({ a, b, len, dir: Math.atan2(b.y - a.y, b.x - a.x) });
  }
  if (!fronting.length) return [];
  const main = [...fronting].sort((u, v) => v.len - u.len)[0]!;
  const pivot = centroid(ring);
  const theta = main.dir;
  const rot = rotatePolygon(block, -theta, pivot);
  const bb = bounds(rot.outer);
  const rp = (p: Pt) => rotatePolygon({ outer: [p], holes: [] }, -theta, pivot).outer[0]!;
  const parallel = (d: number) => { const a = Math.abs(((d - theta) % Math.PI + Math.PI) % Math.PI); return a < SIDE_TOL || a > Math.PI - SIDE_TOL; };
  let down = false, up = false, left = false, right = false;
  for (const f of fronting) {
    const pa = rp(f.a), pb = rp(f.b), my = (pa.y + pb.y) / 2, mx = (pa.x + pb.x) / 2;
    if (parallel(f.dir)) { if (my < (bb.minY + bb.maxY) / 2) down = true; else up = true; }
    else if (mx < (bb.minX + bb.maxX) / 2) left = true; else right = true;
  }
  const make = (y0: number, y1: number, facesDown: boolean): Strip | null => {
    const parts = intersection([rot], [rect(bb.minX - 1, y0, bb.maxX + 1, y1)]);
    if (!parts.length) return null;
    const poly = parts.sort((p, q) => polygonArea(q) - polygonArea(p))[0]!;
    const pb = bounds(poly.outer);
    // Frontage run: x extent along the front line (a hair inside the strip).
    const yf = facesDown ? pb.minY + 0.01 : pb.maxY - 0.01;
    const run = intersection([poly], [rect(pb.minX - 1, yf - 0.005, pb.maxX + 1, yf + 0.005)]).map((p) => bounds(p.outer));
    const x0 = run.length ? Math.min(...run.map((r) => r.minX)) : pb.minX;
    const x1 = run.length ? Math.max(...run.map((r) => r.maxX)) : pb.maxX;
    return { block: blockNo, poly, theta, pivot, front: facesDown ? pb.minY : pb.maxY, back: facesDown ? pb.maxY : pb.minY, facesDown, x0, x1, cornerLeft: left, cornerRight: right };
  };
  const mid = (bb.minY + bb.maxY) / 2;
  const out = down && up ? [make(bb.minY, mid, true), make(mid, bb.maxY, false)] : [make(bb.minY, bb.maxY, down || !up)];
  return out.filter((s): s is Strip => !!s);
}

function inputsFor(t: Typology, extra: Record<string, number | string | boolean> = {}) {
  return {
    zone: t.zone, typology: t.kind, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
    individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0, ...extra,
  };
}

/**
 * Rule value for a role: the by-law requirement (checked against) and the
 * value to build with. An override is a proposed value: as-of-right ignores
 * it, flex accepts it only within the rule, relief accepts it and logs it.
 */
function param(rules: LoadedRuleset, ruleId: string, ctx: Record<string, number | string | boolean>, mode: ComplianceMode, opts: ResolveOptions, ref: string) {
  const rule = resolve(rules, ruleId, ctx, { settings: opts.settings });
  const proposed = resolve(rules, ruleId, ctx, opts);
  const r = resolveParameter(rule, proposed.overriddenBy ? proposed.value : undefined, mode, ref);
  return { rule, value: r.value, violation: r.violation };
}

/** Lot width for a typology in a strip of the given depth. */
function size(t: Typology, depth: number, rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions): Sizing {
  const ctx = inputsFor(t);
  const f = param(rules, 'lot.frontage.min', ctx, mode, opts, t.id);
  const areaReq = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: f.rule.value }, { settings: opts.settings });
  const design = t.targetFrontage ?? f.value;
  const areaWidth = depth > 0 ? areaReq.value / depth : 0;
  // As-of-right and flex never go below the minimum frontage or the width that meets minimum area.
  // Relief builds what is asked (an override or a target below the minimum); each lot logs the deviation.
  const width = mode === 'relief' ? design : Math.max(design, f.rule.value, areaWidth);
  const module = t.kind === 'semi-detached' ? 2 : t.kind === 'townhouse' ? (t.unitsPerRow?.max ?? 6) : 1;
  return { typology: t, frontageReq: f.rule, width: width > 0 ? width : f.rule.value, module, violations: [] };
}

/** How many lots of this typology to place in the remaining run (0 if none fit). */
function moduleFor(s: Sizing, remaining: number): number {
  const fit = Math.floor((remaining + 1e-9) / s.width);
  if (s.typology.kind === 'townhouse') {
    const min = s.typology.unitsPerRow?.min ?? 3;
    return fit >= min ? Math.min(fit, s.module) : 0;
  }
  return fit >= s.module ? s.module : 0;
}

function buildLot(
  strip: Strip, t: Typology, l: { x0: number; x1: number; openLeft: boolean; openRight: boolean }, corner: boolean, number: number,
  rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions,
): Lot {
  const id = `L${number}`;
  const yLo = Math.min(strip.front, strip.back), yHi = Math.max(strip.front, strip.back);
  const cut = intersection([strip.poly], [rect(l.x0, yLo - 1, l.x1, yHi + 1)]);
  const poly = cut.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? rect(l.x0, yLo, l.x1, yHi);
  const frontage = l.x1 - l.x0;
  const depth = yHi - yLo;
  const area = polygonArea(poly);
  const ctx = inputsFor(t);
  const ruleOnly = { settings: opts.settings };
  const req: Record<string, Requirement> = {};
  const violations: Violation[] = [];
  req.frontage = resolve(rules, 'lot.frontage.min', ctx, ruleOnly);
  const fr = req.frontage.value;
  req.area = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: fr }, ruleOnly);
  const v1 = check(req.frontage, frontage, id); if (v1) violations.push(v1);
  const v2 = check(req.area, area, id); if (v2) violations.push(v2);
  // Setbacks shape the envelope: build with the proposed value the mode allows, log relief.
  const setback = (role: string, ruleId: string, c: Record<string, number | string | boolean>) => {
    const p = param(rules, ruleId, c, mode, opts, id);
    req[role] = p.rule;
    if (p.violation) violations.push(p.violation);
    return p.value;
  };
  const frontSet = setback('front', 'lot.setback.front.min', { zone: t.zone, neighbourAverage: 0 });
  const rearSet = setback('rear', 'lot.setback.rear.min', { zone: t.zone, lotDepth: depth });
  const sideSet = setback('side', 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: fr });
  const has = (id: string) => rules.rules.has(id);
  const sideStreet = corner && has('lot.setback.sideStreet.min') ? resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, frontageRequired: fr, adjacentLotFrontsSideStreet: false }, ruleOnly) : null;
  if (sideStreet) req.sideStreet = sideStreet;
  const depthMax = !has('building.depth.max') ? null : resolveIfApplicable(rules, 'building.depth.max', { zone: t.zone, frontageRequired: fr }, ruleOnly);
  const lengthMax = !has('building.length.max') ? null : resolveIfApplicable(rules, 'building.length.max', { zone: t.zone, frontageRequired: fr }, ruleOnly);
  const coverage = !has('lot.coverage.max') ? null : resolveIfApplicable(rules, 'lot.coverage.max', ctx, ruleOnly);
  if (depthMax) req.depthMax = depthMax;
  if (lengthMax) req.lengthMax = lengthMax;
  if (coverage) req.coverage = coverage;

  // Envelope in the strip frame: front and rear setbacks along y, side yards on open sides.
  const sideL = l.openLeft ? (corner && l.x0 === strip.x0 && sideStreet ? sideStreet.value : sideSet) : 0;
  const sideR = l.openRight ? (corner && l.x1 === strip.x1 && sideStreet ? sideStreet.value : sideSet) : 0;
  const frontY = strip.facesDown ? yLo + frontSet : yHi - frontSet;
  let backY = strip.facesDown ? yHi - rearSet : yLo + rearSet;
  const limit = Math.min(depthMax?.value ?? Infinity, lengthMax?.value ?? Infinity);
  if (Number.isFinite(limit)) backY = strip.facesDown ? Math.min(backY, frontY + limit) : Math.max(backY, frontY - limit);
  const ex0 = l.x0 + sideL, ex1 = l.x1 - sideR;
  let envelope: Polygon | null = null;
  if (ex1 > ex0 + 1e-6 && (strip.facesDown ? backY > frontY : frontY > backY)) {
    const e = intersection([poly], [rect(ex0, Math.min(frontY, backY), ex1, Math.max(frontY, backY))]);
    envelope = e.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? null;
  }

  const back = (p: Polygon) => rotatePolygon(p, strip.theta, strip.pivot);
  return {
    id, number, block: strip.block, typology: t.id, kind: t.kind, zone: t.zone,
    polygon: back(polygon(poly.outer, poly.holes)), envelope: envelope ? back(envelope) : null,
    frontage, depth, area, corner, units: 1,
    status: violations.length ? 'relief' : 'pass', requirements: req, violations,
  };
}
