/**
 * Where sidewalks meet at a corner (SPEC 6.4): each runs on across the street it comes to where there is a sidewalk on the
 * far side to reach, with a curb ramp and tactile strip at each curb. Where there is none, the sidewalk stops at the one it
 * meets on the corner. A crossing is the space between the sidewalks' own lines carried over the pavement. It says nothing
 * of stop signs, signals or paint, which the municipality decides. Pure functions.
 */
import data from '../../rulesets/ontario-191-11/curb-ramps.json' with { type: 'json' };
import streets from '../../rulesets/plot-design-defaults/streets.json' with { type: 'json' };
import { bufferLine, difference, intersection, offsetRound, polygonArea, pt, union, type Polygon, type Pt } from '../geometry/index.ts';
import { circlePolygon, distanceToRing } from '../generators/roads/ends.ts';
import { loadRuleset, resolveIfApplicable } from '../rules/index.ts';

const RAMPS = loadRuleset(data), ramp = (k: string) => resolveIfApplicable(RAMPS, `street.${k}`)!.value;
const WIDTH = ramp('ramp.width'), SETBACK = ramp('tactile.setback'), DEPTH = ramp('tactile.depth');
/** How long a ramp is: the height of the curb at the steepest slope allowed (m). */
const LENGTH = resolveIfApplicable(loadRuleset(streets), 'design.street.curb.height')!.value / (ramp('ramp.slope') / 100);

/** Two streets make a corner between these angles (degrees); more is a street going on past, less a sliver between two that part. */
const LEAST = 30, MOST = 150;
/** Pieces smaller than this are rounding (m2). */
const CRUMB = 0.05;

const inRing = (p: Pt, o: readonly Pt[]) => { let hit = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const a = o[i]!, b = o[j]!; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit; } return hit; };
const inside = (p: Pt, polys: readonly Polygon[]) => polys.some((q) => inRing(p, q.outer) && !q.holes.some((h) => inRing(p, h)));

const gone = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The line `d` metres to the left of a polyline (to the right where negative), its corners mitred. */
export function besideLine(points: readonly Pt[], d: number): Pt[] {
  const p = points.filter((q, i) => !i || gone(q, points[i - 1]!) > 1e-6), dir = p.slice(1).map((q, i) => { const l = gone(p[i]!, q); return pt((q.x - p[i]!.x) / l, (q.y - p[i]!.y) / l); });
  return p.map((q, i) => {
    const a = dir[Math.max(0, i - 1)]!, b = dir[Math.min(dir.length - 1, i)]!, n = pt(-(a.y + b.y), a.x + b.x), l = Math.hypot(n.x, n.y) || 1, half = Math.max(0.3, l / 2);
    return pt(q.x + (n.x / l) * (d / half), q.y + (n.y / l) * (d / half));
  });
}

/** A sidewalk beside an arm: from the middle of the street to its own middle, and its width (m). */
export interface ArmWalk { off: number; width: number }
/** One way out of a junction. `out` runs from the junction; left and right are looking that way. */
export interface Arm { street: string; out: readonly Pt[]; pavement: number; left: ArmWalk | null; right: ArmWalk | null }
export interface CornerQuery { at: Pt; arms: readonly Arm[]; pavement: readonly Polygon[]; /** Curb radius at the corners (m). */ curb: number }
export interface Corners {
  /** The way over the pavement, between the lines of the sidewalk. */
  crossings: Polygon[];
  /** Sidewalk out to each curb, and what is taken off where a sidewalk stops at the corner. */
  add: Polygon[];
  cut: Polygon[];
  ramps: Polygon[];
  tactile: Polygon[];
}

type Side = 'left' | 'right';
const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
const walkLine = (a: Arm, s: Side) => besideLine(a.out, (s === 'left' ? 1 : -1) * a[s]!.off);
/** Where the ray from `p` along the unit vector `u` first meets a line, whose first piece is carried back past its start. */
function meet(p: Pt, u: Pt, line: readonly Pt[], back: number): number | null {
  const [a, b] = [line[0]!, line[1]!], l = gone(a, b) || 1, long = [pt(a.x - ((b.x - a.x) / l) * back, a.y - ((b.y - a.y) / l) * back), ...line.slice(1)];
  let best: number | null = null;
  for (let i = 0; i + 1 < long.length; i++) {
    const c = long[i]!, d = long[i + 1]!, ex = d.x - c.x, ey = d.y - c.y, k = u.x * ey - u.y * ex;
    if (Math.abs(k) < 1e-9) continue;
    const t = ((c.x - p.x) * ey - (c.y - p.y) * ex) / k, f = ((c.x - p.x) * u.y - (c.y - p.y) * u.x) / k;
    if (t > 0 && f >= 0 && f <= 1 && (best === null || t < best)) best = t;
  }
  return best;
}
/** A line without its first `d` metres, or only those. */
function parted(line: readonly Pt[], d: number): { first: Pt[]; rest: Pt[] } {
  const first = [line[0]!];
  let left = d;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, l = gone(a, b);
    if (l > left) { const at = pt(a.x + ((b.x - a.x) * left) / l, a.y + ((b.y - a.y) * left) / l); return { first: [...first, at], rest: [at, ...line.slice(i)] }; }
    first.push(b);
    left -= l;
  }
  return { first, rest: [line[line.length - 1]!] };
}
/** How far along a line the nearest place to a point is. */
function along(line: readonly Pt[], p: Pt): number {
  let best = { t: 0, d: Infinity }, sum = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, l = gone(a, b), f = l ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l))) : 0, d = Math.hypot(p.x - a.x - f * (b.x - a.x), p.y - a.y - f * (b.y - a.y));
    if (d < best.d) best = { t: sum + f * l, d };
    sum += l;
  }
  return best.t;
}

/** Where one line first meets another going out from the junction, and how far along it that is. */
function crossOf(line: readonly Pt[], with_: readonly Pt[], back: number): { at: Pt; t: number } | null {
  let sum = 0;
  for (let k = 0; k + 1 < line.length; k++) {
    const p = line[k]!, r = line[k + 1]!, l = gone(p, r) || 1, u = pt((r.x - p.x) / l, (r.y - p.y) / l), m = meet(p, u, with_, back);
    if (m !== null && m <= l) return { at: pt(p.x + u.x * m, p.y + u.y * m), t: sum + m };
    sum += l;
  }
  return null;
}

export function streetCorners(q: CornerQuery): Corners {
  const none: Corners = { crossings: [], add: [], cut: [], ramps: [], tactile: [] };
  const arms = q.arms.filter((a) => a.out.length > 1), n = arms.length;
  if (n < 2) return none;
  const way = arms.map((a) => { const p = parted(a.out, q.curb).first, e = p[p.length - 1]!; return (Math.atan2(e.y - a.out[0]!.y, e.x - a.out[0]!.x) * 180) / Math.PI; });
  const order = arms.map((_, i) => i).sort((i, j) => way[i]! - way[j]!), placeOf = new Map(order.map((i, k) => [i, k]));
  /** The next arm round, leftward or rightward, and how far round it is (degrees). */
  const next = (i: number, s: Side) => { const j = order[(placeOf.get(i)! + (s === 'left' ? 1 : n - 1)) % n]!; return { j, turn: (((s === 'left' ? way[j]! - way[i]! : way[i]! - way[j]!) % 360) + 360) % 360 }; };
  const widest = Math.max(...arms.map((a) => a.pavement)), reach = Math.max(...arms.flatMap((a) => [a.left?.off ?? 0, a.right?.off ?? 0]));
  const near = intersection([circlePolygon(q.at, 2 * (widest + q.curb + reach), 0.5)], q.pavement);

  const clear = (p: Pt) => (inside(p, near) ? 0 : Math.min(...near.map((x) => Math.min(...[x.outer, ...x.holes].map((r) => distanceToRing(p, r))))));
  interface Landing { at: Pt; /** Sidewalk to a landing set back from where the two lines meet. */ pad: Polygon[] }
  const landings = new Map<string, Landing | null>();
  /** Where the sidewalk of an arm meets that of the next one round, set back into the corner until a ramp fits before the curb. */
  const landing = (i: number, side: Side): Landing | null => {
    const b = next(i, side), key = side === 'left' ? `${i}:${b.j}` : `${b.j}:${i}`, had = landings.get(key);
    if (had !== undefined) return had;
    let out: Landing | null = null;
    const a = arms[i]!, o = arms[b.j]!, w = a[side], v = o[other(side)];
    if (w && v && b.j !== i && b.turn >= LEAST && b.turn <= MOST) {
      const mine = walkLine(a, side), theirs = walkLine(o, other(side)), m = crossOf(mine, theirs, reach);
      if (m) {
        const mid = ((way[i]! + (side === 'left' ? 1 : -1) * (b.turn / 2)) * Math.PI) / 180, on = (d: number) => pt(m.at.x + d * Math.cos(mid), m.at.y + d * Math.sin(mid));
        let d = 0;
        while (d < q.curb && clear(on(d)) < LENGTH) d += SETBACK;
        const p = on(d);
        // The sidewalk leaves each line far enough back to reach the landing at an easy angle.
        out = { at: p, pad: d ? [[mine, m.t] as const, [theirs, along(theirs, m.at)] as const].flatMap(([line, t], k) => bufferLine([parted(line, t + 2 * d).rest[0]!, p], (k ? v : w).width / 2)).concat(circlePolygon(p, Math.max(w.width, v.width) / 2)) : [] };
      }
    }
    landings.set(key, out);
    return out;
  };

  interface Found { from: { arm: number; side: Side }; to: { arm: number; side: Side } | null; over: Polygon; line: Pt[]; pads: Polygon[]; width: number; enter: number; leave: number; straight: boolean }
  const best = new Map<number, Found>();
  for (let i = 0; i < n; i++) for (const side of ['left', 'right'] as const) {
    const a = arms[i]!, walk = a[side], b = next(i, side);
    if (!walk || walk.width < WIDTH || b.j === i || b.turn < LEAST || b.turn > MOST) continue;
    const c = next(b.j, side), on = c.j !== i ? arms[c.j]! : null, mine = walkLine(a, side), theirs = on?.[other(side)] ?? null;
    let line: Pt[] | null = null, width = walk.width;
    const straight = !!theirs && b.turn + c.turn > MOST && b.turn + c.turn < 360 - MOST;
    const from = landing(i, side), to = straight ? landing(c.j, other(side)) : null;
    if (straight) {
      // On along the same side of the street, or over to where the sidewalk opposite stands.
      const far = walkLine(on!, other(side)), step = gone(mine[0]!, far[0]!) < CRUMB && !from?.pad.length && !to?.pad.length ? 0 : arms[b.j]!.pavement / 2 + q.curb;
      line = [...(from ? [from.at] : parted(mine, step).rest.reverse()), ...(to ? [to.at] : parted(far, step).rest)];
      width = Math.min(width, theirs!.width);
    } else {
      const land = arms[b.j]![side] ? walkLine(arms[b.j]!, side) : theirs ? walkLine(on!, other(side)) : null, l = gone(mine[0]!, mine[1]!) || 1, u = pt((mine[0]!.x - mine[1]!.x) / l, (mine[0]!.y - mine[1]!.y) / l);
      const start = from?.at ?? mine[0]!, t = land && meet(start, u, land, reach);
      if (t) line = [...(from ? [] : [...mine].reverse()), ...(from ? [start] : []), pt(start.x + u.x * t, start.y + u.y * t)];
    }
    if (!line || line.length < 2) continue;
    // The street at this junction, not the turning circle or next street the sidewalk comes to.
    const over = intersection(bufferLine(line, width / 2), near).filter((p) => polygonArea(p) > CRUMB).map((p) => ({ p, d: distanceToRing(q.at, p.outer) })).sort((x, y) => x.d - y.d)[0]?.p;
    if (!over) continue;
    const ts = over.outer.map((p) => along(line, p)), enter = Math.min(...ts), leave = Math.max(...ts);
    if (leave - enter > 2 * (arms[b.j]!.pavement + 2 * q.curb)) continue;
    const had = best.get(b.j);
    if (had && (had.straight === straight ? had.leave - had.enter <= leave - enter : had.straight)) continue;
    best.set(b.j, { from: { arm: i, side }, to: straight ? { arm: c.j, side: other(side) } : null, over, line, pads: [...(from?.pad ?? []), ...(to?.pad ?? [])], width, enter, leave, straight });
  }

  const found = [...best.values()];
  if (found.length) {
    const ring = (from: number, to: number) => difference(offsetRound(near, to), from ? offsetRound(near, from) : near), slope = ring(0, LENGTH), strip = ring(SETBACK, SETBACK + DEPTH);
    for (const f of found) {
      none.crossings.push(f.over);
      none.add.push(...bufferLine(f.line, f.width / 2), ...f.pads);
      const local = parted(parted(f.line, Math.max(0, f.enter - LENGTH)).rest, f.leave - Math.max(0, f.enter - LENGTH) + LENGTH).first, band = bufferLine(local, f.width / 2);
      none.ramps.push(...intersection(band, slope));
      none.tactile.push(...intersection(band, strip));
    }
    none.add = difference(union(none.add), near);
  }
  // A sidewalk with nowhere to cross to stops at the one it meets.
  const used = new Set(found.flatMap((f) => [f.from, ...(f.to ? [f.to] : [])]).map((x) => `${x.arm}:${x.side}`));
  for (let i = 0; i < n; i++) for (const side of ['left', 'right'] as const) {
    const a = arms[i]!, b = next(i, side), across = arms[b.j]![other(side)];
    if (!a[side] || used.has(`${i}:${side}`) || !across || b.j === i || b.turn < LEAST || b.turn > MOST) continue;
    const mine = walkLine(a, side), theirs = walkLine(arms[b.j]!, other(side));
    const m = crossOf(mine, theirs, reach);
    if (!m) continue;
    none.cut.push(...difference(bufferLine(parted(mine, m.t).first, a[side]!.width / 2 + SETBACK), [...bufferLine(theirs, across.width / 2), ...none.add]));
  }
  return none;
}
