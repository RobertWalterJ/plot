/**
 * Whole arrangements of one street block (SPEC 26.5). Land left over is what draws attention to a block; the block is what
 * is designed again. Each arrangement gives all of the block a purpose before any lot is cut: a number of rows, lanes and
 * streets that fills its depth, or a development block with rows of lots on the streets round it. Lines and outlines only:
 * the plan's own street, lane, lot and block layouts say whether one works.
 */
import { convexHull } from '../generators/lots/cells.ts';
import { closestOnSegment, difference, intersection, offset, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';

export interface CompositionInput {
  /** A block already there whose outline is to be found: the outline nearest to it is taken. */
  near?: Polygon;
  /** The street block as the streets leave it, and the land in it that is not fixed. */
  block: Polygon; land: readonly Polygon[];
  /** Street land, and the centre lines a new street may join. */
  row: readonly Polygon[]; streets: readonly { id: string; points: readonly Pt[] }[];
  /** Right-of-way of a new street, and the width of a rear lane where the plan has them (m). */
  width: number; lane: number | null;
  /** Depth of a lot: the least and the most a row may have, the least where it backs onto a lane, and what is wanted (m). */
  depth: { least: number; onLane: number; target: number; most: number };
  /** Land that stays, which a new street stops short of. */
  fixed?: readonly Polygon[];
  /** Streets above a local one, and how far from their line their land reaches (m). */
  main?: readonly { points: readonly Pt[]; half: number }[];
}
/** The block read across, square to one of its street sides. */
export interface CrossSection {
  /** Middle of the side it is read from, along and across (unit vectors). */
  at: Pt; along: Pt; across: Pt; length: number;
  /** Depth of the block (m), and whether a street runs along the far side. */
  depth: number; street: boolean;
  /** Read between two sides with no street: the rows then stand on new streets that cross from the block's own. */
  between?: true;
  /** The divisions tried: new streets, whether rows back onto lanes, the rows, and how deep each would be (m). */
  fits: { streets: number; lanes: boolean; rows: number; depth: number; ok: boolean }[];
}
export interface RowPlan { kind: 'rows'; lines: { points: Pt[]; court: boolean }[]; rows: number; depth: number; lanes: boolean }
export interface DevelopmentPlan { kind: 'development'; land: Polygon; /** Street sides that keep a row of lots, of how many. */ kept: number; sides: number; /** It has the sides on main streets to itself, and the lots are on the others. */ open?: true }
export type Composition = RowPlan | DevelopmentPlan;

/** Search limits, not standards: shortest side read (m), spacing of the readings (m), most new streets, how far a line is carried to a street (m), how alike two directions are (cosine), room left between the end of a court and land that stays (m, past the street's width), least development block (m2), its least frontage and the narrowest part it may have (m), and the most arrangements of each kind. */
export const COMPOSE = { side: 25, step: 5, streets: 3, reach: 60, alike: 0.97, court: 4, least: 2000, open: 20, neck: 14, most: 4 } as const;

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Pt, b: Pt): Pt => { const l = len(a, b) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
const move = (p: Pt, d: Pt, by: number): Pt => ({ x: p.x + d.x * by, y: p.y + d.y * by });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const segs = (r: Ring): [Pt, Pt][] => r.map((p, i) => [p, r[(i + 1) % r.length]!]);
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
/** Along `d` from `p`, how far off each segment is met. */
function meets(p: Pt, d: Pt, all: readonly [Pt, Pt][]): number[] {
  return all.flatMap(([a, b]) => { const e = { x: b.x - a.x, y: b.y - a.y }, c = d.x * e.y - d.y * e.x; if (Math.abs(c) < 1e-9) return []; const w = { x: a.x - p.x, y: a.y - p.y }, t = (w.x * e.y - w.y * e.x) / c, s = (w.x * d.y - w.y * d.x) / c; return t > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9 ? [t] : []; }).sort((a, b) => a - b);
}

/** The straight street sides of a block, longest first. */
export function streetSides(block: Polygon, row: readonly Polygon[]): [Pt, Pt][] {
  const near = row.flatMap((p) => [p.outer, ...p.holes].flatMap(segs)), on = (p: Pt) => near.some(([a, b]) => closestOnSegment(p, a, b).dist < 0.1), out: [Pt, Pt][] = [];
  for (const s of segs(block.outer)) {
    if (len(...s) < 0.5 || !on(move(s[0], unit(...s), len(...s) / 2))) continue;
    const last = out[out.length - 1];
    // A side drawn in several nearly straight pieces is one side.
    if (last && len(last[1], s[0]) < 1 && dot(unit(...last), unit(...s)) > COMPOSE.alike) out[out.length - 1] = [last[0], s[1]]; else out.push([s[0], s[1]]);
  }
  if (out.length > 1 && len(out[out.length - 1]![1], out[0]![0]) < 1 && dot(unit(...out[out.length - 1]!), unit(...out[0]!)) > COMPOSE.alike) { const l = out.pop()!; out[0] = [l[0], out[0]![1]]; }
  return out.filter((s) => len(...s) >= COMPOSE.side).sort((a, b) => len(...b) - len(...a));
}

/** The block read across from one side of each direction it has, with every division into whole rows that was tried. */
export function crossSections(q: CompositionInput): CrossSection[] {
  const out: CrossSection[] = [], ring = segs(q.block.outer), street = q.row.flatMap((p) => [p.outer, ...p.holes].flatMap(segs));
  for (const [a, b] of streetSides(q.block, q.row)) {
    const along = unit(a, b), across = { x: -along.y, y: along.x }; // The ring runs counter-clockwise: the block is on the left.
    if (out.some((o) => Math.abs(dot(o.along, along)) > COMPOSE.alike)) continue;
    const read: { d: number; street: boolean }[] = [];
    for (let t = COMPOSE.step; t < len(a, b); t += COMPOSE.step) { const p = move(move(a, along, t), across, 1e-3), hit = meets(p, across, ring).at(-1); if (hit) { const end = move(p, across, hit); read.push({ d: hit, street: street.some(([x, y]) => closestOnSegment(end, x, y).dist < 0.1) }); } }
    if (!read.length) continue;
    const depth = mid(read.map((r) => r.d)), far = read.filter((r) => r.street).length > read.length / 2, fits: CrossSection['fits'] = [];
    for (let n = 0; n <= COMPOSE.streets; n++) for (const lanes of q.lane ? [true, false] : [false]) {
      // Each new street has a row on both sides. Between two streets stand two rows, back to back or with a lane between; a side with no street has one row beside it.
      const rows = far ? 2 * n + 2 : 2 * n + 1, pairs = Math.floor(rows / 2); if (lanes && !pairs) continue;
      const d = (depth - n * q.width - (lanes ? pairs * q.lane! : 0)) / rows; if (d <= 0) continue;
      fits.push({ streets: n, lanes, rows, depth: d, ok: d >= (lanes ? q.depth.onLane : q.depth.least) && d <= q.depth.most });
    }
    out.push({ at: move(a, along, len(a, b) / 2), along, across, length: len(a, b), depth, street: far, fits });
  }
  // A block with streets along it and none at its ends can also be divided by streets across it, with every row on a new street.
  for (const s of [...out]) {
    if (out.some((o) => Math.abs(dot(o.along, s.across)) > COMPOSE.alike)) continue;
    const read: { d: number; from: number }[] = [], back = { x: -s.along.x, y: -s.along.y };
    for (let t = COMPOSE.step; t < s.depth; t += COMPOSE.step) { const p = move(s.at, s.across, t), to = meets(p, s.along, ring).at(-1), from = meets(p, back, ring).at(-1); if (to && from) read.push({ d: to + from, from }); }
    if (!read.length) continue;
    const depth = mid(read.map((r) => r.d)), fits: CrossSection['fits'] = [];
    for (let n = 1; n <= COMPOSE.streets; n++) { const rows = 2 * n, d = (depth - n * q.width) / rows; if (d > 0) fits.push({ streets: n, lanes: false, rows, depth: d, ok: d >= q.depth.least && d <= q.depth.most }); }
    out.push({ at: move(move(s.at, s.across, s.depth / 2), back, mid(read.map((r) => r.from))), along: s.across, across: s.along, length: s.depth, depth, street: false, between: true, fits });
  }
  return out;
}

/** The street at one depth across the block. Where land that stays lies across it, it stops short as a court on each side that has room for lots. */
function lineAt(q: CompositionInput, s: CrossSection, by: number): { points: Pt[]; court: boolean }[] | null {
  const whole = through(q, s, by); if (!whole) return null;
  const [a, b] = [whole.points[0]!, whole.points[1]!], d = unit(a, b), l = len(a, b), hits = offset([...(q.fixed ?? [])], q.width / 2).flatMap((f) => meets(a, d, segs(f.outer)).filter((t) => t < l));
  if (!hits.length) return [whole];
  const clear = q.width / 2 + COMPOSE.court, first = Math.min(...hits) - clear, last = Math.max(...hits) + clear, out: { points: Pt[]; court: boolean }[] = [], long = 2 * q.depth.target;
  if (first >= long) out.push({ points: [a, move(a, d, first)], court: true });
  if (!whole.court && l - last >= long) out.push({ points: [b, move(a, d, last)], court: true });
  return out.length ? out : null;
}
/** From a street to a street, or from a street to a court. */
function through(q: CompositionInput, s: CrossSection, by: number): { points: Pt[]; court: boolean } | null {
  const centre = move(s.at, s.across, by), ways = q.streets.flatMap((x) => x.points.slice(1).map((p, i) => [x.points[i]!, p] as [Pt, Pt])), ring = segs(q.block.outer);
  const end = (d: Pt) => { const edge = meets(centre, d, ring).at(-1) ?? 0, to = meets(centre, d, ways).find((t) => t >= edge - 0.5 && t <= edge + COMPOSE.reach); return { edge, to }; };
  const back = { x: -s.along.x, y: -s.along.y }, a = end(back), b = end(s.along);
  if (a.to !== undefined && b.to !== undefined) return { points: [move(centre, back, a.to), move(centre, s.along, b.to)], court: false };
  // A court stops a lot's depth short of the far edge, so homes stand round its end.
  if (a.to !== undefined && b.edge + a.edge > 2 * q.depth.target) return { points: [move(centre, back, a.to), move(centre, s.along, b.edge - q.depth.target - q.width / 2)], court: true };
  if (b.to !== undefined && b.edge + a.edge > 2 * q.depth.target) return { points: [move(centre, s.along, b.to), move(centre, back, a.edge - q.depth.target - q.width / 2)], court: true };
  return null;
}

/** Whole rows that fill the block, nearest the wanted depth first, and those whose streets would reach no other. One with no new street is given only for its lanes: the lots are cut that way now. */
export function rowPlans(q: CompositionInput, sections: readonly CrossSection[]): { plans: RowPlan[]; unreached: Omit<RowPlan, 'lines'>[] } {
  const unreached: Omit<RowPlan, 'lines'>[] = [], out = sections.flatMap((s) => s.fits.filter((f) => f.ok && (f.streets || q.lane)).flatMap((f): RowPlan[] => {
    const pair = 2 * f.depth + (f.lanes ? q.lane! : 0), lines = Array.from({ length: f.streets }, (_, i) => lineAt(q, s, (s.between ? f.depth * (2 * i + 1) : pair * (i + 1)) + q.width * (i + 0.5)));
    if (lines.some((l) => !l)) { unreached.push({ kind: 'rows', rows: f.rows, depth: f.depth, lanes: f.lanes }); return []; }
    return [{ kind: 'rows', lines: lines.flatMap((l) => l!), rows: f.rows, depth: f.depth, lanes: f.lanes }];
  }));
  return { plans: out.sort((a, b) => Math.abs(a.depth - q.depth.target) - Math.abs(b.depth - q.depth.target) || a.lines.length - b.lines.length).slice(0, COMPOSE.most), unreached };
}

/** Land for one development block: all of it, or what is behind rows of lots on some of its streets, open to a street on the rest. */
export function developmentPlans(q: CompositionInput): DevelopmentPlan[] {
  const sides = streetSides(q.block, q.row), out: DevelopmentPlan[] = [], street = q.row.flatMap((p) => [p.outer, ...p.holes].flatMap(segs)); if (!sides.length) return out;
  const opens = (p: Polygon) => segs(p.outer).reduce((n, [a, b]) => n + (street.some(([x, y]) => closestOnSegment(move(a, unit(a, b), len(a, b) / 2), x, y).dist < 0.1) ? len(a, b) : 0), 0);
  const add = (behind: readonly Polygon[], kept: number, open?: true) => {
    // Without its narrow ends, which go back to the lots beside them.
    const cut = behind.length ? difference([...q.land], [...behind]) : [...q.land], whole = cut.flatMap((p) => (behind.length ? intersection(offset(offset([p], -COMPOSE.neck / 2), COMPOSE.neck / 2), [p]) : [p])).sort((a, b) => polygonArea(b) - polygonArea(a))[0];
    if (!whole || whole.holes.length || polygonArea(whole) < COMPOSE.least || opens(whole) < COMPOSE.open) return;
    if (!out.some((o) => Math.abs(polygonArea(o.land) - polygonArea(whole)) < 1 && totalArea(intersection([o.land], [whole])) > polygonArea(whole) - 1)) out.push({ kind: 'development', land: whole, kept, sides: sides.length, ...(open ? { open } : {}) });
  };
  const band = ([a, b]: [Pt, Pt], from = 0, to = len(a, b)): Polygon => { const d = unit(a, b), n = { x: -d.y, y: d.x }, p = move(a, d, from), r = move(a, d, to); return { outer: [move(p, n, -1), move(r, n, -1), move(r, n, q.depth.target), move(p, n, q.depth.target)], holes: [] }; };
  if (sides.length > 1) {
    // Rows on every street but the one it opens to, the shortest first, then a row on the longest street only.
    for (const open of [...sides].reverse()) if (len(...open) >= COMPOSE.open) add(sides.filter((s) => s !== open).map((s) => band(s, -q.depth.target, len(...s) + q.depth.target)), sides.length - 1);
    if (sides.length > 2) add([band(sides[0]!, -q.depth.target, len(...sides[0]!) + q.depth.target)], 1);
  } else {
    // One street: the row leaves room beside it for the way in.
    const l = len(...sides[0]!), room = Math.max(COMPOSE.open, COMPOSE.neck) + 1;
    if (l - room >= COMPOSE.side) { add([band(sides[0]!, room, l + 1)], 1); add([band(sides[0]!, -1, l - room)], 1); }
  }
  // Of the outlines that keep rows on as many streets, the one that fills most of its own hull lays out best.
  // For a block that is already there, the one nearest to it is better still: it is asked to change shape, not to move.
  const plain = (p: DevelopmentPlan) => { if (!q.near) return polygonArea(p.land) / polygonArea({ outer: convexHull(p.land.outer), holes: [] }); const both = totalArea(intersection([p.land], [q.near])); return both / (polygonArea(p.land) + polygonArea(q.near) - both); }, best = [...new Set(out.map((o) => o.kept))].sort((a, b) => b - a).map((k) => out.filter((o) => o.kept === k).sort((a, b) => plain(b) - plain(a))[0]!);
  out.length = 0; out.push(...best);
  // Homes on a private lane have no driveway to the street in front, so where a main street passes, the block can face it and the lots the rest.
  const isMain = ([a, b]: [Pt, Pt]) => (q.main ?? []).some((s) => s.points.slice(1).some((p, i) => closestOnSegment(move(a, unit(a, b), len(a, b) / 2), s.points[i]!, p).dist < s.half)), quiet = sides.filter((s) => !isMain(s));
  if (quiet.length && quiet.length < sides.length) add(quiet.map((s) => band(s, -q.depth.target, len(...s) + q.depth.target)), quiet.length, true);
  add([], 0);
  return out;
}

/** The land the division of a block has to fill, in words: which numbers of rows were tried and how deep each would be. */
export function sectionText(s: CrossSection, depth: CompositionInput['depth']): string {
  const plain = s.fits.filter((f) => !f.lanes).slice(0, 3), n0 = (v: number) => Math.round(v), tried = plain.map((f) => `${f.rows} ${f.rows === 1 ? 'row' : 'rows'}${f.streets ? ` and ${f.streets === 1 ? 'a new street' : `${f.streets} new streets`}` : ''} would be ${n0(f.depth)} m deep${f.rows > 1 ? ' each' : ''}`);
  const fit = s.fits.filter((f) => f.ok).length;
  return `${s.between ? `Between its ends the block is ${n0(s.depth)} m long, with streets across it.` : `The block is ${n0(s.depth)} m deep.`} ${tried.map((t, i) => (i ? t : t[0]!.toUpperCase() + t.slice(1))).join('; ')}. ${fit ? '' : `None is between ${n0(depth.least)} and ${n0(depth.most)} m, so rows alone do not fill it.`}`.trim();
}
