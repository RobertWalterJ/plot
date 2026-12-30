/**
 * One planning problem drawn in other, equal ways (SPEC 26.15): moved, turned, mirrored, gone round from another corner, or with
 * extra points along straight sides. Nothing about the land, the streets round it or what is asked for differs, so a plan for
 * one, put back, should be a plan for the other. A project's every place moves together: site, streets, blocks, ways in.
 */
import { centroid, intersection, polygonArea, totalArea, union, type Polygon, type Pt } from '../src/geometry/index.ts';
import type { Doc } from '../src/app/docmodel.ts';

export type Move = (p: Pt) => Pt;
export interface Form { id: string; name: string; to: Move; back: Move; ring?: (r: readonly Pt[]) => Pt[] }
const same: Move = (p) => ({ x: p.x, y: p.y });
const turn = (deg: number): { to: Move; back: Move } => {
  const q = ((deg % 360) + 360) % 360, [c, s] = q === 90 ? [0, 1] : q === 180 ? [-1, 0] : q === 270 ? [0, -1] : [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return { to: (p) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y }), back: (p) => ({ x: c * p.x + s * p.y, y: -s * p.x + c * p.y }) };
};
const shift = (dx: number, dy: number): { to: Move; back: Move } => ({ to: (p) => ({ x: p.x + dx, y: p.y + dy }), back: (p) => ({ x: p.x - dx, y: p.y - dy }) });
const onward = (r: readonly Pt[], k: number) => [...r.slice(k % r.length), ...r.slice(0, k % r.length)];
export const FORMS: readonly Form[] = [
  { id: 'drawn', name: 'as drawn', to: same, back: same },
  { id: 'moved', name: 'moved 100 m east and 250 m north', ...shift(100, 250) },
  { id: 'map', name: 'moved to map coordinates', ...shift(612345.678, 4845678.912) },
  { id: 'q1', name: 'turned a quarter', ...turn(90) },
  { id: 'q2', name: 'turned half round', ...turn(180) },
  { id: 'q3', name: 'turned three quarters', ...turn(270) },
  { id: 'odd', name: 'turned 7.3 degrees', ...turn(7.3) },
  { id: 'mirror', name: 'mirrored', to: (p) => ({ x: -p.x, y: p.y }), back: (p) => ({ x: -p.x, y: p.y }) },
  { id: 'corner', name: 'started from the third corner', to: same, back: same, ring: (r) => onward(r, 2) },
  { id: 'extra', name: 'a point added in the middle of each side', to: same, back: same, ring: (r) => r.flatMap((a, i) => { const b = r[(i + 1) % r.length]!; return [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }]; }) },
];

/** Not the same land, but all but the same: what a survey's own error could move. How far a plan moves for it is measured apart (SPEC 26.15). */
export const NEARLY: readonly Form[] = [
  { id: 'cm', name: 'one corner 1 cm out', to: same, back: same, ring: (r) => r.map((p, i) => (i === 1 ? { x: p.x + 0.01, y: p.y } : p)) },
  { id: 'dm', name: 'one corner 10 cm in', to: same, back: same, ring: (r) => r.map((p, i) => (i === 2 ? { x: p.x - 0.1, y: p.y } : p)) },
];

/** Every place in a project moved. A place is anything with a number x and a number y. */
export function moved<T>(v: T, to: Move): T {
  if (Array.isArray(v)) return v.map((x) => moved(x, to)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (typeof o.x === 'number' && typeof o.y === 'number') { const q = to({ x: o.x, y: o.y }); return { ...o, x: q.x, y: q.y } as T; }
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, moved(x, to)])) as T;
}
/** The project in another form. */
export function inForm(doc: Doc, f: Form): Doc {
  const d = moved(doc, f.to);
  return f.ring ? { ...d, boundary: f.ring(d.boundary) } : d;
}
/** The share of all the land either set covers that both do. One where the two are the same land. */
export function shared(a: readonly Polygon[], b: readonly Polygon[]): number {
  const all = totalArea(union([...a, ...b])); return all < 1e-6 ? 1 : totalArea(intersection([...a], [...b])) / all;
}
/** How many of the lots of one plan stand on the other, to within a share of their area. */
export function lotsShared(a: readonly Polygon[], b: readonly Polygon[], tol = 0.01): number {
  const at = b.map((p) => ({ p, c: centroid(p.outer) }));
  return a.filter((p) => { const c = centroid(p.outer), n = polygonArea(p); return at.some((q) => Math.hypot(q.c.x - c.x, q.c.y - c.y) < 0.5 && totalArea(intersection([p], [q.p])) > (1 - tol) * Math.max(n, polygonArea(q.p))); }).length;
}
