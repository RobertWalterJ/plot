/** What can be measured about a piece of undecided land, and the plainest reading of why no lot is on it (SPEC 26.3). */
import { bounds, bufferLine, closestOnSegment, intersection, offset, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { ranges } from '../principles/planNames.ts';
import { BLOCK_LABELS } from './brief.ts';
import { decisionOf, type Decision } from './decisionMarks.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

/** Drawing tolerances, not standards: how near two pieces stand to touch (m), the shortest shared edge that counts (m), the widest a strip may be and still be too thin for any lot (m), the shortest street line of use (m), how much deeper than a usual lot counts as deep, and how much shallower as shallow (shares). */
const TOUCH = 0.3, EDGE = 3, THIN = 8, FRONT = 6, DEEP = 1.4, SHALLOW = 0.75;
export interface GapFacts {
  area: number; /** The widest circle that fits (m). */ across: number; /** How much of its outline is on a street (m). */ street: number; /** Its farthest corner from a street (m); null where the plan has no street. */ far: number | null;
  /** What it touches, longest shared edge first: lots by number, blocks by name, each with what the person has said of it. */
  beside: { name: string; state: Decision | 'kept' | null; length: number }[];
  cause: string;
}

const edges = (p: Polygon): [Pt, Pt][] => [p.outer, ...p.holes].flatMap((r) => r.map((a, i): [Pt, Pt] => [a, r[(i + 1) % r.length]!]));
export function gapFacts(doc: Pick<Doc, 'planned'>, sub: { roads: RoadResult; fabric: FabricResult }, piece: number): GapFacts | null {
  const gap = sub.fabric.remnants[piece]?.polygon; if (!gap) return null;
  const strips = edges(gap).map(([a, b]) => bufferLine([a, b], TOUCH)), box = bounds(gap.outer), near = (p: Polygon) => { const b = bounds(p.outer); return b.minX <= box.maxX + 1 && b.maxX >= box.minX - 1 && b.minY <= box.maxY + 1 && b.maxY >= box.minY - 1; };
  const shared = (p: readonly Polygon[]) => { const on = p.filter(near); return on.length ? strips.reduce((s, x) => s + totalArea(intersection(x, on)) / TOUCH, 0) : 0; };
  let lo = 0, hi = 200; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (offset([gap], -m / 2).length) lo = m; else hi = m; }
  const lines = sub.roads.row.flatMap(edges), far = lines.length ? Math.max(...gap.outer.map((p) => Math.min(...lines.map(([a, b]) => closestOnSegment(p, a, b).dist)))) : null, street = shared(sub.roads.row);
  const lots = sub.fabric.lots.map((l) => ({ n: l.number, length: shared([l.polygon]) })).filter((l) => l.length >= EDGE), beside: GapFacts['beside'] = [];
  if (lots.length) beside.push({ name: `${lots.length === 1 ? 'Lot' : 'Lots'} ${ranges(lots.map((l) => l.n))}`, state: null, length: lots.reduce((s, l) => s + l.length, 0) });
  for (const r of sub.fabric.remnants) if (r.use) { const length = shared([r.polygon]), b = doc.planned.find((p) => p.id === r.planned); if (length >= EDGE) beside.push({ name: r.use in BLOCK_LABELS ? BLOCK_LABELS[r.use as keyof typeof BLOCK_LABELS] : 'Natural land', state: b ? decisionOf(b) : r.use === 'conservation' ? 'kept' : 'open', length }); }
  for (const p of sub.fabric.openSpace) { const length = shared([p]); if (length >= EDGE) beside.push({ name: 'Park', state: 'open', length }); }
  beside.sort((a, b) => b.length - a.length);
  const m = (v: number) => `${Math.round(v)} m`, held = beside.find((b) => b.state === 'fixed' || b.state === 'kept'), by = held ? ` ${held.state === 'kept' ? 'It is held on one side by land that is kept.' : `The block beside it (${held.name.toLowerCase()}) is fixed.`}` : '';
  const cause = lo < THIN ? `Too thin for a lot: ${m(lo)} at its widest.${by}`
    : street < FRONT ? `No street reaches it. Its far corner is ${far === null ? 'nowhere near a street' : `${m(far)} from one`}, and a usual lot is ${m(DEFAULTS.lotDepth)} deep.${by}`
      : far !== null && far > DEFAULTS.lotDepth * DEEP ? `It runs ${m(far)} back from the street, where a usual lot is ${m(DEFAULTS.lotDepth)} deep. Lots at the street would leave the rest behind them.${by}`
        : lo < DEFAULTS.lotDepth * SHALLOW && street > lo * 2 ? `It is about ${m(lo)} deep behind its street, too shallow for the lots of this plan.${by}`
        : `It has ${m(street)} on a street, but no lot tried here passes the loaded rules.${by}`;
  return { area: polygonArea(gap), across: lo, street, far, beside, cause };
}
