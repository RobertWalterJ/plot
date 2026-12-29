/**
 * Hand edits to lots, as the project keeps them (SPEC Phase 13): the edited pieces, and the deficiencies the person has
 * accepted. The geometry is in generators/lots/edit.ts and the measuring in generators/lots/hand.ts.
 */
import { bounds, centroid, closestOnSegment, labelPoint, pointInPolygon, polygonArea, type Pt, type Ring } from '../geometry/index.ts';
import { besidePairs, cellPolygon, editable, NO_HAND_LOTS, standApart, type HandLots } from '../generators/lots/hand.ts';
import { combine, dropNode, middleOf, moveNode, refused, remove, sharedLine, slideLine, snapLine, snapNode, split, splitSquare, type Cell, type Edit, type Snap } from '../generators/lots/edit.ts';
import { cutRow, rowDepth } from '../generators/lots/rowEdit.ts';
import { PENDING, type Lot, type Remnant } from '../generators/lots/index.ts';

/** A deficiency taken on by the person: the lot as it stood, each rule with what it asks and what the lot gives, and the day. */
/** Drawn red until the person fixes or accepts it: a lot held for them, or one their own edit left short of a rule. */
export const toFix = (l: { status: string; hand?: string; accepted?: string }): boolean => !l.accepted && (l.status === 'action' || (!!l.hand && l.status === 'relief'));

export interface AcceptedLot { /** The land it was accepted for (parcels.ts). */ parcel?: string; at: Pt; area: number; date: string; rules: { ruleId: string; title: string; required: number; provided: number }[] }

/** Changes this small to a lot are rounding, not a different lot (m, m2). */
const SAME_PLACE = 0.05, SAME_AREA = 0.1, SAME_FIGURE = 0.01;
const failing = (l: Pick<Lot, 'violations'>) => l.violations.filter((v) => !v.unconfirmed);

/** What is recorded when the person accepts a lot as it is; null for a lot with nothing to accept. */
export function acceptance(l: Pick<Lot, 'polygon' | 'violations'>, date: string): AcceptedLot | null {
  const v = failing(l);
  return v.length ? { at: centroid(l.polygon.outer), area: polygonArea(l.polygon), date, rules: v.map((x) => ({ ruleId: x.ruleId, title: x.title, required: x.required, provided: x.provided })) } : null;
}
export const sameLot = (l: Pick<Lot, 'polygon'>, a: Pick<AcceptedLot, 'at' | 'area'>) => { const c = centroid(l.polygon.outer); return Math.hypot(c.x - a.at.x, c.y - a.at.y) <= SAME_PLACE && Math.abs(polygonArea(l.polygon) - a.area) <= SAME_AREA; };
/** The day the person accepted this lot, while the lot and every rule it does not meet are as they were then. */
export function acceptedOn(l: Pick<Lot, 'polygon' | 'violations'>, list: readonly AcceptedLot[]): string | null {
  if (!list.length || !failing(l).length) return null;
  const a = list.find((x) => sameLot(l, x) && failing(l).every((v) => x.rules.some((r) => r.ruleId === v.ruleId && Math.abs(r.required - v.required) <= SAME_FIGURE && Math.abs(r.provided - v.provided) <= SAME_FIGURE)));
  return a?.date ?? null;
}
export const withoutAcceptance = (l: Pick<Lot, 'polygon'>, list: readonly AcceptedLot[]): AcceptedLot[] => list.filter((a) => !sameLot(l, a));

/** The edits after one more: pieces the edit used are replaced, and the plan they were edited on is remembered. */
export function withEdit(hand: HandLots, base: readonly Cell[], used: readonly string[], cells: readonly Cell[], newId: () => string): HandLots {
  const saved = new Set(hand.cells.map((c) => c.id)), names = new Map<string, string>();
  const out = cells.map((c) => { const id = saved.has(c.id) ? c.id : newId(); if (c.id) names.set(c.id, id); return { ...c, id }; });
  const named = out.map((c) => (c.apart ? { ...c, apart: c.apart.map((a) => names.get(a) ?? a) } : c));
  return { cells: [...hand.cells.filter((c) => !used.includes(c.id)), ...named], base: [...base] };
}

const finite = (p: unknown): p is Pt => !!p && Number.isFinite((p as Pt).x) && Number.isFinite((p as Pt).y);
function cellsOf(raw: unknown): Cell[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): Cell[] => {
    const c = x as Partial<Cell> | null;
    if (!c || typeof c.id !== 'string' || !Array.isArray(c.ring) || c.ring.length < 3 || !c.ring.every(finite) || (c.typology !== null && typeof c.typology !== 'string')) return [];
    const cell: Cell = { id: c.id, ring: c.ring.map((p) => ({ x: p.x, y: p.y })), typology: c.typology ?? null };
    if (polygonArea(cellPolygon(cell)) <= 0) return [];
    const apart = Array.isArray(c.apart) ? c.apart.filter((a): a is string => typeof a === 'string') : [];
    return [{ ...cell, ...(apart.length ? { apart } : {}), ...(finite(c.front) ? { front: { x: c.front.x, y: c.front.y } } : {}) }];
  });
}
export function sanitiseHandLots(raw: unknown): HandLots {
  const h = raw as Partial<HandLots> | null | undefined;
  return h ? { cells: cellsOf(h.cells), base: cellsOf(h.base) } : NO_HAND_LOTS;
}
export function sanitiseAccepted(raw: unknown): AcceptedLot[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): AcceptedLot[] => {
    const a = x as Partial<AcceptedLot> | null;
    if (!a || !finite(a.at) || !Number.isFinite(a.area) || typeof a.date !== 'string' || !Array.isArray(a.rules)) return [];
    const rules = a.rules.filter((r) => r && typeof r.ruleId === 'string' && Number.isFinite(r.required) && Number.isFinite(r.provided)).map((r) => ({ ruleId: r.ruleId, title: String(r.title ?? ''), required: r.required, provided: r.provided }));
    return rules.length ? [{ at: { x: a.at.x, y: a.at.y }, area: a.area!, date: a.date, rules, ...(typeof a.parcel === 'string' ? { parcel: a.parcel } : {}) }] : [];
  });
}

/** One edit, as the person makes it. Lots go by id, leftover land by its place in the plan's list. */
export type PieceRef = { lot: string } | { piece: number };
export type LotEdit =
  | { kind: 'split'; of: PieceRef; a: Pt; b: Pt }
  | { kind: 'split-square'; of: PieceRef; at?: Pt }
  | { kind: 'combine'; of: PieceRef[] }
  | { kind: 'remove'; of: PieceRef; into?: PieceRef }
  | { kind: 'retype'; of: PieceRef; typology: string }
  | { kind: 'line'; of: PieceRef; with: PieceRef; from: Pt; to: Pt }
  | { kind: 'row-cut'; of: PieceRef[]; /** Where the side lines meet the street, as shares of its length. */ cuts: number[]; typology: string; /** How many lots stand attached together, along the row. */ rows?: number[]; /** The street line to face, where the row is turned to another street than its lots face now. */ street?: [Pt, Pt][]; /** Divide only this part of the land. The rest stays with no lot on it. */ part?: { land: Ring; rest: Ring[] } }
  | { kind: 'row-depth'; of: PieceRef[]; depth: number }
  | { kind: 'node'; at: Pt; to: Pt; /** The place on a line where this edit puts a new corner. */ fresh?: true }
  | { kind: 'drop'; at: Pt };
type Plan = { lots: readonly Lot[]; remnants: readonly Remnant[]; hand?: { base: Cell[] } };

/** The middle of the longest line a lot fronts its street on. */
const facing = (l: Pick<Lot, 'lines'>): { front?: Pt } => { const f = l.lines.filter((x) => x.role === 'front').sort((a, b) => Math.hypot(b.a.x - b.b.x, b.a.y - b.b.y) - Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y))[0]; return f ? { front: { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 } } : {}; };
const pieceId = (i: number) => `piece-${i}`;
const refId = (r: PieceRef) => ('lot' in r ? r.lot : pieceId(r.piece));
/** Every piece of the plan the person may edit, by the name it goes by there, with the saved edit it came from. */
export function cellsOfPlan(plan: Plan, hand: HandLots, near?: (r: Ring) => boolean): Map<string, Cell> {
  const saved = new Map(hand.cells.map((c) => [c.id, c])), out = new Map<string, Cell>();
  for (const l of plan.lots) if (!l.polygon.holes.length && (!near || near(l.polygon.outer))) out.set(l.id, (l.hand && saved.get(l.hand)) || { id: l.id, ring: l.polygon.outer, typology: l.typology, ...(l.corner ? facing(l) : {}) });
  plan.remnants.forEach((r, i) => {
    // A piece is edited by its outline, which would take in the land inside a hole.
    if (!editable(r) || r.polygon.holes.length || (near && !near(r.polygon.outer))) return;
    const p = labelPoint(r.polygon), was = hand.cells.find((c) => pointInPolygon(p, cellPolygon(c)) && Math.abs(polygonArea(cellPolygon(c)) - polygonArea(r.polygon)) <= SAME_AREA);
    out.set(pieceId(i), was ? { ...was, typology: null } : { id: pieceId(i), ring: r.polygon.outer, typology: null });
  });
  return out;
}

/** An edit being dragged, put exactly on the corner or line it was dropped near (`near`, m), and what that was. */
export function snapped(plan: Plan, hand: HandLots, edit: LotEdit, near: number): { edit: LotEdit; on: Snap['on'] } {
  if (edit.kind === 'node') {
    const s = snapNode([...cellsOfPlan(plan, hand, around(edit.at)).values()], edit.at, edit.to, near);
    return { edit: { ...edit, to: s.to }, on: s.on };
  }
  if (edit.kind !== 'line') return { edit, on: null };
  const all = cellsOfPlan(plan, hand), a = all.get(refId(edit.of)), b = all.get(refId(edit.with)), s = a && b ? snapLine(a, b, edit.from, edit.to, near) : null;
  return s ? { edit: { ...edit, to: s.to }, on: s.on } : { edit, on: null };
}
const nearRings = (a: Ring, b: Ring) => { const p = bounds(a), q = bounds(b); return p.minX <= q.maxX + 1 && p.maxX >= q.minX - 1 && p.minY <= q.maxY + 1 && p.maxY >= q.minY - 1; };
const around = (p: Pt) => (r: Ring) => { const b = bounds(r); return p.x >= b.minX - 1 && p.x <= b.maxX + 1 && p.y >= b.minY - 1 && p.y <= b.maxY + 1; };

/** The saved edits after one more edit, or why it cannot be drawn. */
export function editLots(plan: Plan, hand: HandLots, edit: LotEdit, newId: () => string): { hand: HandLots; cells: Cell[] } | { refused: string } {
  if (plan.remnants.some((r) => r.reason === PENDING)) return { refused: 'The lots are still being finished. Try again in a moment.' };
  const spot = edit.kind === 'node' || edit.kind === 'drop';
  const all = cellsOfPlan(plan, hand, spot ? around(edit.at) : undefined), lotOf = (id: string) => plan.lots.find((l) => l.id === id);
  const get = (r: PieceRef) => all.get(refId(r)), names = new Map([...all].map(([name, c]) => [c.id, name]));
  const missing = { refused: 'That piece has changed. Select it again.' };
  /** The street line a lot fronts, from one end to the other. */
  const frontOf = (id: string): Pt[] => {
    const f = lotOf(id)?.lines.filter((x) => x.role === 'front') ?? [], meet = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) <= SAME_PLACE, first = f.find((x) => !f.some((o) => o !== x && meet(o.b, x.a))) ?? f[0];
    const line = first ? [first.a] : [];
    for (let x = first; x && line.length <= f.length; x = f.find((o) => meet(o.a, x!.b))) line.push(x.b);
    return line;
  };
  let used: string[] = [], made: Edit;
  if (edit.kind === 'node' || edit.kind === 'drop') {
    made = edit.kind === 'node' ? moveNode([...all.values()], edit.at, edit.to) : dropNode([...all.values()], edit.at);
    if (!refused(made)) used = [...made.cells.map((c) => c.id), ...(made.gone ?? [])];
  } else if (edit.kind === 'line') {
    const a = get(edit.of), b = get(edit.with);
    if (!a || !b) return missing;
    made = slideLine(a, b, edit.from, edit.to); used = [a.id, b.id];
  } else if (edit.kind === 'combine') {
    const cs = edit.of.map(get);
    if (cs.some((c) => !c)) return missing;
    made = combine(cs as Cell[]); used = cs.map((c) => c!.id);
  } else if (edit.kind === 'row-cut' || edit.kind === 'row-depth') {
    const cs = edit.of.map(get);
    if (cs.some((c) => !c)) return missing;
    const row = cs as Cell[], ids = new Set(row.map((c) => c.id)), lots = edit.of.flatMap((r) => ('lot' in r ? [lotOf(r.lot)!] : [])), streetLots = lots.some((l) => !l.corner) ? lots.filter((l) => !l.corner) : lots, fronts = streetLots.flatMap((l) => l.lines.filter((x) => x.role === 'front').map((x): [Pt, Pt] => [x.a, x.b]));
    if (edit.kind === 'row-cut') { made = cutRow(edit.part ? [{ id: 'part', ring: edit.part.land, typology: null }] : row, edit.street ?? fronts, edit.cuts, edit.typology, edit.rows); if (edit.part && !refused(made)) made = { ...made, cells: [...made.cells, ...edit.part.rest.map((ring, k): Cell => ({ id: `rest-${k}`, ring, typology: null }))] }; used = row.map((c) => c.id); }
    else {
      const rear = lots.flatMap((l) => l.lines.filter((x) => x.role === 'rear')), onRear = (p: Pt) => rear.some((x) => closestOnSegment(p, x.a, x.b).dist <= SAME_PLACE);
      const behind = [...all.values()].filter((c) => !ids.has(c.id) && row.some((m) => { const line = nearRings(m.ring, c.ring) ? sharedLine(cellPolygon(m).outer, cellPolygon(c).outer) : null; return !!line && line.slice(1).some((q, i) => onRear({ x: (q.x + line[i]!.x) / 2, y: (q.y + line[i]!.y) / 2 })); }));
      made = rowDepth(row, behind, fronts, edit.depth); used = [...row, ...behind].map((c) => c.id);
    }
  } else {
    const c = get(edit.of), name = refId(edit.of);
    if (!c) return missing;
    if (edit.kind === 'retype') { made = { cells: [{ ...c, typology: edit.typology }] }; used = [c.id]; }
    else if (edit.kind === 'split') { made = split(c, edit.a, edit.b); used = [c.id]; }
    else if (edit.kind === 'split-square') {
      const f = frontOf(name);
      if (f.length < 2) return { refused: 'This land has no street line to split it square to. Draw the line instead.' };
      made = splitSquare(c, f, edit.at ?? middleOf(f)); used = [c.id];
    } else {
      const into = edit.into && get(edit.into), me = lotOf(name);
      const beside = me ? besidePairs(plan.lots).filter((p) => p.a.id === name || p.b.id === name).map((p) => all.get(p.a.id === name ? p.b.id : p.a.id)?.id).filter((x): x is string => !!x) : [];
      made = remove(c, [...all.values()].filter((x) => x.id !== c.id), { ...(into ? { into: into.id } : {}), beside, front: frontOf(name) });
      if (!refused(made)) used = [c.id, ...made.cells.map((x) => x.id)];
    }
  }
  if (refused(made)) return made;
  // Two rows that stood end to end stay two rows.
  const cells = made.cells.map((c) => {
    const l = lotOf(names.get(c.id) ?? '');
    const more = l && c.typology === l.typology ? (made as { cells: Cell[] }).cells.filter((o) => { const m = lotOf(names.get(o.id) ?? ''); return o !== c && m && o.typology === c.typology && standApart(l, m); }).map((o) => o.id) : [];
    return more.length ? { ...c, apart: [...new Set([...(c.apart ?? []), ...more])] } : c;
  });
  const next = withEdit(hand, plan.hand?.base ?? [], used, cells, newId);
  return { hand: next, cells: next.cells.slice(next.cells.length - cells.length) };
}
