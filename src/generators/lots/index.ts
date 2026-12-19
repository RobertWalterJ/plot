/**
 * Lot fabric generator (SPEC section 7.3).
 *
 *  1. Find each block's street-fronting edges (edges that face a right-of-way).
 *     A block with street frontage on both long sides splits at mid-depth into
 *     two strips; otherwise one strip runs the full depth.
 *  2. In each strip, follow the frontage at the line where the by-law measures
 *     frontage (Toronto: the required front yard setback, 800.50(445)).
 *  3. Walk that line and place typology modules (a detached lot, a
 *     semi-detached pair, a townhouse row), always choosing the typology
 *     furthest below its mix target; spread the leftover across the strip.
 *  4. Cut side lot lines perpendicular to the frontage, so angled and curved
 *     frontages work; end lots take in irregular block ends.
 *  5. Measure each lot as the by-law defines it (frontage across the lot
 *     centreline at the setback, depth along the centreline), merge any lot
 *     that falls short into its neighbour, and flag what still cannot work.
 *  6. Place the building envelope from the setbacks and check every lot.
 *
 * Every dimension comes from the ruleset or the user's design choices.
 * Pure function.
 */
import {
  bufferLine, chordLength, difference, halfPlane, intersection, pointInPolygon, polygonArea, pt, union,
  type Polygon, type Pt,
} from '../../geometry/index.ts';
import {
  check, effectiveSettings, resolve, resolveIfApplicable, resolveParameter, type ComplianceMode, type LoadedRuleset, type Requirement,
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
  /** Design choice: deepest lot to cut from a street (m). Land beyond it is left as back land. */
  maxLotDepth?: number;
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
  /** Measured as the ruleset's frontage option says. */
  frontage: number;
  /** Measured along the lot centreline. */
  depth: number;
  area: number;
  corner: boolean;
  units: number;
  /** Merged with a neighbour that fell below a minimum. */
  merged: boolean;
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

/** A frontage strip: world coordinates. */
interface Strip {
  block: number;
  poly: Polygon;
  /** The frontage chain, in the strip ring's direction (interior on the left). */
  front: Pt[];
  /** Is each end of the strip's frontage on a flanking street (a corner)? */
  cornerStart: boolean;
  cornerEnd: boolean;
}

/** A polyline with arc-length lookup. */
interface Path { pts: Pt[]; cum: number[]; length: number }

interface Sizing { typology: Typology; width: number; module: number }

interface Slot { s0: number; s1: number; t: Typology; openStart: boolean; openEnd: boolean; merged: boolean }

const FAR = 1e4;                     // length used to extend construction lines (m)

export function generateLots(input: LotInput): LotResult {
  const { rules, mode, typologies } = input;
  const opts = input.resolveOptions ?? {};
  const notes: string[] = [];
  const rowUnion = union(input.row);
  const active = typologies.filter((t) => t.share > 0);
  const totalShare = active.reduce((s, t) => s + t.share, 0) || 1;
  const target = new Map(typologies.map((t) => [t.id, Math.max(0, t.share) / totalShare]));
  const settings = effectiveSettings(rules, opts.settings);
  const atLotLine = settings.frontageMeasurement === 'front-lot-line';

  const strips: Strip[] = [];
  const remnants: LotResult['remnants'] = [];
  input.blocks.forEach((b, bi) => {
    const usable = input.pinned?.length ? difference([b], input.pinned) : [b];
    for (const piece of usable) {
      if (polygonArea(piece) < 1e-6) continue;
      const back: Polygon[] = [];
      const s = stripsOf(piece, rowUnion, bi + 1, input.maxLotDepth ?? Infinity, back);
      if (!s.length) remnants.push({ polygon: piece, reason: 'No street frontage' });
      else for (const b2 of back) remnants.push({ polygon: b2, reason: 'Back land beyond the lot depth limit: a future development block, open space or a new street' });
      strips.push(...s);
    }
  });

  const achieved = new Map<string, number>(typologies.map((t) => [t.id, 0]));
  const credit = (t: Typology, lots: number, width: number) =>
    achieved.set(t.id, (achieved.get(t.id) ?? 0) + (input.mixBasis === 'frontage' ? lots * width : lots));

  const lots: Lot[] = [];
  const pending: { strip: Strip; slots: Slot[]; measure: Path; frontSet: number }[] = [];

  // Longest strips first, so the big runs set the mix and short ones top it up.
  const order = strips.map((s) => ({ s, len: pathOf(s.front).length })).sort((a, b) => b.len - a.len).map((x) => x.s);
  for (const strip of order) {
    const depth = stripDepth(strip);
    const frontSet = Math.max(0, ...active.map((t) => param(rules, 'lot.setback.front.min', { zone: t.zone, neighbourAverage: 0 }, mode, opts, t.id).value));
    const measure = measuringLine(strip, atLotLine ? 0 : frontSet);
    if (!measure) { remnants.push({ polygon: strip.poly, reason: 'Too shallow to reach the front yard setback' }); continue; }
    const sizing = active.map((t) => size(t, depth, rules, mode, opts));
    const slots: Slot[] = [];
    let s = 0;
    for (;;) {
      const remaining = measure.length - s;
      const total = [...achieved.values()].reduce((a, v) => a + v, 0);
      const deficit = (t: Typology) => (target.get(t.id) ?? 0) - (total ? (achieved.get(t.id) ?? 0) / total : 0);
      const pick = sizing.map((z) => ({ z, n: moduleFor(z, remaining) })).filter((c) => c.n > 0).sort((a, b) => deficit(b.z.typology) - deficit(a.z.typology))[0];
      if (!pick) break;
      const { z, n } = pick;
      for (let k = 0; k < n; k++) {
        const detached = z.typology.kind === 'detached';
        slots.push({ s0: s + k * z.width, s1: s + (k + 1) * z.width, t: z.typology, openStart: detached || k === 0, openEnd: detached || k === n - 1, merged: false });
      }
      credit(z.typology, n, z.width);
      s += n * z.width;
    }
    if (!slots.length) { remnants.push({ polygon: strip.poly, reason: 'Frontage too short for any typology' }); continue; }
    // Spread the leftover so the strip is fully used.
    const extra = (measure.length - s) / slots.length;
    let shift = 0;
    for (const sl of slots) { sl.s0 += shift; shift += extra; sl.s1 += shift; if (input.mixBasis === 'frontage') credit(sl.t, 0, 0); }
    if (input.mixBasis === 'frontage') for (const sl of slots) achieved.set(sl.t.id, (achieved.get(sl.t.id) ?? 0) + extra);
    pending.push({ strip, slots, measure, frontSet });
  }

  // Cut, measure, merge short lots, envelope and check; in block order.
  pending.sort((a, b) => a.strip.block - b.strip.block || strips.indexOf(a.strip) - strips.indexOf(b.strip));
  let number = input.startNumber ?? 1;
  for (const p of pending) {
    let built = cutStrip(p.strip, p.slots, p.measure, rules, mode, opts);
    // As-of-right never leaves a short lot: merge it into a neighbour, then re-cut.
    for (let guard = 0; mode !== 'relief' && guard < p.slots.length; guard++) {
      const bad = built.findIndex((b) => b.short);
      if (bad < 0 || p.slots.length < 2) break;
      const i = bad === p.slots.length - 1 ? bad - 1 : bad;
      const keep = bad === i ? p.slots[i + 1]! : p.slots[i]!;
      p.slots.splice(i, 2, { s0: p.slots[i]!.s0, s1: p.slots[i + 1]!.s1, t: keep.t, openStart: p.slots[i]!.openStart, openEnd: p.slots[i + 1]!.openEnd, merged: true });
      built = cutStrip(p.strip, p.slots, p.measure, rules, mode, opts);
    }
    for (const b of built) {
      if (b.short && mode !== 'relief') { if (b.lot.polygon.outer.length < 3) continue; remnants.push({ polygon: b.lot.polygon, reason: 'Below minimum frontage or area after merging: use as walkway or landscape, or merge by hand' }); continue; }
      lots.push({ ...b.lot, id: `L${number}`, number, violations: b.lot.violations.map((v) => ({ ...v, geometryRef: `L${number}` })) });
      number++;
    }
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
  const merged = lots.filter((l) => l.merged).length;
  if (merged) notes.push(`${merged} lot(s) were widened by merging a short lot at an irregular block end.`);
  notes.push('Lanes and through-lot rules are not handled yet.');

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
// Strips and paths

/** Is the edge a->b of a polygon facing a right-of-way? Probe just outside its midpoint. */
function fronts(a: Pt, b: Pt, row: Polygon[], interiorLeft: boolean): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-6) return false;
  const nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len; // right-hand normal
  const sgn = interiorLeft ? 1 : -1;
  const m = pt((a.x + b.x) / 2 + nx * 0.05 * sgn, (a.y + b.y) / 2 + ny * 0.05 * sgn);
  return row.some((r) => pointInPolygon(m, r));
}

/**
 * Split a block into frontage zones, one per run of street frontage. Each run
 * claims the land within the lot depth limit; where two runs face each other
 * across the block, each takes half. Runs are settled longest first, so at a
 * corner the main street's lots take the corner and the side street's lots
 * start behind them. Land no run reaches is back land.
 */
function stripsOf(block: Polygon, row: Polygon[], blockNo: number, maxDepth: number, back: Polygon[]): Strip[] {
  const chains = frontChains(block.outer, row).sort((a, b) => pathOf(b).length - pathOf(a).length);
  if (!chains.length) return [];
  const out: Strip[] = [];
  let left: Polygon[] = [block];
  for (const chain of chains) {
    // Distance to the run facing this one: cast inward from its midpoint.
    const path = pathOf(chain);
    const mid = at(path, path.length / 2);
    let facing = Infinity;
    for (const other of chains) {
      if (other === chain) continue;
      for (let i = 0; i + 1 < other.length; i++) {
        const d = rayHit(mid.p, mid.n, other[i]!, other[i + 1]!);
        if (d !== null && d < facing) facing = d;
      }
    }
    const reach = Math.min(maxDepth, facing / 2);
    const zone = Number.isFinite(reach)
      ? intersection(left, bufferLine(extendPath(chain, reach), reach))
      : left;
    left = difference(left, zone);
    for (const part of zone) {
      if (polygonArea(part) < 1e-6) continue;
      const s = frontChain(part, row);
      if (s) out.push({ block: blockNo, poly: part, ...s });
      else back.push(part);
    }
  }
  back.push(...left.filter((p) => polygonArea(p) > 1e-6));
  return out;
}

/** Distance along a ray from p (direction d) to segment ab, or null. */
function rayHit(p: Pt, d: Pt, a: Pt, b: Pt): number | null {
  const e = pt(b.x - a.x, b.y - a.y);
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
  const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
  return t > 1e-6 && u >= 0 && u <= 1 ? t : null;
}

/** Extend an open polyline at both ends by d along its end directions. */
function extendPath(pts: Pt[], d: number): Pt[] {
  const a = pts[0]!, b = pts[1]!, y = pts[pts.length - 2]!, z = pts[pts.length - 1]!;
  const ta = unit(pt(a.x - b.x, a.y - b.y)), tz = unit(pt(z.x - y.x, z.y - y.y));
  return [pt(a.x + ta.x * d, a.y + ta.y * d), ...pts, pt(z.x + tz.x * d, z.y + tz.y * d)];
}

/**
 * The longest frontage run of a zone, and whether a street-fronting edge
 * meets each of its ends at a corner (a flanking street).
 */
function frontChain(poly: Polygon, row: Polygon[]): { front: Pt[]; cornerStart: boolean; cornerEnd: boolean } | null {
  const r = poly.outer, n = r.length;
  const chains = frontChains(r, row);
  if (!chains.length) return null;
  const front = chains.sort((a, b) => pathOf(b).length - pathOf(a).length)[0]!;
  const same = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-9;
  const i0 = r.findIndex((p) => same(p, front[0]!));
  const i1 = r.findIndex((p) => same(p, front[front.length - 1]!));
  const cornerStart = i0 >= 0 && fronts(r[(i0 - 1 + n) % n]!, r[i0]!, row, true);
  const cornerEnd = i1 >= 0 && fronts(r[i1]!, r[(i1 + 1) % n]!, row, true);
  return { front, cornerStart, cornerEnd };
}

/** All runs of consecutive street-fronting edges that turn gently, in ring order. */
function frontChains(r: Pt[], row: Polygon[]): Pt[][] {
  const n = r.length;
  const isFront = r.map((a, i) => fronts(a, r[(i + 1) % n]!, row, true));
  if (!isFront.some(Boolean)) return [];
  const dirOf = (i: number) => Math.atan2(r[(i + 1) % n]!.y - r[i]!.y, r[(i + 1) % n]!.x - r[i]!.x);
  const gentle = (i: number, j: number) => { let d = Math.abs(dirOf(j) - dirOf(i)); if (d > Math.PI) d = 2 * Math.PI - d; return d < Math.PI / 3; };
  // Start at an edge that begins a run (its predecessor is not a gentle fronting edge).
  const starts: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n;
    if (isFront[i] && !(isFront[p] && gentle(p, i))) starts.push(i);
  }
  if (!starts.length) starts.push(isFront.indexOf(true)); // one closed run around the whole block
  return starts.map((st) => {
    const pts = [r[st]!];
    let i = st;
    for (let k = 0; k < n; k++) {
      pts.push(r[(i + 1) % n]!);
      const q = (i + 1) % n;
      if (q === st || !isFront[q] || !gentle(i, q)) break;
      i = q;
    }
    return pts;
  });
}

function pathOf(pts: Pt[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return { pts, cum, length: cum[cum.length - 1]! };
}

/** Point, unit tangent and inward (left) normal at arc length s. */
function at(path: Path, s: number): { p: Pt; t: Pt; n: Pt } {
  const { pts, cum } = path;
  let i = 0;
  while (i < pts.length - 2 && cum[i + 1]! < s) i++;
  const a = pts[i]!, b = pts[i + 1]!;
  const len = cum[i + 1]! - cum[i]! || 1;
  const u = Math.max(0, Math.min(1, (s - cum[i]!) / len));
  const t = pt((b.x - a.x) / len, (b.y - a.y) / len);
  // At a vertex, average the two segment directions so side lines bisect the bend.
  let tt = t;
  const eps = 1e-6;
  if (u < eps && i > 0) tt = avgDir(pts[i - 1]!, a, b);
  else if (u > 1 - eps && i + 2 < pts.length) tt = avgDir(a, b, pts[i + 2]!);
  return { p: pt(a.x + u * (b.x - a.x), a.y + u * (b.y - a.y)), t: tt, n: pt(-tt.y, tt.x) };
}

function avgDir(a: Pt, b: Pt, c: Pt): Pt {
  const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1, l2 = Math.hypot(c.x - b.x, c.y - b.y) || 1;
  const x = (b.x - a.x) / l1 + (c.x - b.x) / l2, y = (b.y - a.y) / l1 + (c.y - b.y) / l2;
  const l = Math.hypot(x, y) || 1;
  return pt(x / l, y / l);
}

/** Offset an open polyline to its left by d, mitring the bends. */
function offsetLeft(pts: Pt[], d: number): Pt[] {
  if (d === 0) return [...pts];
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]!, next = pts[Math.min(pts.length - 1, i + 1)]!;
    let t: Pt;
    if (i === 0) t = unit(pt(next.x - pts[0]!.x, next.y - pts[0]!.y));
    else if (i === pts.length - 1) t = unit(pt(pts[i]!.x - prev.x, pts[i]!.y - prev.y));
    else t = avgDir(prev, pts[i]!, next);
    let scale = 1;
    if (i > 0 && i < pts.length - 1) {
      const t1 = unit(pt(pts[i]!.x - prev.x, pts[i]!.y - prev.y));
      scale = 1 / Math.max(0.25, t1.x * t.x + t1.y * t.y); // mitre length, capped
    }
    out.push(pt(pts[i]!.x - t.y * d * scale, pts[i]!.y + t.x * d * scale));
  }
  return out;
}

const unit = (v: Pt) => { const l = Math.hypot(v.x, v.y) || 1; return pt(v.x / l, v.y / l); };

/**
 * The line along which lots are laid out and frontage is measured: the
 * frontage offset inward by d, extended at both ends and trimmed to the strip.
 */
function measuringLine(strip: Strip, d: number): Path | null {
  // A hair inside the lot line, so the line is inside the strip rather than on its edge.
  const off = offsetLeft(strip.front, Math.max(d, 1e-4));
  if (off.length < 2) return null;
  const a = off[0]!, b = off[1]!, y = off[off.length - 2]!, z = off[off.length - 1]!;
  const ta = unit(pt(a.x - b.x, a.y - b.y)), tz = unit(pt(z.x - y.x, z.y - y.y));
  const ext = [pt(a.x + ta.x * FAR, a.y + ta.y * FAR), ...off, pt(z.x + tz.x * FAR, z.y + tz.y * FAR)];
  // Keep the longest stretch of the extended line inside the strip.
  const path = pathOf(ext);
  const cuts = [0, path.length];
  for (let i = 0; i + 1 < ext.length; i++) {
    for (const r of [strip.poly.outer, ...strip.poly.holes]) {
      for (let j = 0; j < r.length; j++) {
        const x = segX(ext[i]!, ext[i + 1]!, r[j]!, r[(j + 1) % r.length]!);
        if (x !== null) cuts.push(path.cum[i]! + x * (path.cum[i + 1]! - path.cum[i]!));
      }
    }
  }
  cuts.sort((p, q) => p - q);
  let best: [number, number] | null = null;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const s0 = cuts[k]!, s1 = cuts[k + 1]!;
    if (s1 - s0 < 1e-6) continue;
    if (!pointInPolygon(at(path, (s0 + s1) / 2).p, strip.poly)) continue;
    if (!best || s1 - s0 > best[1] - best[0]) best = [s0, s1];
  }
  if (!best) return null;
  return subPath(path, best[0], best[1]);
}

function segX(a: Pt, b: Pt, c: Pt, d: Pt): number | null {
  const r = pt(b.x - a.x, b.y - a.y), s = pt(d.x - c.x, d.y - c.y);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

function subPath(path: Path, s0: number, s1: number): Path {
  const pts = [at(path, s0).p];
  for (let i = 1; i < path.pts.length - 1; i++) if (path.cum[i]! > s0 && path.cum[i]! < s1) pts.push(path.pts[i]!);
  pts.push(at(path, s1).p);
  return pathOf(pts);
}

/** Typical strip depth: the strip area over its frontage length. */
function stripDepth(strip: Strip): number {
  const len = pathOf(strip.front).length;
  return len > 0 ? polygonArea(strip.poly) / len : 0;
}

// ---------------------------------------------------------------------------
// Rules and sizing

function inputsFor(t: Typology) {
  return {
    zone: t.zone, typology: t.kind, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
    individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0,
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
  // Relief builds what is asked (a target below the minimum, or an override); each lot logs the deviation.
  const width = mode === 'relief' ? design : Math.max(design, f.rule.value, areaWidth);
  const module = t.kind === 'semi-detached' ? 2 : t.kind === 'townhouse' ? (t.unitsPerRow?.max ?? 6) : 1;
  return { typology: t, width: width > 0 ? width : f.rule.value, module };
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

// ---------------------------------------------------------------------------
// Cutting and checking

type Built = { lot: Lot; short: boolean };

function cutStrip(strip: Strip, slots: Slot[], measure: Path, rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions): Built[] {
  const lines = slots.slice(1).map((sl) => at(measure, sl.s0));
  const taken: Polygon[] = [];
  return slots.map((sl, k) => {
    const clips: Polygon[] = [];
    if (k > 0) { const L = lines[k - 1]!; clips.push(halfPlane(pt(L.p.x + L.n.x, L.p.y + L.n.y), L.p)); }
    if (k < slots.length - 1) { const L = lines[k]!; clips.push(halfPlane(L.p, pt(L.p.x + L.n.x, L.p.y + L.n.y))); }
    let parts = [strip.poly];
    for (const c of clips) parts = intersection(parts, [c]);
    // On the inside of a curve, side lot lines converge: earlier lots keep what they took.
    if (taken.length) parts = difference(parts, taken);
    const poly = parts.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? { outer: [], holes: [] };
    if (poly.outer.length) taken.push(poly);
    const cornerHere = (k === 0 && strip.cornerStart) || (k === slots.length - 1 && strip.cornerEnd);
    return buildLot(strip, sl, poly, measure, cornerHere, rules, mode, opts);
  });
}

function buildLot(
  strip: Strip, sl: Slot, poly: Polygon, measure: Path, corner: boolean,
  rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions,
): Built {
  const t = sl.t;
  const ref = 'lot';
  const area = polygonArea(poly);
  // Lot centreline: from the frontage midpoint, inward, bisecting the two side lot lines.
  const m = at(measure, (sl.s0 + sl.s1) / 2);
  const a0 = at(measure, sl.s0), a1 = at(measure, sl.s1);
  const dir = unit(pt(a0.n.x + a1.n.x, a0.n.y + a1.n.y));
  const frontage = poly.outer.length ? chordLength(poly, m.p, pt(-dir.y, dir.x)) : 0;
  const depth = poly.outer.length ? chordLength(poly, m.p, dir) : 0;

  const ctx = inputsFor(t);
  const ruleOnly = { settings: opts.settings };
  const req: Record<string, Requirement> = {};
  const violations: Violation[] = [];
  req.frontage = resolve(rules, 'lot.frontage.min', ctx, ruleOnly);
  const fr = req.frontage.value;
  req.area = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: fr }, ruleOnly);
  const vF = check(req.frontage, frontage, ref); if (vF) violations.push(vF);
  const vA = check(req.area, area, ref); if (vA) violations.push(vA);
  const short = !!(vF || vA);

  const setback = (role: string, ruleId: string, c: Record<string, number | string | boolean>) => {
    const p = param(rules, ruleId, c, mode, opts, ref);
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
  const depthMax = has('building.depth.max') ? resolveIfApplicable(rules, 'building.depth.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const lengthMax = has('building.length.max') ? resolveIfApplicable(rules, 'building.length.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const coverage = has('lot.coverage.max') ? resolveIfApplicable(rules, 'lot.coverage.max', ctx, ruleOnly) : null;
  if (depthMax) req.depthMax = depthMax;
  if (lengthMax) req.lengthMax = lengthMax;
  if (coverage) req.coverage = coverage;

  // Envelope: take away a band along each front, rear and open side lot line.
  let envelope: Polygon | null = null;
  if (poly.outer.length) {
    const ring = poly.outer, n = ring.length;
    const bands: Polygon[] = [];
    const frontEdges: Pt[][] = [];
    const onLine = (p: Pt, L: { p: Pt; n: Pt }) => Math.abs((p.x - L.p.x) * -L.n.y + (p.y - L.p.y) * L.n.x) < 1e-6;
    for (let i = 0; i < n; i++) {
      const a = ring[i]!, b = ring[(i + 1) % n]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-9) continue;
      const along = Math.abs(((b.x - a.x) * dir.x + (b.y - a.y) * dir.y) / len); // 1 = side, 0 = front or rear
      const onStart = onLine(a, a0) && onLine(b, a0), onEnd = onLine(a, a1) && onLine(b, a1);
      let d: number;
      if (isFrontEdge(a, b, strip.front)) { d = frontSet; frontEdges.push([a, b]); }
      else if (onStart) d = sl.openStart ? sideSet : 0;
      else if (onEnd) d = sl.openEnd ? sideSet : 0;
      else if (along > 0.7) d = sideStreet && corner ? sideStreet.value : (sl.openStart || sl.openEnd ? sideSet : 0);
      else d = rearSet;
      if (d > 0) bands.push(...bufferLine(extendSeg(a, b, d), d));
    }
    let env = bands.length ? difference([poly], bands) : [poly];
    const limit = Math.min(depthMax?.value ?? Infinity, lengthMax?.value ?? Infinity);
    if (Number.isFinite(limit) && frontEdges.length) {
      env = intersection(env, frontEdges.flatMap(([a, b]) => bufferLine(extendSeg(a!, b!, FAR / 10), frontSet + limit)));
    }
    envelope = env.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? null;
    if (envelope && polygonArea(envelope) < 1e-6) envelope = null;
  }
  return {
    short,
    lot: {
      id: '', number: 0, block: strip.block, typology: t.id, kind: t.kind, zone: t.zone,
      polygon: poly, envelope, frontage, depth, area, corner, units: 1, merged: sl.merged,
      status: violations.length ? 'relief' : 'pass', requirements: req, violations,
    },
  };
}

/** Is segment ab part of the frontage chain? */
function isFrontEdge(a: Pt, b: Pt, front: Pt[]): boolean {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (let i = 0; i + 1 < front.length; i++) {
    const p = front[i]!, q = front[i + 1]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const cross = Math.abs((q.x - p.x) * (m.y - p.y) - (q.y - p.y) * (m.x - p.x)) / len;
    const dot = ((m.x - p.x) * (q.x - p.x) + (m.y - p.y) * (q.y - p.y)) / (len * len);
    if (cross < 1e-6 && dot >= -1e-9 && dot <= 1 + 1e-9) return true;
  }
  return false;
}

/** Extend a segment by d at both ends, so square-cut bands meet at corners. */
function extendSeg(a: Pt, b: Pt, d: number): Pt[] {
  const t = unit(pt(b.x - a.x, b.y - a.y));
  return [pt(a.x - t.x * d, a.y - t.y * d), pt(b.x + t.x * d, b.y + t.y * d)];
}

