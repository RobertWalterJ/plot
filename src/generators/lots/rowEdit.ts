/**
 * Editing a whole row of lots by hand (SPEC 24.5): new side lines across the row, or one depth along it. Like edit.ts, it
 * takes whole pieces and gives back pieces that cover the same land, moving only the lines inside them: the street line,
 * the ends of the row and every piece not named stay where they are. Whether the lots meet their rules is hand.ts's business.
 */
import { closestOnSegment, intersection, pointInPolygon, signedArea, totalArea, type Pt, type Ring } from '../../geometry/index.ts';
import { ahead, at, ccw, cutAlong, lineLength, SAME, sharedLine, spot, stitch, type Cell, type Edit } from './edit.ts';

const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const area = (r: Ring) => Math.abs(signedArea(r));
/** How far a line is carried on past its ends to find the edge of the land (m): longer than any lot. */
const FAR = 300;
/** The most a street line may turn at a corner and still be the front of the same row (degrees). */
const TURN = 25;
/** The least share of the street line a row's depth is measured from: under it, the row has no one depth. */
const STRAIGHT = 0.6;

/** A path carried on at both ends, cut to the part of it inside an outline that holds `through`. */
function inside(ring: Ring, path: readonly Pt[], through: Pt): Pt[] | null {
  const on = (a: Pt, b: Pt): Pt => { const l = d(a, b) || 1; return { x: b.x + ((b.x - a.x) / l) * FAR, y: b.y + ((b.y - a.y) / l) * FAR }; };
  const p = [on(path[1]!, path[0]!), ...path, on(path[path.length - 2]!, path[path.length - 1]!)], hits: { t: number; p: Pt }[] = [];
  let run = 0, here = 0, near = Infinity;
  const starts: number[] = [];
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i]!, b = p[i + 1]!, l = d(a, b), c = closestOnSegment(through, a, b);
    starts.push(run);
    if (c.dist < near) { near = c.dist; here = run + d(a, c.pt); }
    if (l > 0) for (let k = 0; k < ring.length; k++) {
      const q = ring[k]!, r = at(ring, k + 1), side = (x: Pt) => ((b.x - a.x) * (x.y - a.y) - (b.y - a.y) * (x.x - a.x)) / l, s = side(q), e = side(r);
      if (s > 0 === e > 0) continue;
      const u = s / (s - e), x = { x: q.x + (r.x - q.x) * u, y: q.y + (r.y - q.y) * u }, t = ((x.x - a.x) * (b.x - a.x) + (x.y - a.y) * (b.y - a.y)) / l;
      if (t >= -SAME && t < l + SAME && !hits.some((h) => d(h.p, x) <= SAME)) hits.push({ t: run + t, p: x });
    }
    run += l;
  }
  hits.sort((a, b) => a.t - b.t);
  const to = hits.findIndex((h) => h.t > here), from = hits[to - 1], end = hits[to];
  if (!from || !end || end.t - from.t < SAME) return null;
  return [from.p, ...p.slice(1, -1).filter((_, i) => starts[i + 1]! > from.t + SAME && starts[i + 1]! < end.t - SAME), end.p];
}
/** A place along a path, by its distance from the start. */
function along(path: readonly Pt[], s: number): Pt {
  let left = Math.max(0, s);
  for (let i = 1; i < path.length; i++) { const a = path[i - 1]!, b = path[i]!, l = d(a, b); if (left <= l || i === path.length - 1) { const t = l > 0 ? Math.min(1, left / l) : 0; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; } left -= l; }
  return path[path.length - 1]!;
}

/** The street line of a row's land: the lots' `own` alone, or carried on along the outline while it runs on the same way (land with no lot on it at the end of the row). */
export function frontOfRow(land: Ring, fronts: readonly (readonly [Pt, Pt])[], own = false): Pt[] | null {
  const r = ccw(land), n = r.length, onFront = (a: Pt, b: Pt) => fronts.some(([p, q]) => closestOnSegment({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, p, q).dist <= SAME);
  const mark = r.map((p, i) => onFront(p, at(r, i + 1)));
  if (!mark.includes(true) || !mark.includes(false)) return null;
  let i = mark.findIndex((m, k) => m && !at(mark, k - 1)), j = i;
  while (at(mark, j + 1) && j - i < n) j++;
  if (mark.filter(Boolean).length !== j - i + 1) return null;
  const turn = (k: number) => { const a = at(r, k - 1), b = at(r, k), c = at(r, k + 1), t = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) * 180) / Math.PI; };
  // Not on round a street corner, however many short lines it is drawn with.
  if (!own) {
    for (let sum = 0; j - i < n - 2 && (sum += turn(j + 1)) <= TURN;) j++;
    for (let sum = 0; j - i < n - 2 && (sum += turn(i)) <= TURN;) i--;
  }
  return Array.from({ length: j - i + 2 }, (_, k) => at(r, i + k));
}

/** A row's land cut again by lines square to its street, at shares of the front (0 to 1, in order). `rows` are how many lots stand attached together. */
export function cutRow(cells: readonly Cell[], fronts: readonly (readonly [Pt, Pt])[], cuts: readonly number[], typology: string, rows: readonly number[] = []): Edit {
  const land = stitch(cells.map((c) => ccw(c.ring)));
  if (!land) return { refused: 'These lots do not make one piece of land.' };
  const front = frontOfRow(land, fronts);
  if (!front) return { refused: 'This row has no single street line to divide.' };
  const long = lineLength(front), stops = [0, ...cuts.map((c) => c * long), long], out: Ring[] = [];
  let left: Ring = land;
  for (let k = 1; k < stops.length - 1; k++) {
    const s = stops[k]!, w = Math.min(s - stops[k - 1]!, stops[k + 1]! - s) / 2;
    if (w < SAME) return { refused: 'Two side lines would meet on the street.' };
    // Square to the street over the width of the lots either side, so lots on a curve open evenly.
    const p = along(front, s), a = along(front, s - w), b = along(front, s + w), l = d(a, b), to = { x: p.x - (b.y - a.y) / l, y: p.y + (b.x - a.x) / l };
    const line = inside(left, [p, to], { x: (p.x + to.x) / 2, y: (p.y + to.y) / 2 }), parts = line && cutAlong(left, line);
    if (!parts) return { refused: 'A side line would not reach the back of the row.' };
    const before = along(front, (stops[k - 1]! + s) / 2), [mine, rest] = spot(parts[0], before).dist <= spot(parts[1], before).dist ? parts : [parts[1], parts[0]];
    if (spot(rest, along(front, (s + stops[k + 1]!) / 2)).dist > SAME) return { refused: 'A side line would cut off part of the street line.' };
    out.push(mine); left = rest;
  }
  out.push(left);
  const id = (k: number) => `row-${k}`;
  let end = 0;
  const breaks = new Set(rows.map((n) => (end += n)));
  return { cells: out.map((ring, k): Cell => ({ id: id(k), ring, typology, ...(breaks.has(k) && k > 0 ? { apart: [id(k - 1)] } : {}) })), gone: cells.map((c) => c.id) };
}

/** Pieces of land shared out again among the pieces they were, by the lines that parted those, carried on to the edge. */
function redivide(land: readonly Ring[], cells: readonly Cell[]): Cell[] | null {
  let parts = [...land];
  for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
    const line = sharedLine(ccw(cells[i]!.ring), ccw(cells[j]!.ring));
    if (!line) continue;
    const m = along(line, lineLength(line) / 2), k = parts.findIndex((r) => pointInPolygon(m, { outer: r, holes: [] }));
    if (k < 0) continue;
    const path = inside(parts[k]!, line, m), cut = path && cutAlong(parts[k]!, path);
    if (!cut) return null;
    parts = [...parts.slice(0, k), ...parts.slice(k + 1), ...cut];
  }
  const mine = new Map<Cell, Ring[]>();
  for (const r of parts) {
    const best = cells.map((c) => ({ c, s: totalArea(intersection([{ outer: r, holes: [] }], [{ outer: ccw(c.ring), holes: [] }])) })).sort((a, b) => b.s - a.s)[0]!;
    mine.set(best.c, [...(mine.get(best.c) ?? []), r]);
  }
  const out: Cell[] = [];
  for (const c of cells) {
    const r = mine.get(c) ?? [];
    if (!r.length) { if (c.typology) return null; continue; }
    const one = stitch(r);
    if (one) out.push({ ...c, ring: one });
    else if (c.typology) return null;
    else r.forEach((ring, k) => out.push({ ...c, id: k ? `${c.id}~${k}` : c.id, ring }));
  }
  return out;
}

/** One depth along a row, measured square from the street line given in `fronts` and carried on straight past it. The land comes from, or goes to, the pieces behind it. */
export function rowDepth(row: readonly Cell[], behind: readonly Cell[], fronts: readonly (readonly [Pt, Pt])[], depth: number): Edit {
  const none = { refused: 'There is no room for that depth. The land behind the row runs out.' };
  if (!behind.length) return { refused: 'The row backs onto land its lots cannot use, so its depth stays.' };
  const mine = stitch(row.map((c) => ccw(c.ring))), back = stitch(behind.map((c) => ccw(c.ring))), line = mine && back && sharedLine(mine, back), front = mine && frontOfRow(mine, fronts, true);
  if (!mine || !back || !line || !front) return { refused: 'The land behind this row is in pieces that do not join, so its depth cannot be set at once.' };
  const open = ahead(mine, back, line), whole = stitch([mine, open.front]);
  if (!whole) return none;
  // The street line, moved in by the depth, each corner along the middle of its angle.
  const n = front.slice(1).map((q, i) => { const p = front[i]!, l = d(p, q); return { x: -(q.y - p.y) / l, y: (q.x - p.x) / l }; });
  const rear = front.map((p, i) => { const a = n[Math.max(0, i - 1)]!, b = n[Math.min(n.length - 1, i)]!, k = 1 + a.x * b.x + a.y * b.y; return { x: p.x + (depth * (a.x + b.x)) / k, y: p.y + (depth * (a.y + b.y)) / k }; });
  // Where the street turns a corner within the depth, the line runs on straight from the longest part that does not.
  const kept = (i: number) => (rear[i]!.x - rear[i - 1]!.x) * (front[i]!.x - front[i - 1]!.x) + (rear[i]!.y - rear[i - 1]!.y) * (front[i]!.y - front[i - 1]!.y) > 0;
  let run: Pt[] = [], best: Pt[] = [];
  for (let i = 1; i < rear.length; i++) { if (kept(i)) run = run.length ? [...run, rear[i]!] : [rear[i - 1]!, rear[i]!]; else run = []; if (run.length && lineLength(run) > (best.length ? lineLength(best) : 0)) best = run; }
  if (best.length < 2 || lineLength(best) < lineLength(front) * STRAIGHT) return { refused: 'The street curves too tightly for that depth.' };
  const path = inside(whole, best, along(best, lineLength(best) / 2)), parts = path && cutAlong(whole, path);
  if (!parts) return none;
  const holds = (r: Ring) => front.slice(1).every((q, i) => spot(r, { x: (q.x + front[i]!.x) / 2, y: (q.y + front[i]!.y) / 2 }).dist <= SAME), k = parts.findIndex(holds);
  if (k < 0) return none;
  const over = stitch([parts[1 - k]!, ...open.rest]), a = redivide([parts[k]!], row), b = redivide(over ? [over] : [parts[1 - k]!, ...open.rest], behind);
  if (!a || !b) return none;
  const was = [...row, ...behind].reduce((s, c) => s + area(c.ring), 0), now = [...a, ...b].reduce((s, c) => s + area(c.ring), 0);
  return Math.abs(was - now) > SAME * (row.length + behind.length) ? none : { cells: [...a, ...b], gone: behind.filter((c) => !b.some((x) => x.id === c.id)).map((c) => c.id) };
}
