/**
 * Lots shaped by hand, laid over the generated plan (SPEC Phase 13). The project keeps only the pieces the person
 * edited. They cover whole generated pieces, so those are taken out and the edited ones put in their place, measured
 * by the same rules; nothing else on the plan moves. Where the plan has changed under them, `layOver` says so and the
 * caller lays the block out again with the edited lots held as fixed land.
 */
import { bounds, intersection, labelPoint, pointInPolygon, polygonArea, signedArea, totalArea, type Polygon, type Pt, type Ring } from '../../geometry/index.ts';
import type { Violation } from '../../rules/types.ts';
import { sharedLine, type Cell } from './edit.ts';
import { GROUP_CITATION, measureLots, UNRESOLVED, type Lot, type LotShape, type Remnant, type Typology } from './index.ts';

/** What the project saves: the edited pieces, and the lots that were held as fixed land when the plan they were edited on was laid out. */
export interface HandLots { cells: Cell[]; base: Cell[] }
export const NO_HAND_LOTS: HandLots = { cells: [], base: [] };

/** Land two outlines may share and still be taken as drawn on the same lines (m2): coordinate rounding along a lot's length, not land. */
const SAME_LAND = 0.02;
/** How near two front corners lie to be one (m): the lot cutter's own tolerance for a shared wall. */
const FOOT = 0.05;

export const cellPolygon = (c: Pick<Cell, 'ring'>): Polygon => ({ outer: signedArea(c.ring) < 0 ? [...c.ring].reverse() : c.ring, holes: [] });
const boxesMeet = (a: Ring, b: Ring) => { const p = bounds(a), q = bounds(b); return p.minX <= q.maxX && p.maxX >= q.minX && p.minY <= q.maxY && p.maxY >= q.minY; };
/** Land two pieces have in common (m2). */
export const overlap = (a: Polygon, b: Polygon): number => (boxesMeet(a.outer, b.outer) ? totalArea(intersection([a], [b])) : 0);

/** Land with no use yet, whatever its shape. Every count of undecided land goes by this. */
export const undecided = (r: Remnant): boolean => !r.planned && !r.use;
/** Undecided land the lot tools can cut and reshape: a piece that runs all the way round another cannot be. */
export const editable = (r: Remnant): boolean => undecided(r) && r.polygon.holes.length === 0;

type AnyLot = Lot & { blockId?: string };
/** The side lines of a lot that meet its street, each from the street in. */
function sides(l: Pick<Lot, 'lines' | 'polygon'>): { foot: Pt; line: [Pt, Pt]; open: boolean }[] {
  const front = l.lines.filter((x) => x.role === 'front'), feet = front.flatMap((f) => [f.a, f.b]);
  const near = (p: Pt) => feet.some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= FOOT);
  return l.lines.filter((x) => x.role === 'interiorSide').flatMap((x) => (near(x.a) ? [{ foot: x.a, line: [x.a, x.b] as [Pt, Pt], open: !!x.open }] : near(x.b) ? [{ foot: x.b, line: [x.b, x.a] as [Pt, Pt], open: !!x.open }] : []));
}
/** On the street line a lot fronts, well along it: the middle of its longest front line. On a rounded street corner the first line is as near to one street as to the other. */
export const frontOf = (l: Pick<Lot, 'lines'>): Pt | null => {
  const long = (x: Lot['lines'][number]) => Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y), f = l.lines.filter((x) => x.role === 'front').sort((a, b) => long(b) - long(a))[0];
  return f ? { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 } : null;
};
/** The lots standing beside one another on a street: pairs that share a side line, with the side of each. */
export function besidePairs<L extends Pick<Lot, 'lines' | 'polygon'>>(lots: readonly L[]): { a: L; b: L; foot: Pt; walled: boolean }[] {
  const all = lots.flatMap((l) => sides(l).map((s) => ({ l, ...s }))), out: { a: L; b: L; foot: Pt; walled: boolean }[] = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const x = all[i]!, y = all[j]!;
    if (x.l !== y.l && Math.hypot(x.foot.x - y.foot.x, x.foot.y - y.foot.y) <= FOOT) out.push({ a: x.l, b: y.l, foot: x.foot, walled: !x.open && !y.open });
  }
  return out;
}

export interface LayOver<L extends AnyLot> { lots: L[]; remnants: Remnant[]; changed: string[] }

/**
 * Lay the edited pieces over a plan. Null where they no longer cover whole pieces of it.
 * `fixed` is the land held for them when the plan was made; `measure` the generator's own measuring of a shape; `blockOf` the block of a point.
 */
export function layOver<L extends AnyLot>(o: {
  lots: readonly L[]; remnants: readonly Remnant[]; cells: readonly Cell[]; fixed: readonly Polygon[]; typologies: readonly Typology[];
  measure: (s: readonly LotShape[]) => (Lot | null)[]; blockOf: (p: Pt) => { index: number; id: string } | null;
}): LayOver<L> | null {
  if (!o.cells.length) return { lots: [...o.lots], remnants: [...o.remnants], changed: [] };
  const land = o.cells.map(cellPolygon);
  /** Whether a piece is under the edited land wholly, not at all, or in part. */
  const under = (p: Polygon): boolean | null => { const s = land.reduce((n, c) => n + overlap(p, c), 0); return s <= SAME_LAND ? false : s >= polygonArea(p) - SAME_LAND ? true : null; };
  const lotIn = o.lots.map((l) => under(l.polygon)), leftIn = o.remnants.map((r) => under(r.polygon)), heldIn = o.fixed.map(under);
  if ([...lotIn, ...leftIn].includes(null) || heldIn.some((x) => !x) || o.remnants.some((r, i) => leftIn[i] && !undecided(r))) return null; // Land round a kept block may be covered by several pieces; the areas below have to agree, so none takes in the block.
  const gone = o.lots.filter((_, i) => lotIn[i]), left = o.remnants.filter((_, i) => leftIn[i]);
  const covered = [...gone.map((l) => l.polygon), ...left.map((r) => r.polygon), ...o.fixed].reduce((s, p) => s + polygonArea(p), 0), drawn = land.reduce((s, p) => s + polygonArea(p), 0);
  if (Math.abs(covered - drawn) > SAME_LAND * (1 + gone.length + left.length)) return null;

  const rest = o.lots.filter((_, i) => !lotIn[i]), pieces = o.remnants.filter((_, i) => !leftIn[i]);
  // An edited lot keeps the number of the lot it lies most on; a new one takes a number no longer used, else the next.
  const free = gone.map((l) => l.number).sort((a, b) => a - b);
  let next = Math.max(0, ...o.lots.map((l) => l.number)) + 1;
  const homes = o.cells.map((c, i) => (c.typology ? gone.map((l) => ({ n: l.number, s: overlap(l.polygon, land[i]!) })).sort((a, b) => b.s - a.s)[0] : undefined)), number = new Map<number, number>();
  for (const i of [...o.cells.keys()].filter((k) => o.cells[k]!.typology).sort((a, b) => (homes[b]?.s ?? 0) - (homes[a]?.s ?? 0))) {
    const want = homes[i]?.s && free.includes(homes[i]!.n) ? homes[i]!.n : free[0];
    if (want === undefined) { number.set(i, next++); continue; }
    free.splice(free.indexOf(want), 1); number.set(i, want);
  }
  const shapeOf = (i: number, walls: LotShape['walls'] = []): LotShape => { const c = o.cells[i]!; return { polygon: land[i]!, typology: c.typology!, block: o.blockOf(labelPoint(land[i]!))?.index ?? 1, id: `L${number.get(i)!}`, walls, ...(c.front ? { frontAt: c.front } : {}) }; };
  const which = [...number.keys()].sort((a, b) => a - b), first = o.measure(which.map((i) => shapeOf(i)));
  const none: Remnant[] = [];
  interface Mine { lot: Lot; cell?: Cell; shape: LotShape; was?: L }
  let mine: Mine[] = [];
  which.forEach((i, k) => { const lot = first[k]; if (lot) mine.push({ lot, cell: o.cells[i]!, shape: shapeOf(i) }); else none.push({ polygon: land[i]!, reason: NO_STREET, kind: 'remnant' }); });
  o.cells.forEach((c, i) => { if (!c.typology) none.push({ polygon: land[i]!, reason: UNRESOLVED, kind: 'remnant' }); });

  // Attached homes: an edited lot shares a wall with the lot beside it as before, or with an edited lot of the same type.
  const kinds = new Map(o.typologies.map((t) => [t.id, t])), attached = (l: Pick<Lot, 'typology'>) => { const k = kinds.get(l.typology)?.kind; return k !== undefined && k !== 'detached'; };
  const near = rest.filter((l) => attached(l) && land.some((c) => boxesMeet(l.polygon.outer, c.outer)));
  const isMine = new Map<Lot, Mine>(mine.map((m) => [m.lot, m])), pairs = besidePairs<Lot>([...mine.map((m) => m.lot), ...near]).filter((p) => p.a.typology === p.b.typology && attached(p.a));
  const wallsOf = new Map<Lot, Pt[]>(), addWall = (p: (typeof pairs)[number]) => { for (const l of [p.a, p.b]) wallsOf.set(l, [...(wallsOf.get(l) ?? []), p.foot]); };
  const sideOpen = (l: Lot, foot: Pt) => sides(l).some((s) => s.open && Math.hypot(s.foot.x - foot.x, s.foot.y - foot.y) <= FOOT);
  for (const p of pairs) { const a = isMine.get(p.a), b = isMine.get(p.b); if (a && b) continue; const old = a ? p.b : p.a; if (!sideOpen(old, p.foot)) addWall(p); }
  for (const p of pairs) {
    const a = isMine.get(p.a)?.cell, b = isMine.get(p.b)?.cell;
    if (!a || !b || a.apart?.includes(b.id) || b.apart?.includes(a.id)) continue;
    // A semi has one partner.
    if (kinds.get(p.a.typology)!.kind === 'semi-detached' && (wallsOf.get(p.a)?.length || wallsOf.get(p.b)?.length)) continue;
    addWall(p);
  }
  // A lot not edited whose wall was with a lot that is no longer there now has an open side: it is measured again.
  for (const l of near) if (sides(l).some((s) => !s.open && !(wallsOf.get(l) ?? []).some((w) => Math.hypot(w.x - s.foot.x, w.y - s.foot.y) <= FOOT) && !rest.some((r) => r !== l && r.typology === l.typology && sides(r).some((x) => !x.open && Math.hypot(x.foot.x - s.foot.x, x.foot.y - s.foot.y) <= FOOT)))) {
    const keep = sides(l).filter((s) => !s.open && rest.some((r) => r !== l && r.typology === l.typology && sides(r).some((x) => !x.open && Math.hypot(x.foot.x - s.foot.x, x.foot.y - s.foot.y) <= FOOT))).map((s) => s.foot);
    wallsOf.set(l, [...(wallsOf.get(l) ?? []), ...keep]);
    const f = frontOf(l);
    mine.push({ lot: l, was: l, shape: { polygon: l.polygon, typology: l.typology, block: l.block, id: l.id, ...(f ? { frontAt: f } : {}) } });
  }
  const again = mine.filter((m) => m.was || wallsOf.has(m.lot)), walled = o.measure(again.map((m) => ({ ...m.shape, walls: sides(m.lot).filter((s) => (wallsOf.get(m.lot) ?? []).some((w) => Math.hypot(w.x - s.foot.x, w.y - s.foot.y) <= FOOT)).map((s) => s.line) })));
  const redone = new Map(again.map((m, i) => [m, walled[i]]));
  const done = mine.map((m) => {
    const lot = redone.get(m) ?? m.lot, block = o.blockOf(labelPoint(m.shape.polygon)), id = m.was ? m.was.id : m.shape.id!;
    return { cell: m.cell, was: m.was, lot: { ...lot, id, number: m.was?.number ?? Number(id.slice(1)), blockId: m.was?.blockId ?? block?.id ?? '', ...(m.cell ? { hand: m.cell.id } : {}) } as unknown as L };
  });
  mine = [];
  const redrawn = new Set<Lot>(done.flatMap((x) => (x.was ? [x.was] : []))), lots = [...rest.filter((l) => !redrawn.has(l)).map((l) => ({ ...l })), ...done.map((x) => x.lot)].sort((a, b) => a.number - b.number);

  // The groups the edit touches: semis in pairs, townhouses in rows. A lot out of its group is kept and shown, for the person.
  const walls = besidePairs(lots).filter((p) => p.walled && p.a.typology === p.b.typology), seen = new Set<L>(), touched = new Set(done.map((x) => x.lot));
  for (const l of lots) {
    const t = kinds.get(l.typology);
    if (seen.has(l) || !t || !attached(l)) continue;
    const group = [l];
    seen.add(l);
    for (let i = 0; i < group.length; i++) for (const w of walls) { const x = w.a === group[i] ? w.b : w.b === group[i] ? w.a : null; if (x && !seen.has(x)) { seen.add(x); group.push(x); } }
    if (!group.some((x) => touched.has(x))) continue;
    const semi = t.kind === 'semi-detached', least = semi ? 2 : t.unitsPerRow?.min ?? 1, most = semi ? 2 : t.unitsPerRow?.max ?? Infinity, n = group.length, short = n < least, long = n > most;
    for (const x of group) {
      x.violations = x.violations.filter((v) => v.ruleId !== 'lot.group.units');
      if (x.status === 'action') x.status = x.violations.some((v) => !v.unconfirmed) ? 'relief' : 'pass';
      if (!short && !long) continue;
      const required = short ? least : most;
      x.status = 'action';
      x.violations.push({ ruleId: 'lot.group.units', title: semi ? 'Semi-detached lots in pairs' : 'Townhouse lots in a row', citation: GROUP_CITATION, comparator: short ? 'min' : 'max', unit: 'count', required, provided: n, delta: n - required, geometryRef: x.id } satisfies Violation);
    }
  }
  return { lots, remnants: [...pieces, ...none], changed: [...gone.map((l) => l.id), ...done.map((x) => x.lot.id)] };
}
export const NO_STREET = 'This lot does not reach a street. Combine it with the lot in front, or move its lines out to a street.';

/** Cells that still fit where the plan changed: lots on lot land, clear of streets and other land, and of each other. */
export function stillFit(cells: readonly Cell[], lotLand: readonly Polygon[]): { fit: Cell[]; lost: Cell[] } {
  const fit: Cell[] = [], lost: Cell[] = [];
  for (const c of cells) {
    if (!c.typology) continue;
    const p = cellPolygon(c), on = lotLand.reduce((s, b) => s + overlap(p, b), 0);
    (on >= polygonArea(p) - SAME_LAND ? fit : lost).push(c);
  }
  return { fit, lost };
}

/** A pair of attached lots that stand side by side without a shared wall now: edited, they stay apart. */
export const standApart = (a: Lot, b: Lot): boolean => a.typology === b.typology && !!sharedLine(a.polygon.outer, b.polygon.outer) && besidePairs([a, b]).some((p) => !p.walled);
export const cellAt = (cells: readonly Cell[], p: Pt): Cell | undefined => cells.find((c) => pointInPolygon(p, cellPolygon(c)));
