/**
 * Editing lots by hand (SPEC Phase 13): the geometry alone. Every edit takes whole pieces of land and gives back pieces
 * that cover the same land, by moving, adding or dropping corners of their outlines, never by cutting shapes with a
 * polygon library, so nothing is lost to rounding. An edit that cannot be drawn says why. Whether the lots it makes
 * meet their rules is not this file's business: hand.ts measures them, and a lot that breaks a rule is kept and shown.
 */
import { closestOnSegment, pointInPolygon, polygonArea, signedArea, type Pt, type Ring } from '../../geometry/index.ts';

/** A piece of land being edited: a lot, or land with no lot on it (`typology` null). */
export interface Cell {
  id: string;
  ring: Ring;
  typology: string | null;
  /** Lots of the same type beside this one that are not attached to it (two rows of townhouses standing end to end). */
  apart?: string[];
}
export type Edit = { cells: Cell[] } | { refused: string };
export const refused = (e: Edit): e is { refused: string } => 'refused' in e;

/** Two points this near are one corner (m): a drafting tolerance, the lot cutter's own. */
export const SAME = 1e-3;
/** A line dropped this near a corner is put on the corner (m), so no short stub of a line is left. A drafting tolerance. */
const SNAP = 0.05;
const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const ccw = (r: Ring): Ring => (signedArea(r) < 0 ? [...r].reverse() : r);
const at = <T>(r: readonly T[], i: number): T => r[((i % r.length) + r.length) % r.length]!;

const LANDLOCK = 'The lines would cross. Move it a shorter way.';

/** The place on an outline nearest a point: the edge it is on, how far off it lies, and the corner it is on, if any. */
function spot(ring: Ring, p: Pt): { edge: number; pt: Pt; dist: number; corner: number } {
  let best = { edge: 0, pt: ring[0]!, dist: Infinity, corner: -1 };
  for (let i = 0; i < ring.length; i++) {
    const c = closestOnSegment(p, ring[i]!, at(ring, i + 1));
    if (c.dist < best.dist) best = { edge: i, pt: c.pt, dist: c.dist, corner: -1 };
  }
  const a = best.edge, b = (a + 1) % ring.length;
  best.corner = d(best.pt, ring[a]!) <= SAME ? a : d(best.pt, ring[b]!) <= SAME ? b : -1;
  return best;
}

/** An outline with a corner where a point lies on it. The point is moved onto a corner it is within `near` of. */
function withCorner(ring: Ring, p: Pt, near = SAME): { ring: Ring; i: number } {
  const s = spot(ring, p), a = s.edge, b = (a + 1) % ring.length;
  if (d(s.pt, ring[a]!) <= near && d(s.pt, ring[a]!) <= d(s.pt, ring[b]!)) return { ring, i: a };
  if (d(s.pt, ring[b]!) <= near) return { ring, i: b };
  return { ring: [...ring.slice(0, a + 1), s.pt, ...ring.slice(a + 1)], i: a + 1 };
}

/** Outlines given corners wherever a corner of another lies on one of their edges. */
function woven(rings: readonly Ring[]): Ring[] {
  return rings.map((r, k) => {
    let out = r;
    rings.forEach((o, j) => { if (j !== k) for (const p of o) { const s = spot(out, p); if (s.dist <= SAME && s.corner < 0) out = [...out.slice(0, s.edge + 1), p, ...out.slice(s.edge + 1)]; } });
    return out;
  });
}

interface Edge { a: number; b: number; from: Pt; to: Pt; cell: number }
/** The edges of woven outlines by corner number, and those with land of the set on one side only. */
function edges(rings: readonly Ring[]): { corner: (p: Pt) => number; outer: Edge[]; inner: Edge[] } {
  const pts: Pt[] = [];
  const corner = (p: Pt) => { const i = pts.findIndex((q) => d(p, q) <= SAME); if (i >= 0) return i; pts.push(p); return pts.length - 1; };
  const all = rings.flatMap((r, cell) => r.map((from, i): Edge => { const to = at(r, i + 1); return { a: corner(from), b: corner(to), from, to, cell }; })).filter((e) => e.a !== e.b);
  const twin = (e: Edge) => all.some((o) => o.a === e.b && o.b === e.a);
  return { corner, outer: all.filter((e) => !twin(e)), inner: all.filter(twin) };
}

/** The outline round pieces that touch along a line; null where they do not make one plain shape. */
export function stitch(rings: readonly Ring[]): Ring | null {
  if (rings.length === 1) return rings[0]!;
  const { outer } = edges(woven(rings)), left = [...outer], loops: Ring[] = [];
  while (left.length) {
    const first = left.shift()!, loop = [first.from];
    for (let e = first; e.b !== first.a;) {
      const i = left.findIndex((x) => x.a === e.b);
      if (i < 0) return null;
      e = left.splice(i, 1)[0]!;
      loop.push(e.from);
    }
    loops.push(loop);
  }
  return loops.length === 1 && signedArea(loops[0]!) > 0 && simple(loops[0]!) ? tidy(loops[0]!) : null;
}

/** An outline without the corners that lie exactly on a line: what is left where a side line used to end. */
const STRAIGHT = 1e-9;
const tidy = (r: Ring): Ring => { const out = r.filter((p, i) => closestOnSegment(p, at(r, i - 1), at(r, i + 1)).dist > STRAIGHT); return out.length >= 3 ? out : r; };

const cross = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
/** True where an outline does not cross or touch itself. */
export function simple(r: Ring): boolean {
  const n = r.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = r[i]!, b = at(r, i + 1);
    if (d(a, b) < SAME / 10) return false;
    for (let j = i + 1; j < n; j++) {
      const p = r[j]!, q = at(r, j + 1);
      if (j === i + 1 || (i === 0 && j === n - 1)) {
        // Next to each other: they may only meet at the corner between them.
        const [far, on, to] = j === i + 1 ? [q, b, a] : [p, a, b];
        if (Math.abs(cross(on, to, far)) <= SAME * d(on, to) && (far.x - on.x) * (to.x - on.x) + (far.y - on.y) * (to.y - on.y) > 0) return false;
        continue;
      }
      if (Math.min(closestOnSegment(a, p, q).dist, closestOnSegment(b, p, q).dist, closestOnSegment(p, a, b).dist, closestOnSegment(q, a, b).dist) < SAME / 10) return false;
      if (cross(a, b, p) > 0 !== cross(a, b, q) > 0 && cross(p, q, a) > 0 !== cross(p, q, b) > 0) return false;
    }
  }
  return true;
}

/** An outline cut in two along a line from one place on it to another; `[the part met going round from the first, the other]`. */
function cutAlong(ring: Ring, line: readonly Pt[], near = SNAP): [Ring, Ring] | null {
  const a = withCorner(ring, line[0]!, near), b = withCorner(a.ring, line[line.length - 1]!, near);
  const i = b.ring.indexOf(at(a.ring, a.i)), j = b.i, r = b.ring, n = r.length, inside = line.slice(1, -1);
  if (i === j) return null;
  const run = (s: number, e: number) => { const out: Ring = []; for (let k = s; ; k = (k + 1) % n) { out.push(r[k]!); if (k === e) return out; } };
  const one = [...run(i, j), ...[...inside].reverse()], two = [...run(j, i), ...inside];
  return simple(one) && simple(two) && signedArea(one) > 0 && signedArea(two) > 0 ? [tidy(one), tidy(two)] : null;
}

/** The line two pieces share, from one end to the other as the first's outline runs, or null where they share none or more than one. */
export function sharedLine(a: Ring, b: Ring): Pt[] | null {
  const [x, y] = woven([a, b]), { inner } = edges([x!, y!]), mine = inner.filter((e) => e.cell === 0);
  const first = mine.filter((e) => !mine.some((o) => o.b === e.a));
  if (first.length !== 1) return null;
  const line = [first[0]!.from];
  for (let e: Edge | undefined = first[0]; e; e = mine.find((o) => o.a === e!.b)) line.push(e.to);
  return line.length === mine.length + 1 ? line : null;
}
const lineLength = (l: readonly Pt[]) => l.slice(1).reduce((s, p, i) => s + d(p, l[i]!), 0);
/** How long a line two pieces share (m). */
export const sharedLength = (a: Ring, b: Ring): number => { const [x, y] = woven([a, b]); return edges([x!, y!]).inner.filter((e) => e.cell === 0).reduce((s, e) => s + d(e.from, e.to), 0); };

/** Where a straight line through two points crosses an outline, each way in and out of it, along the line. */
function crossings(ring: Ring, a: Pt, b: Pt): { p: Pt; t: number }[] {
  const l = d(a, b) || 1, u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, out: { p: Pt; t: number }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = at(ring, i + 1), sp = cross(a, b, p) / l, sq = cross(a, b, q) / l;
    if (sp > 0 === sq > 0) continue;
    const s = sp / (sp - sq), x = { x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s };
    out.push({ p: x, t: (x.x - a.x) * u.x + (x.y - a.y) * u.y });
  }
  return out.sort((x, y) => x.t - y.t);
}
/** The part of a straight line that lies inside an outline, nearest where the line was drawn. */
function chordAt(ring: Ring, a: Pt, b: Pt): [Pt, Pt] | null {
  const c = crossings(ring, a, b), m = d(a, b) / 2, land = { outer: ring, holes: [] };
  let best: [Pt, Pt] | null = null, off = Infinity;
  for (let i = 0; i + 1 < c.length; i++) {
    if (c[i + 1]!.t - c[i]!.t < SAME || !pointInPolygon(mid(c[i]!.p, c[i + 1]!.p), land)) continue;
    const far = Math.max(c[i]!.t - m, m - c[i + 1]!.t, 0);
    if (far < off) { off = far; best = [c[i]!.p, c[i + 1]!.p]; }
  }
  return best;
}

/** Split a piece by a straight line through two points, carried on to its edges. The larger part keeps the id. */
export function split(cell: Cell, a: Pt, b: Pt): Edit {
  if (d(a, b) < SAME) return { refused: 'Draw a line across the lot.' };
  const ring = ccw(cell.ring), c = chordAt(ring, a, b), parts = c && cutAlong(ring, c);
  if (!parts) return { refused: 'That line does not cross the lot.' };
  const [one, two] = parts.sort((x, y) => signedArea(y) - signedArea(x));
  return { cells: [{ ...cell, ring: one }, { ...cell, id: '', ring: two! }] };
}

/** Split a lot square to its street, from the point of its front nearest `p`. */
export function splitSquare(cell: Cell, front: readonly Pt[], p: Pt): Edit {
  let best = { q: front[0]!, dist: Infinity, a: front[0]!, b: front[1]! };
  for (let i = 0; i + 1 < front.length; i++) { const c = closestOnSegment(p, front[i]!, front[i + 1]!); if (c.dist < best.dist) best = { q: c.pt, dist: c.dist, a: front[i]!, b: front[i + 1]! }; }
  const l = d(best.a, best.b) || 1, inward = { x: -(best.b.y - best.a.y) / l, y: (best.b.x - best.a.x) / l };
  return split(cell, best.q, { x: best.q.x + inward.x, y: best.q.y + inward.y });
}

/** The middle of a line, along it. */
export function middleOf(line: readonly Pt[]): Pt {
  let left = lineLength(line) / 2;
  for (let i = 0; i + 1 < line.length; i++) { const l = d(line[i]!, line[i + 1]!); if (left <= l) return { x: line[i]!.x + ((line[i + 1]!.x - line[i]!.x) * left) / (l || 1), y: line[i]!.y + ((line[i + 1]!.y - line[i]!.y) * left) / (l || 1) }; left -= l; }
  return line[line.length - 1]!;
}

/** Combine pieces that touch into one, of the type of the largest lot among them, or of `typology`. */
export function combine(cells: readonly Cell[], typology?: string): Edit {
  if (cells.length < 2) return { refused: 'Choose two or more lots that touch.' };
  const ring = stitch(cells.map((c) => ccw(c.ring)));
  if (!ring) return { refused: 'These do not touch along one line, so they cannot be one lot.' };
  const lots = cells.filter((c) => c.typology).sort((a, b) => Math.abs(signedArea(b.ring)) - Math.abs(signedArea(a.ring))), keep = lots[0] ?? cells[0]!;
  const apart = [...new Set(cells.flatMap((c) => c.apart ?? []))].filter((id) => !cells.some((c) => c.id === id));
  return { cells: [{ id: keep.id, ring, typology: typology ?? keep.typology, ...(apart.length ? { apart } : {}) }] };
}

/** Move the line two pieces share, keeping its direction, by as much as `to` is off it from `from`. Its ends run along the lines they stand on. */
export function slideLine(a: Cell, b: Cell, from: Pt, to: Pt): Edit {
  const ra = ccw(a.ring), rb = ccw(b.ring), line = sharedLine(ra, rb), whole = stitch([ra, rb]);
  if (!line || !whole) return { refused: 'These lots do not share one line.' };
  const p = line[0]!, q = line[line.length - 1]!, l = d(p, q) || 1, n = { x: -(q.y - p.y) / l, y: (q.x - p.x) / l };
  const by = (to.x - from.x) * n.x + (to.y - from.y) * n.y;
  if (Math.abs(by) < SAME) return { cells: [a, b] };
  const c = chordAt(whole, { x: p.x + n.x * by, y: p.y + n.y * by }, { x: q.x + n.x * by, y: q.y + n.y * by });
  // The first's outline runs along the line from p to q, so its land is the part met going round from q to p.
  const parts = c && cutAlong(whole, [c[1], c[0]]);
  return parts ? { cells: [{ ...a, ring: parts[0] }, { ...b, ring: parts[1] }] } : { refused: 'There is no room to move the line that far.' };
}

/**
 * Move a corner. Every piece with the corner moves with it. A corner on the edge of the land being edited (on a street,
 * a park, the site boundary) slides along that edge, since the land there is not the lots' to take or give.
 */
export function moveNode(cells: readonly Cell[], p: Pt, to: Pt): Edit {
  const here = cells.filter((c) => spot(c.ring, p).dist <= SAME);
  if (!here.length) return { refused: 'No lot has a corner there.' };
  // Each keeps a corner wherever another's line meets its edge, so bending one part of a long edge leaves the rest where it is.
  const rings = woven(here.map((c) => withCorner(ccw(c.ring), p).ring)).map((r) => withCorner(r, p)), { outer, corner } = edges(woven(rings.map((r) => r.ring))), me = corner(p);
  const out = outer.filter((e) => e.b === me)[0], on = outer.filter((e) => e.a === me)[0];
  if (!out && !on) {
    const moved = here.map((c, k): Cell => ({ ...c, ring: rings[k]!.ring.map((q, i) => (i === rings[k]!.i ? to : q)) }));
    return moved.every((c) => simple(c.ring) && signedArea(c.ring) > 0) ? { cells: moved } : { refused: LANDLOCK };
  }
  if (here.length === 1) return { refused: 'This corner is on a line that is not between two lots, so it stays.' };
  if (here.length === 2) {
    const [a, b] = [rings[0]!.ring, rings[1]!.ring], line = sharedLine(a, b), whole = stitch([a, b]);
    if (!line || !whole) return { refused: 'These lots do not share one line.' };
    const start = d(line[0]!, p) <= SAME, rest = start ? line.slice(1) : line.slice(0, -1), end = start ? line[line.length - 1]! : line[0]!, q = spot(whole, to).pt;
    if (d(q, end) <= SNAP) return { refused: LANDLOCK };
    const next = start ? [q, ...rest] : [...rest, q], parts = cutAlong(whole, [...next].reverse());
    return parts ? { cells: [{ ...here[0]!, ring: parts[0] }, { ...here[1]!, ring: parts[1] }] } : { refused: LANDLOCK };
  }
  // Three or more pieces meet on a straight edge: the corner slides between the corners either side of it.
  if (!out || !on || closestOnSegment(p, out.from, on.to).dist > SAME) return { refused: 'Three lots meet at this corner of the block, so it stays.' };
  const q = closestOnSegment(to, out.from, on.to).pt;
  const moved = here.map((c, k): Cell => ({ ...c, ring: rings[k]!.ring.map((x, i) => (i === rings[k]!.i ? q : x)) }));
  return moved.every((c) => simple(c.ring) && signedArea(c.ring) > 0) ? { cells: moved } : { refused: LANDLOCK };
}

/**
 * Take a lot out. Its land goes to `into`; or, between two lots beside it on the street (`beside`), half to each, divided
 * square to the street from the middle of its front; or to the lot it shares the longest line with.
 */
export function remove(cell: Cell, near: readonly Cell[], o: { into?: string; beside?: readonly string[]; front?: readonly Pt[] } = {}): Edit {
  const ring = ccw(cell.ring), give = (c: Cell, land: Ring): Cell | null => { const r = stitch([ccw(c.ring), land]); return r && { ...c, ring: r }; };
  const one = (c: Cell | undefined): Edit => { const r = c && give(c, ring); return r ? { cells: [r] } : { refused: 'No lot beside it can take the land in one piece.' }; };
  if (o.into) return one(near.find((c) => c.id === o.into));
  const two = (o.beside ?? []).map((id) => near.find((c) => c.id === id)).filter((c): c is Cell => !!c);
  if (two.length === 2 && o.front && o.front.length > 1) {
    const halves = splitSquare(cell, o.front, middleOf(o.front));
    if (!refused(halves)) {
      const [x, y] = halves.cells.map((c) => c.ring) as [Ring, Ring], flip = sharedLength(two[0]!.ring, x) < sharedLength(two[0]!.ring, y);
      const a = give(two[0]!, flip ? y : x), b = give(two[1]!, flip ? x : y);
      if (a && b) return { cells: [a, b] };
    }
  }
  const by = near.filter((c) => c.typology && c.id !== cell.id).map((c) => ({ c, l: sharedLength(ccw(c.ring), ring) })).filter((x) => x.l > SAME).sort((a, b) => b.l - a.l);
  for (const { c } of by) { const r = one(c); if (!refused(r)) return r; }
  return one(undefined);
}

export const cellArea = (c: Cell): number => polygonArea({ outer: c.ring, holes: [] });
