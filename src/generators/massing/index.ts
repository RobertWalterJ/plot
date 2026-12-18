/**
 * Apartment block massing placer, envelope only (SPEC section 5, `apartment_block`).
 *
 *  1. Find the lot's street-fronting edges (edges that face a right-of-way).
 *  2. For each storey, ask the ruleset for the front, rear and side setbacks
 *     at that storey's height (Toronto RA: rear and side yards grow above a
 *     set height, 15.10.40.70(4)), and cut the floor plate back from each edge.
 *     Storeys with the same setbacks form one tier of the stepped envelope.
 *  3. Stop at the maximum height and storeys, then hold the floor space index
 *     and unit count within their limits (as-of-right and flex) or report them
 *     (relief).
 *  4. Estimate units from the design efficiency and average unit size, and
 *     report the amenity space the ruleset requires for that count.
 *
 * Floor-to-floor height, efficiency and unit size are design choices, not
 * standards. Every standard comes from the ruleset. Pure function.
 */
import { bufferLine, difference, polygonArea, pointInPolygon, pt, totalArea, union, type Polygon, type Pt } from '../../geometry/index.ts';
import {
  check, resolve, resolveIfApplicable, type ComplianceMode, type LoadedRuleset, type Requirement, type ResolveOptions, type Violation,
} from '../../rules/index.ts';

export interface MassingContext {
  /** Height Overlay Map 'HT' value, 0 if none (m). */
  overlayHeight?: number;
  /** Height Overlay Map 'ST' value, 0 if none. */
  overlayStoreys?: number;
  /** Zone label 'd' value, 0 if none. */
  labelDensity?: number;
  /** Zone label 'u' value, 0 if none. */
  labelUnits?: number;
  /** Zone label 'au' value, 0 if none (m2). */
  labelAreaPerUnit?: number;
  /** Zone label 'f' value, 0 if none (m). */
  labelFrontage?: number;
  /** Zone label 'a' value, 0 if none (m2). */
  labelArea?: number;
  /** Lot Coverage Overlay Map value, 0 if none (percent). */
  overlayCoverage?: number;
}

export interface MassingDesign {
  /** Storey height, floor to floor (m). A design choice. */
  floorToFloor: number;
  /** Requested height; the ruleset's maximum if omitted (m). */
  targetHeight?: number;
  /** Share of gross floor area that is saleable or rentable unit area (0 to 1). */
  efficiency: number;
  /** Average unit size (m2). */
  averageUnitArea: number;
}

export interface MassingInput {
  id?: string;
  lot: Polygon;
  /** Rights-of-way next to the lot; edges facing them are front lot lines. */
  row: readonly Polygon[];
  /** Or name the front edges directly (indices into lot.outer, edge i runs from vertex i to i+1). */
  frontEdges?: readonly number[];
  rules: LoadedRuleset;
  resolveOptions?: ResolveOptions;
  mode?: ComplianceMode;
  context?: MassingContext;
  design: MassingDesign;
}

export interface Tier {
  /** Storeys in this tier, counted from 1. */
  fromStorey: number;
  toStorey: number;
  bottom: number;
  top: number;
  footprint: Polygon[];
  area: number;
  setbacks: { front: number; rear: number; side: number };
}

export interface MassingResult {
  id: string;
  frontEdges: number[];
  tiers: Tier[];
  storeys: number;
  height: number;
  lotArea: number;
  gfa: number;
  fsi: number;
  coverage: number;
  units: number;
  amenityRequired: number;
  requirements: Requirement[];
  violations: Violation[];
  notes: string[];
}

/** Drawing tolerance for deciding which edges face a right-of-way (m). */
const PROBE = 0.5;

export function placeMassing(input: MassingInput): MassingResult {
  const { lot, rules, design } = input;
  const id = input.id ?? 'massing';
  const opts = input.resolveOptions ?? {};
  const mode = input.mode ?? 'as-of-right';
  const ctx = {
    overlayHeight: 0, overlayStoreys: 0, labelDensity: 0, labelUnits: 0, labelAreaPerUnit: 0, labelFrontage: 0, labelArea: 0, overlayCoverage: 0,
    ...input.context,
  };
  const notes: string[] = [];
  const violations: Violation[] = [];
  const requirements: Requirement[] = [];
  const has = (rid: string) => rules.rules.has(rid);
  const req = (rid: string, c: Record<string, number | string | boolean>) => {
    if (!has(rid)) return null;
    const r = resolveIfApplicable(rules, rid, { ...ctx, ...c }, opts);
    if (r) requirements.push(r);
    return r;
  };

  const ring = lot.outer;
  const n = ring.length;
  const lotArea = polygonArea(lot);
  const fronts = input.frontEdges ? [...input.frontEdges] : frontingEdges(ring, input.row);
  if (!fronts.length) notes.push('No edge faces a right-of-way, so no front lot line: every edge takes the side yard.');
  const isFront = (i: number) => fronts.includes(i);
  // The rear lot line is the edge most nearly opposite the front.
  const rear = rearEdge(ring, fronts);

  // Lot checks.
  const frontage = fronts.reduce((s, i) => s + dist(ring[i]!, ring[(i + 1) % n]!), 0);
  const fr = req('apartment.lot.frontage.min', { townhouseUnitsOnStreet: 0 });
  if (fr) push(check(fr, frontage, id));
  if (fr) {
    const ar = req('apartment.lot.area.min', { frontageRequired: fr.value });
    if (ar) push(check(ar, lotArea, id));
  }
  if (fronts.length) notes.push('Frontage is the length of the front lot lines, a stand-in for the by-law measurement.');

  // Height and storeys.
  const hReq = req('apartment.height.max', { buildingType: 'apartment' });
  const stReq = req('apartment.storeys.max', {});
  let height = design.targetHeight ?? hReq?.value ?? 0;
  if (hReq && height > hReq.value) {
    if (mode === 'relief') push(check(hReq, height, id));
    else { notes.push(`Height held to the ${hReq.value} m maximum.`); height = hReq.value; }
  }
  if (!(height > 0)) notes.push('No height: the ruleset gives no maximum and no target height was set.');
  let storeys = Math.floor(height / design.floorToFloor + 1e-9);
  if (stReq && storeys > stReq.value) {
    if (mode === 'relief') push(check(stReq, storeys, id));
    else storeys = stReq.value;
  }

  // Floor plates, storey by storey.
  const plates: { footprint: Polygon[]; area: number; setbacks: Tier['setbacks'] }[] = [];
  const setbackAt = (rid: string, top: number) => (has(rid) ? resolve(rules, rid, { ...ctx, portionHeight: top }, opts) : null);
  for (let s = 1; s <= storeys; s++) {
    const top = s * design.floorToFloor;
    const f = setbackAt('apartment.setback.front.min', top);
    const r = setbackAt('apartment.setback.rear.min', top);
    const sd = setbackAt('apartment.setback.side.min', top);
    const sb = { front: f?.value ?? 0, rear: r?.value ?? 0, side: sd?.value ?? 0 };
    const cuts: Polygon[] = [];
    for (let i = 0; i < n; i++) {
      const d = isFront(i) ? sb.front : i === rear ? sb.rear : sb.side;
      if (d > 0) cuts.push(...bufferLine([ring[i]!, ring[(i + 1) % n]!], d));
    }
    const footprint = cuts.length ? difference([lot], union(cuts)) : [lot];
    const area = totalArea(footprint);
    if (area <= 0) { notes.push(`Setbacks leave no floor plate at storey ${s}; the envelope stops at ${s - 1} storeys.`); storeys = s - 1; break; }
    plates.push({ footprint, area, setbacks: sb });
    if (s === 1) for (const x of [f, r, sd]) if (x) requirements.push(x);
  }

  // Floor space index: drop storeys until it fits (as-of-right, flex).
  const fsiReq = req('apartment.fsi.max', {});
  let gfa = plates.reduce((s, p) => s + p.area, 0);
  if (fsiReq && gfa / lotArea > fsiReq.value + 1e-9) {
    if (mode === 'relief') push(check(fsiReq, gfa / lotArea, id));
    else {
      while (plates.length && gfa / lotArea > fsiReq.value + 1e-9) gfa -= plates.pop()!.area;
      notes.push(`Storeys reduced to ${plates.length} to keep the floor space index within ${fsiReq.value}.`);
    }
  }
  storeys = plates.length;
  height = storeys * design.floorToFloor;

  const coverage = lotArea > 0 ? (100 * (plates[0]?.area ?? 0)) / lotArea : 0;
  const covReq = req('apartment.lot.coverage.max', {});
  if (covReq) push(check(covReq, coverage, id));

  // Units.
  let units = Math.floor((gfa * design.efficiency) / design.averageUnitArea + 1e-9);
  const uReq = req('apartment.units.max', {});
  const apuReq = req('apartment.lot.areaPerUnit.min', {});
  const caps: [Requirement | null, number][] = [[uReq, uReq?.value ?? Infinity], [apuReq, apuReq ? Math.floor(lotArea / apuReq.value + 1e-9) : Infinity]];
  for (const [r, cap] of caps) {
    if (!r || units <= cap) continue;
    if (mode === 'relief') push(r === apuReq ? check(r, lotArea / units, id) : check(r, units, id));
    else { notes.push(`Units held to ${cap} by ${r.citation.clause}.`); units = cap; }
  }
  const amen = req('apartment.amenity.min', { units });

  // Group storeys into tiers.
  const tiers: Tier[] = [];
  plates.forEach((p, k) => {
    const last = tiers[tiers.length - 1];
    const same = last && last.setbacks.front === p.setbacks.front && last.setbacks.rear === p.setbacks.rear && last.setbacks.side === p.setbacks.side;
    if (same) { last.toStorey = k + 1; last.top = (k + 1) * design.floorToFloor; return; }
    tiers.push({ fromStorey: k + 1, toStorey: k + 1, bottom: k * design.floorToFloor, top: (k + 1) * design.floorToFloor, footprint: p.footprint, area: p.area, setbacks: p.setbacks });
  });

  notes.push('Envelope only: one building per lot, so separation between buildings is not checked here.');
  return {
    id, frontEdges: fronts, tiers, storeys, height, lotArea, gfa, fsi: lotArea > 0 ? gfa / lotArea : 0, coverage, units,
    amenityRequired: amen?.value ?? 0, requirements, violations, notes,
  };

  function push(v: Violation | null) { if (v) violations.push(v); }
}

const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Edges whose outside faces a right-of-way. The ring is counter-clockwise, so outside is to the right. */
export function frontingEdges(ring: readonly Pt[], row: readonly Polygon[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const len = dist(a, b);
    if (len < 1e-9) continue;
    const probe = pt((a.x + b.x) / 2 + ((b.y - a.y) / len) * PROBE, (a.y + b.y) / 2 - ((b.x - a.x) / len) * PROBE);
    if (row.some((r) => pointInPolygon(probe, r))) out.push(i);
  }
  return out;
}

/** The edge facing most directly away from the longest front edge, or -1. */
function rearEdge(ring: readonly Pt[], fronts: readonly number[]): number {
  if (!fronts.length) return -1;
  const n = ring.length;
  const main = fronts.reduce((m, i) => (dist(ring[i]!, ring[(i + 1) % n]!) > dist(ring[m]!, ring[(m + 1) % n]!) ? i : m));
  const dir = (i: number) => { const a = ring[i]!, b = ring[(i + 1) % n]!; const l = dist(a, b) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); };
  const f = dir(main);
  let best = -1, bestDot = 0;
  for (let i = 0; i < n; i++) {
    if (fronts.includes(i)) continue;
    const d = dir(i);
    const dot = -(d.x * f.x + d.y * f.y) * dist(ring[i]!, ring[(i + 1) % n]!);
    if (dot > bestDot) { bestDot = dot; best = i; }
  }
  return best;
}
