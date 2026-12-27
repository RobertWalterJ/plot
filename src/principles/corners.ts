/**
 * Loop corners at the edge of the site.
 *
 * A loop leaves its street square, where a run of its far side ends. On a site whose edge slants, that leaves a corner
 * between the leg and the edge that is too deep for one row of lots and too shallow for two: long wedges, or land with no
 * lot at all. Here each end of a finished loop may be moved, so its leg runs to a corner one lot deep from the edge and
 * the lots outside it are one ordinary row. A move is kept only where the whole network is worth more with it
 * (hierarchy.ts, networkWorth) and it brings land along the edge back within reach of a deep lot, and every rule the
 * loop was laid out under still holds: junctions line up or keep their spacing, no new four-way crossing, near square at
 * its street, and room for lots on both sides.
 */
import { filletPolyline } from '../geometry/alignment.ts';
import { lineLength, offset, pt, type Pt } from '../geometry/index.ts';
import { alongLine, crossesRing, densify, distToLine, edgeDist, junctionsOn, type Layout, LINED_UP, type Placed, SEARCH, sideOf, unit } from './curvilinear.ts';

/** Search settings. None is a planning standard. */
export const CORNERS = {
  /** Spacing of the corners tried along the line one lot deep from the edge, and of the junctions tried along the street (m). */
  step: 8,
  foot: 4,
  /** How far a corner or junction may move, in court spacings. */
  reach: 0.75,
  /** Points of the loop next to its leg that may be dropped for the new corner. */
  drop: 3,
  /** Sharpest turn at a corner (radians). */
  turn: Math.PI * 0.55,
  /** Metres of well-fitted frontage a radian of turning is worth, so a loop bends no more than it must. */
  bend: 15,
  /** Least gain for each end moved, in the same metres: a move worth less is not made. */
  gain: 15,
  /** Metres farther out of a deep lot's reach a point of the edge may come to lie: none but for rounding. */
  away: 0.01,
  /** Least of that depth, summed along the edge, a move must bring back into reach: a move that mends nothing is not made. */
  mend: 5,
} as const;

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const near = (a: Pt, b: Pt) => len(sub(a, b)) <= LINED_UP;
/** How far a line turns at `b` (radians). */
const bendAt = (a: Pt, b: Pt, c: Pt) => { const u = unit(sub(b, a)), v = unit(sub(c, b)); return Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))); };
const turning = (p: Placed) => p.line.points.reduce((s, q, i, ps) => (i > 0 && i + 1 < ps.length ? s + bendAt(ps[i - 1]!, q, ps[i + 1]!) : s), 0);

/** One end of a loop: which street it is, and whether the end is its last point. */
interface End { i: number; last: boolean }
const footOf = (L: Layout, e: End) => { const ps = L.placed[e.i]!.line.points; return e.last ? ps[ps.length - 1]! : ps[0]!; };

export function settleCorners(L: Layout, worth: (L: Layout, floor?: number) => number, junctionSpacing: number): void {
  // `floor`: a layout worth no more than this is of no use, so its worth need not be worked out in full.
  const value = (x: Layout, floor = -Infinity) => { const bent = CORNERS.bend * x.placed.reduce((s, p) => s + turning(p), 0); return worth(x, floor + bent) - bent; };
  const loop = (e: End) => { const c = L.placed[e.i]!, par = L.placed[c.parent]; return !c.bulb && !!par && c.line.id === 'X' && c.line.points.length >= 4 && distToLine(footOf(L, e), par.shape) <= LINED_UP; };
  const ends = L.placed.flatMap((_, i) => [{ i, last: false }, { i, last: true }]).filter(loop), done = new Set<End>();
  // How far each point along the edge of the site lies past the back of the deepest lot: a move never adds to it anywhere.
  const edge = [L.input.site.outer, ...L.input.site.holes].flatMap((r) => densify([...r, r[0]!], SEARCH.sample)), deep = Math.max(L.input.lotDepth, L.input.maxLotDepth ?? 0);
  // A street's distances are kept by its shape: one move changes one street, and the rest are not measured again.
  const measured = new WeakMap<readonly Pt[], Float64Array>();
  const from = (shape: readonly Pt[]) => { let v = measured.get(shape); if (!v) { v = Float64Array.from(edge, (q) => distToLine(q, shape)); measured.set(shape, v); } return v; };
  const away = () => { const all = L.placed.map((p) => ({ v: from(p.shape), w: p.width / 2 })); return edge.map((_, i) => Math.max(0, Math.min(...all.map((s) => s.v[i]! - s.w)) - deep)); };
  let now = value(L);
  for (const e of ends) {
    if (done.has(e)) continue;
    const foot = footOf(L, e), pi = L.placed[e.i]!.parent;
    // Two loops that leave their street across from each other move together, so they still line up.
    const mate = ends.find((o) => o.i !== e.i && L.placed[o.i]!.parent === pi && near(footOf(L, o), foot));
    if (mate) done.add(mate);
    const pair = mate ? [e, mate] : [e];
    const far = away(), most = far.reduce((a, b) => a + b, 0);
    // Nothing out of reach, nothing to mend; and land a whole lot depth past reach wants another street, not a corner moved.
    if (most < CORNERS.mend || Math.max(...far) > deep) return;
    let best: { value: number; moved: Placed[] } | null = null;
    for (const f of feetFor(L, pi, foot, junctionSpacing, pair.length)) {
      const was = pair.map((x) => L.placed[x.i]!), choices = pair.map((x) => legsTo(L, x, f));
      if (choices.some((c) => !c.length)) continue;
      const moved = choices.map((c) => c[0]!);
      pair.forEach((x, k) => L.swap(x.i, moved[k]!));
      pair.forEach((x, k) => {
        let top = -Infinity;
        for (const c of choices[k]!) { L.swap(x.i, c); const v = value(L, top); if (v > top + 1e-6) { top = v; moved[k] = c; } }
        L.swap(x.i, moved[k]!);
      });
      const v = value(L, Math.max(now + CORNERS.gain * pair.length, best?.value ?? -Infinity));
      const left = v > now + CORNERS.gain * pair.length && (!best || v > best.value + 1e-6) ? away() : null;
      if (left && left.every((x, i) => x <= far[i]! + CORNERS.away) && left.reduce((a, b) => a + b, 0) <= most - CORNERS.mend) best = { value: v, moved };
      pair.forEach((x, k) => L.swap(x.i, was[k]!));
    }
    if (!best) continue;
    pair.forEach((x, k) => L.swap(x.i, best.moved[k]!));
    now = best.value;
  }
}

/** Places a loop may leave its street from: near where it does now, and as far from every other junction as the spacing asks. */
function feetFor(L: Layout, pi: number, foot: Pt, spacing: number, own: number): Pt[] {
  const line = L.placed[pi]!.shape, total = lineLength(line), reach = CORNERS.reach * L.gap;
  const here = junctionsOn(L, pi), others = here.filter((j) => !near(j.at, foot)).map((j) => j.at);
  // A junction there that is not one of the ends being moved holds them where they are.
  if (here.length - others.length > own) return [foot];
  const at = (s: number) => alongLine(line, s).at, ok = (q: Pt) => len(sub(q, foot)) <= reach && others.every((o) => len(sub(o, q)) >= spacing);
  const out = [foot];
  for (let s = 0; s <= total; s += CORNERS.foot) if (ok(at(s))) out.push(at(s));
  // Just the spacing from another junction, which the steps pass over.
  for (let s = 0; s + 1 <= total; s += 1) if (ok(at(s)) !== ok(at(s + 1))) out.push(ok(at(s)) ? at(s) : at(s + 1));
  return out;
}

/** The loop with this end moved to `foot`: straight on to where it went before, or by a corner one lot deep from the edge. */
function legsTo(L: Layout, e: End, foot: Pt): Placed[] {
  const { input } = L, d = input.lotDepth, w = input.local.width, behind = w / 2 + d * (1 - SEARCH.squeeze);
  const c = L.placed[e.i]!, par = L.placed[c.parent]!, pts = e.last ? [...c.line.points].reverse() : [...c.line.points];
  const side = sideOf(par.shape, pts[1]!), reach = CORNERS.reach * L.gap, lead = par.width / 2 + d;
  const dir = directionAt(par.shape, foot), square = pt(-dir.y * side, dir.x * side);
  const out = near(foot, pts[0]!) ? [c] : [];
  // Streets that leave this loop, and streets that end on it, must still meet it.
  const joined = L.placed.flatMap((p, k) => (k === e.i ? [] : [p.shape[0]!, p.shape[p.shape.length - 1]!])).filter((q) => distToLine(q, c.shape) < w / 2 && distToLine(q, par.shape) > par.width / 2);
  const others = L.placed.map((_, k) => k).filter((k) => k === e.i || k === c.parent || L.placed[k]!.parent === e.i);
  const roomy = (a: Pt, b: Pt, from: number) => !crossesRing(a, b, input.site) && densify([a, b], SEARCH.sample).every((q) => len(sub(q, a)) < from || edgeDist(input.site, q) >= behind - 0.01);
  const corners = offset([input.site], -(w / 2 + d)).flatMap(({ outer: r }) => [...r, ...densify([...r, r[0]!], CORNERS.step)]).filter((q) => sideOf(par.shape, q) === side && pts.slice(0, CORNERS.drop + 1).some((p) => len(sub(p, q)) <= reach));
  for (const q of [null, ...corners]) for (let k = 1; k <= CORNERS.drop && k < pts.length - 2; k++) {
    const line = [foot, ...(q ? [q] : []), ...pts.slice(k)], first = line[1]!, u = unit(sub(first, foot));
    if (u.x * square.x + u.y * square.y < Math.cos(SEARCH.linkSkew) || len(sub(first, foot)) < lead || !roomy(foot, first, lead)) continue;
    if (q && (len(sub(line[2]!, q)) < SEARCH.sample || !roomy(q, line[2]!, 0))) continue;
    if (bendAt(line[0]!, line[1]!, line[2]!) > CORNERS.turn || (line[3] && bendAt(line[1]!, line[2]!, line[3]) > CORNERS.turn)) continue;
    const points = e.last ? [...line].reverse() : line, shape = filletPolyline(points, c.line.corner ?? input.local.minRadius);
    if (joined.some((j) => distToLine(j, shape) > LINED_UP)) continue;
    const half = Math.ceil(shape.length / 2), moved = { ...c, line: { ...c.line, points }, shape };
    if (L.clear({ ...moved, shape: shape.slice(0, half) }, c.parent, others) && L.clear({ ...moved, shape: shape.slice(half - 1).reverse() }, c.parent, others)) out.push(moved);
  }
  return out;
}

/** Direction of a line at the point on it nearest `p`. */
function directionAt(line: readonly Pt[], p: Pt): Pt {
  let best = Infinity, dir = pt(1, 0);
  for (let i = 0; i + 1 < line.length; i++) { const e = distToLine(p, [line[i]!, line[i + 1]!]); if (e < best) { best = e; dir = unit(sub(line[i + 1]!, line[i]!)); } }
  return dir;
}
