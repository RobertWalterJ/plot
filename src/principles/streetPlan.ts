/**
 * The parts of every street, drawn from its cross-section (SPEC 6.4): pavement with rounded curbs at the corners,
 * sidewalks, cycle tracks, driveway aprons, street trees, lights, hydrants and transformers.
 *
 * Streets that run on into each other are drawn as one. Everything lies inside the right-of-way, and no sidewalk lies on
 * pavement. Positions are for a concept plan: utilities, sight lines and grading decide the final ones. Pure functions.
 */
import { bufferLine, difference, intersection, offset, offsetRound, polygon, polygonArea, pt, signedArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { backFromEnd, circlePolygon } from '../generators/roads/ends.ts';
import { CHECK_RULES, limitRow } from './apartmentFloor.ts';
import { besideLine, streetCorners, type Arm, type ArmWalk } from './streetCorners.ts';
import type { StreetKey, StreetSection, StreetSide } from './streetSection.ts';

export interface PlanStreet { id: string; roadClass: string; centreline: readonly Pt[]; section: StreetSection; /** The person has put the sidewalk on the other side. */ flip?: boolean }
export interface StreetPlanQuery {
  streets: readonly PlanStreet[];
  row: readonly Polygon[];
  bulbs: readonly { roadId: string; end: 'start' | 'end'; centre: Pt; streetLineRadius: number; curbRadius: number; temporary?: boolean }[];
  junctions: readonly { at: Pt; ids: readonly string[] }[];
  /** Curb radius where streets of two classes meet (m). */
  curb: (roadClass: string, other: string) => number;
  /** Curb radius where the pavement widens into a turning circle (m). */
  shoulder: number;
  /** Driveways and drives: each meets the street along an edge on the street line. */
  drives: readonly Polygon[];
  /** Lay-bys: the paving, the level aisle beside it, and the sidewalk round behind. */
  laybys?: readonly { pave: Polygon; aisle: Polygon; walk: readonly Polygon[] }[];
  /** The middle of the front of each lot. */
  homes: readonly Pt[];
  /** Shops, schools and parks: the sidewalk beside them is wider. */
  busy: readonly Polygon[];
  /** Parks, ponds and natural land: of two sides, the one without a sidewalk goes here. */
  quiet: readonly Polygon[];
  value: Record<StreetKey, number>;
  /** Where the green route runs: along the streets whose section has a path, and the ways that leave them. */
  route?: readonly { points: readonly Pt[]; street?: string }[];
}
export type StreetItem = 'tree' | 'light' | 'hydrant' | 'transformer';
export interface StreetPlan {
  pavement: Polygon[];
  walks: Polygon[];
  cycle: Polygon[];
  /** Shared walking and cycling paths beside streets, and where they cross pavement. */
  paths: Polygon[];
  crossings: Polygon[];
  /** Where a sidewalk crosses a street at a corner, and the curb ramps and tactile strips at its ends. */
  crosswalks: Polygon[];
  ramps: Polygon[];
  tactile: Polygon[];
  aprons: Polygon[];
  items: { kind: StreetItem; at: Pt; street: string }[];
  /** The side of each street its sidewalk is on, looking along it as drawn, where only one side has one. */
  side: Map<string, 'left' | 'right'>;
}

/** Ends of two streets this close are one point, a street line edge is found within this of where it should be, and the step a place is searched in (m). */
const SAME = 0.05, ON = 0.25, STEP = 1;
/** How far beside the street line the use of the land is read (m), and how finely. */
const LOOK = 5, EVERY = 8;
/** Cosine of the most a driveway may lean from square to the street and still be carried on straight (45 degrees). */
const SKEW = Math.SQRT1_2;

/** Hydrants, lights and trees keep this far from a lay-by (m). */
const LAYBY_CLEAR = limitRow(CHECK_RULES, 'layby.hydrant').value;

const gone = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

interface Chain { ids: string[]; line: Pt[]; at: number[]; length: number; section: StreetSection; roadClass: string; bulbs: { at: number; radius: number }[]; walkLeft: boolean; /** Where a path runs along it. */ paths: [number, number][]; box: [number, number, number, number] }
const measure = (line: Pt[]) => { const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + gone(line[i - 1]!, line[i]!)); return at; };
/** The nearest place on a chain: how far along, how far off, and which side (left is positive). */
function near(c: Chain, p: Pt): { t: number; d: number; left: boolean; foot: Pt } {
  let best = { t: 0, d: Infinity, left: true, foot: p };
  for (let i = 0; i + 1 < c.line.length; i++) {
    const a = c.line[i]!, b = c.line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1, f = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)), foot = pt(a.x + f * dx, a.y + f * dy), d = gone(p, foot);
    if (d < best.d) best = { t: c.at[i]! + f * Math.sqrt(l2), d, left: dx * (p.y - a.y) - dy * (p.x - a.x) > 0, foot };
  }
  return best;
}
/** The point `t` along a chain and `off` to its left. */
function place(c: Chain, t: number, off: number): Pt {
  let i = 0;
  while (i + 2 < c.line.length && c.at[i + 1]! < t) i++;
  const a = c.line[i]!, b = c.line[i + 1]!, l = c.at[i + 1]! - c.at[i]! || 1, f = (t - c.at[i]!) / l, ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
  return pt(a.x + (b.x - a.x) * f - uy * off, a.y + (b.y - a.y) * f + ux * off);
}

/** Streets of one section that meet end to end, with nothing else there, as one line. */
function chains(q: StreetPlanQuery): Chain[] {
  // A street stops at the middle of its turning circle.
  const trimmed = (s: PlanStreet) => q.bulbs.filter((b) => b.roadId === s.id && !b.temporary).reduce((line, b) => { const cut = backFromEnd(line, b.streetLineRadius, b.end).kept; return cut.length > 1 ? cut : line; }, [...s.centreline]);
  const list = q.streets.filter((s) => s.centreline.length > 1).map((s) => ({ ids: [s.id], line: trimmed(s), section: s.section, roadClass: s.roadClass, flips: s.flip ? 1 : 0 }));
  const ends = list.flatMap((s) => [s.line[0]!, s.line[s.line.length - 1]!]), bulbAt = (p: Pt) => q.bulbs.some((b) => gone(b.centre, p) < b.streetLineRadius);
  // A place where exactly two streets end and no third passes.
  const open = (p: Pt, a: string, b: string) => ends.filter((e) => gone(e, p) < SAME).length === 2 && !bulbAt(p) && !q.junctions.some((j) => gone(j.at, p) < SAME && j.ids.some((i) => i !== a && i !== b));
  for (let again = true; again; ) {
    again = false;
    search: for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!, b = list[j]!;
      if (a.roadClass !== b.roadClass || Math.abs(a.section.row - b.section.row) > 1e-6) continue;
      for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
        const p = x ? a.line[a.line.length - 1]! : a.line[0]!, r = y ? b.line[b.line.length - 1]! : b.line[0]!;
        if (gone(p, r) > SAME || !open(p, a.ids[x ? a.ids.length - 1 : 0]!, b.ids[y ? b.ids.length - 1 : 0]!)) continue;
        const first = x ? a.line : [...a.line].reverse(), then = y ? [...b.line].reverse() : b.line;
        // A corner between the two is a bend: its curbs and sidewalks are rounded there (bendsOf).
        const [e, f, g] = [first[first.length - 2]!, first[first.length - 1]!, then[1]!], turn = Math.abs(Math.atan2((f.x - e.x) * (g.y - f.y) - (f.y - e.y) * (g.x - f.x), (f.x - e.x) * (g.x - f.x) + (f.y - e.y) * (g.y - f.y)));
        if (turn > (TURN.joined * Math.PI) / 180) continue;
        list[i] = { ...a, section: a.section.path ? a.section : b.section, ids: [...(x ? a.ids : [...a.ids].reverse()), ...(y ? [...b.ids].reverse() : b.ids)], line: [...first, ...then.slice(1)], flips: a.flips + b.flips };
        list.splice(j, 1);
        again = true;
        break search;
      }
    }
  }
  return list.map((s) => {
    const at = measure(s.line), xs = s.line.map((p) => p.x), ys = s.line.map((p) => p.y), w = s.section.row;
    const c: Chain = { ids: s.ids, line: s.line, at, length: at[at.length - 1]!, section: s.section, roadClass: s.roadClass, bulbs: [], walkLeft: s.flips % 2 === 1, paths: [], box: [0, 0, 0, 0] };
    c.bulbs = q.bulbs.filter((b) => s.ids.includes(b.roadId)).map((b) => ({ at: near(c, b.centre).t, radius: b.streetLineRadius }));
    if (s.section.path) for (const r of q.route ?? []) {
      if (!r.street || !s.ids.includes(r.street)) continue;
      const t = r.points.map((p) => near(c, p).t), from = Math.min(...t), to = Math.max(...t), over = c.paths.filter(([x, y]) => x < to + STEP && y > from - STEP);
      c.paths = [...c.paths.filter((x) => !over.includes(x)), [Math.min(from, ...over.map((x) => x[0])), Math.max(to, ...over.map((x) => x[1]))]];
    }
    // The whole of its turning circles is within reach of a street, not only the street up to them.
    for (const b of q.bulbs) if (s.ids.includes(b.roadId)) { xs.push(b.centre.x - b.streetLineRadius, b.centre.x + b.streetLineRadius); ys.push(b.centre.y - b.streetLineRadius, b.centre.y + b.streetLineRadius); }
    c.box = [Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w];
    return c;
  });
}
const within = (c: Chain, p: Pt) => p.x >= c.box[0] && p.y >= c.box[1] && p.x <= c.box[2] && p.y <= c.box[3];

/** The part of a chain between two places along it. */
const slice = (c: Chain, from: number, to: number): Pt[] => [place(c, from, 0), ...c.line.filter((_, i) => c.at[i]! > from + 1e-6 && c.at[i]! < to - 1e-6), place(c, to, 0)];

/** The paths beside streets as bands, joined round corners and to the ways that leave the street. The path is on the side the sidewalk is. */
function pathBands(all: readonly Chain[], q: StreetPlanQuery): Polygon[] {
  const on = all.filter((c) => c.paths.length), out: Polygon[] = [], off = (c: Chain) => (c.walkLeft ? 1 : -1) * (c.section.row / 2 - c.section.path!.gap - c.section.path!.width / 2);
  const way = (c: Chain, t: number) => { const a = place(c, Math.max(0, t - STEP), 0), b = place(c, Math.min(c.length, t + STEP), 0), l = gone(a, b) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); };
  const put = (line: Pt[], width: number) => { if (line.length > 1 && gone(line[0]!, line[line.length - 1]!) > 0.05) out.push(...bufferLine(line, width / 2)); };
  for (const c of on) for (const [from, to] of c.paths) {
    /** How far past its end the path goes to meet the path of the street it turns onto; back from it where negative. */
    const reach = (t: number, ahead: 1 | -1): number => {
      const at = place(c, t, 0), d = way(c, t);
      for (const o of on) {
        if (o === c || !within(o, at)) continue;
        const m = near(o, at);
        if (m.d > SAME || !o.paths.some(([x, y]) => m.t > x - STEP && m.t < y + STEP)) continue;
        const u = way(o, m.t), cross = d.x * u.y - d.y * u.x;
        if (Math.abs(cross) < 0.3) { put([place(c, t, off(c)), place(o, m.t, off(o))], c.section.path!.width); continue; }
        // Where the two middle lines of the paths meet, measured along this street.
        const gx = -u.y * off(o) + d.y * off(c), gy = u.x * off(o) - d.x * off(c);
        return ((gx * u.y - gy * u.x) / cross) * ahead + o.section.path!.width / 2;
      }
      return 0;
    };
    const w = c.section.path!.width, before = reach(from, -1), after = reach(to, 1), a = Math.max(0, from - Math.min(0, before)), b = Math.min(c.length, to + Math.min(0, after));
    if (b - a < 0.05) continue;
    const line = besideLine(slice(c, a, b), off(c)), da = way(c, a), db = way(c, b), first = line[0]!, last = line[line.length - 1]!;
    put([...(before > 0 ? [pt(first.x - da.x * before, first.y - da.y * before)] : []), ...line, ...(after > 0 ? [pt(last.x + db.x * after, last.y + db.y * after)] : [])], w);
  }
  // Where the route leaves the street for a park, walkway or trail: across to that side, square to the street.
  for (const r of q.route ?? []) if (!r.street) for (const p of [r.points, [...r.points].reverse()]) for (const c of on) {
    if (!within(c, p[0]!)) continue;
    const m = near(c, p[0]!), next = p.find((x) => gone(x, p[0]!) > STEP);
    if (!next || m.d > SAME || !c.paths.some(([x, y]) => m.t > x - STEP && m.t < y + STEP)) continue;
    const n = near(c, next);
    if (n.d > STEP / 2) put([place(c, m.t, off(c)), place(c, m.t, ((n.left ? 1 : -1) * c.section.row) / 2)], c.section.path!.width);
  }
  return out;
}

const inRing = (p: Pt, o: readonly Pt[]) => { let hit = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const a = o[i]!, b = o[j]!; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit; } return hit; };
const inside = (p: Pt, polys: readonly Polygon[]) => polys.some((q) => inRing(p, q.outer) && !q.holes.some((h) => inRing(p, h)));

/** Two streets of different sections that run on into each other round a bend, nothing else there. A line goes from one to the other on the same side, round an arc. */
interface Bend { ends: readonly [{ c: Chain; last: boolean }, { c: Chain; last: boolean }]; /** Looking out along the first from the bend, the inside is on its left. */ innerLeft: boolean; /** How far the street turns (radians). */ turn: number }
/** A line round a bend: the part added, and how much of each street's own line it takes the place of (m). */
interface Round { line: Pt[]; from: readonly [number, number] }
/** The least and most a street turns here for its curbs to be carried round, and the most two pieces of one street turn and are still drawn as one line (degrees). */
const TURN = { least: 5, most: 135, joined: 20 };
/** Pieces of one band overlap by this much, so no seam is left between them (m). */
const LAP = 0.05;
/** Sides of an arc: one for each of these (radians). */
const FACET = Math.PI / 36;
const outward = (e: { c: Chain; last: boolean }) => (e.last ? [...e.c.line].reverse() : e.c.line);

function bendsOf(all: readonly Chain[], q: StreetPlanQuery): Bend[] {
  const ends = all.flatMap((c) => [false, true].map((last) => ({ c, last, at: last ? c.line[c.line.length - 1]! : c.line[0]! })));
  return ends.flatMap((a, i) => {
    const there = ends.filter((e) => gone(e.at, a.at) < SAME), b = there.find((e) => e !== a);
    if (there.length !== 2 || !b || b.c === a.c || ends.indexOf(b) < i || q.bulbs.some((x) => gone(x.centre, a.at) < x.streetLineRadius)) return [];
    if (q.junctions.some((j) => gone(j.at, a.at) < SAME && j.ids.some((id) => !a.c.ids.includes(id) && !b.c.ids.includes(id)))) return [];
    const [u, v] = [a, b].map((e) => { const l = outward(e), d = gone(l[0]!, l[1]!); return pt((l[1]!.x - l[0]!.x) / d, (l[1]!.y - l[0]!.y) / d); }) as [Pt, Pt], cross = u.x * v.y - u.y * v.x, turn = Math.PI - Math.atan2(Math.abs(cross), u.x * v.x + u.y * v.y);
    return turn < (TURN.least * Math.PI) / 180 || turn > (TURN.most * Math.PI) / 180 ? [] : [{ ends: [a, b] as const, innerLeft: cross > 0, turn }];
  });
}
/** The line so far to the left of each street, looking along its chain, carried round a bend at the given radius. Null where the first straight of either is too short. */
function roundBend(b: Bend, off: readonly [number, number], radius: number): Round | null {
  const lines = b.ends.map((e, i) => besideLine(outward(e), e.last ? -off[i]! : off[i]!)), dir = lines.map((l) => { const d = gone(l[0]!, l[1]!); return pt((l[1]!.x - l[0]!.x) / d, (l[1]!.y - l[0]!.y) / d); });
  const [p, r] = [lines[0]![0]!, lines[1]![0]!], [u, v] = [dir[0]!, dir[1]!], k = u.x * v.y - u.y * v.x, x = ((r.x - p.x) * v.y - (r.y - p.y) * v.x) / k, y = ((r.x - p.x) * u.y - (r.y - p.y) * u.x) / k;
  const room = Math.min(gone(p, lines[0]![1]!) - x, gone(r, lines[1]![1]!) - y) - STEP;
  if (!(room > 0)) return null;
  const back = Math.min(radius * Math.tan(b.turn / 2), room), R = back / Math.tan(b.turn / 2), tip = pt(p.x + u.x * x, p.y + u.y * x), a = pt(tip.x + u.x * back, tip.y + u.y * back), z = pt(tip.x + v.x * back, tip.y + v.y * back);
  // The middle of the arc lies along the line halfway between the two.
  const m = pt(u.x + v.x, u.y + v.y), l = Math.hypot(m.x, m.y) || 1, far = R / Math.cos(b.turn / 2), o = pt(tip.x + (m.x / l) * far, tip.y + (m.y / l) * far), a0 = Math.atan2(a.y - o.y, a.x - o.x);
  let sweep = Math.atan2(z.y - o.y, z.x - o.x) - a0; if (sweep > Math.PI) sweep -= 2 * Math.PI; if (sweep < -Math.PI) sweep += 2 * Math.PI;
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / FACET)), arc = Array.from({ length: n - 1 }, (_, i) => { const t = a0 + (sweep * (i + 1)) / n; return pt(o.x + R * Math.cos(t), o.y + R * Math.sin(t)); });
  return { line: [a, ...arc, z], from: [x + back, y + back] };
}
/** A line without its first `t` metres, or carried back in a straight line where that is less than none. */
function startAt(l: readonly Pt[], t: number): Pt[] {
  let left = t;
  for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i]!, b = l[i + 1]!, d = gone(a, b);
    if (left < d || i + 2 === l.length) return [pt(a.x + ((b.x - a.x) * left) / d, a.y + ((b.y - a.y) * left) / d), ...l.slice(i + 1)];
    left -= d;
  }
  return [...l];
}

export function streetPlan(q: StreetPlanQuery): StreetPlan {
  const all = chains(q), row = [...q.row], side = new Map<string, 'left' | 'right'>();

  // Each driveway meets a street along the run of its outline that lies on the street line, which on a curve or a turning circle has many short pieces.
  interface Mouth { chain: Chain; left: boolean; from: number; to: number; run: Pt[]; toward: Pt }
  const mouths: Mouth[] = [];
  for (const d of q.drives) for (const c of all) {
    if (!d.outer.some((p) => within(c, p))) continue;
    const n = d.outer.length, at = d.outer.map((p) => ({ m: near(c, p), bulb: q.bulbs.find((x) => c.ids.includes(x.roadId) && Math.abs(gone(x.centre, p) - x.streetLineRadius) < ON) }));
    const on = at.map((x) => !!x.bulb || Math.abs(x.m.d - c.section.row / 2) < ON), start = on.findIndex((x, k) => x && !on[(k + n - 1) % n]);
    if (start < 0) continue;
    for (let k = 0; k < n; ) {
      if (!on[(start + k) % n]) { k++; continue; }
      const first = start + k;
      while (k < n && on[(start + k) % n]) k++;
      const ids = Array.from({ length: start + k - first }, (_, j) => (first + j) % n), run = ids.map((j) => d.outer[j]!), a = run[0]!, b = run[run.length - 1]!;
      if (gone(a, b) < 1) continue;
      const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2), f = near(c, mid), bulb = ids.map((j) => at[j]!.bulb).find((x) => x), foot = bulb ? bulb.centre : f.foot, l = gone(mid, foot) || 1, square = pt((foot.x - mid.x) / l, (foot.y - mid.y) / l);
      // It runs on the way the driveway does, unless its sides turn too far from square to the street to be a driveway's.
      const from = d.outer[(ids[0]! + n - 1) % n]!, back = d.outer[(ids[ids.length - 1]! + 1) % n]!, la = gone(a, from) || 1, lb = gone(b, back) || 1, x = (a.x - from.x) / la + (b.x - back.x) / lb, y = (a.y - from.y) / la + (b.y - back.y) / lb, lx = Math.hypot(x, y) || 1;
      const own = pt(x / lx, y / lx), toward = own.x * square.x + own.y * square.y > SKEW ? own : square, ts = bulb ? [f.t] : ids.map((j) => at[j]!.m.t);
      mouths.push({ chain: c, left: f.left, from: Math.min(...ts), to: Math.max(...ts), run, toward });
    }
  }

  const bends = bendsOf(all, q), loose = new Set<Chain>(), lone = (c: Chain) => !c.section.a.walk && !!c.section.b.walk && !c.paths.length;
  // Which side of its own chain the inside of a bend is on.
  const innerOf = (b: Bend, i: 0 | 1) => b.innerLeft === (i === 0) !== b.ends[i].last;
  // Of two sides, the sidewalk goes on the one with fewer driveways, and so does a path along its own length. A sidewalk never goes beside a park, pond or natural land where the other side can take it; a path may, as no driveway crosses it there.
  for (const c of all) {
    const one = !c.section.a.walk && c.section.b.walk;
    const cost = (left: boolean) => {
      let quiet = 0, n = 0;
      if (c.paths.length) {
        const bay = (q.laybys ?? []).some((l) => { const m = near(c, l.aisle.outer[0]!); return m.d < c.section.row / 2 + 6 && m.left === left; });
        return mouths.filter((m) => m.chain === c && m.left === left && c.paths.some(([x, y]) => m.to > x && m.from < y)).length + (bay ? 1000 : 0);
      }
      if (one && q.quiet.length) for (let t = EVERY / 2; t < c.length; t += EVERY) { n++; if (inside(place(c, t, (left ? 1 : -1) * (c.section.row / 2 + LOOK)), q.quiet)) quiet++; }
      return mouths.filter((m) => m.chain === c && m.left === left).length + (n ? (quiet / n) * 1000 : 0);
    };
    // Turned by hand, or with a better side, it stays there; otherwise it may follow the next street round a bend.
    if (!c.walkLeft && cost(true) === cost(false)) loose.add(c);
    c.walkLeft = cost(true) < cost(false) !== c.walkLeft;
  }
  for (const [n, b] of [...bends, ...[...bends].reverse()].entries()) for (const i of (n < bends.length ? [1, 0] : [0, 1]) as (0 | 1)[]) {
    const c = b.ends[i].c, j = (1 - i) as 0 | 1, o = b.ends[j].c;
    if (!loose.has(c) || !lone(c) || !lone(o)) continue;
    c.walkLeft = (o.walkLeft === innerOf(b, j)) === innerOf(b, i);
    loose.delete(c);
  }
  for (const c of all) {
    if ((!c.section.a.walk && c.section.b.walk) || c.paths.length) for (const id of c.ids) {
      // A street drawn against the way the chain runs has its left on the chain's right.
      const s = q.streets.find((x) => x.id === id)!, ahead = near(c, s.centreline[0]!).t <= near(c, s.centreline[s.centreline.length - 1]!).t;
      side.set(id, c.walkLeft === ahead ? 'left' : 'right');
    }
  }
  const sideOf = (c: Chain, left: boolean): StreetSide => (left === c.walkLeft ? c.section.b : c.section.a);

  // Pavement, its middle off the middle of the street where the boulevards differ, and the curbs rounded at each corner.
  const shift = (c: Chain) => (sideOf(c, false).boulevard - sideOf(c, true).boulevard) / 2;
  // The inside curb keeps the boulevard, or at least its sidewalk, between it and the corner of the street line.
  const curbAt = (b: Bend) => Math.min(q.curb(b.ends[0].c.roadClass, b.ends[1].c.roadClass), ...([0, 1] as const).map((i) => { const c = b.ends[i].c, s = sideOf(c, innerOf(b, i)); return (s.boulevard - Math.max(s.boulevard / 2, s.walk ? s.gap + s.walk : 0)) / (1 - Math.cos(b.turn / 2)); }));
  // The radius a line runs round a bend at: all about one centre, as near as two widths allow.
  const broad = (b: Bend) => (b.ends[0].c.section.pavement + b.ends[1].c.section.pavement) / 2;
  const radiusAt = (b: Bend, off: readonly [number, number]) => Math.max(STEP, curbAt(b) + ([0, 1] as const).reduce<number>((sum, i) => { const c = b.ends[i].c, out = innerOf(b, i) ? -1 : 1; return sum + out * (off[i] - shift(c)) + c.section.pavement / 2; }, 0) / 2);
  const paved = bends.flatMap((b) => {
    const at = (inner: boolean) => ([0, 1] as const).map((i) => shift(b.ends[i].c) + ((innerOf(b, i) === inner ? 1 : -1) * b.ends[i].c.section.pavement) / 2) as [number, number];
    const within_ = roundBend(b, at(true), Math.max(STEP, curbAt(b))), out = roundBend(b, at(false), curbAt(b) + broad(b));
    if (!within_ || !out) return [];
    // Both curbs start from the same place along each street, square to it.
    const from = ([0, 1] as const).map((i) => Math.max(within_.from[i], out.from[i], 0)) as [number, number];
    const side = (r: Round, off: [number, number]) => { const [a, z] = ([0, 1] as const).map((i) => { const e = b.ends[i]; return startAt(besideLine(outward(e), e.last ? -off[i] : off[i]), from[i])[0]!; }) as [Pt, Pt]; return [a, ...r.line, z]; };
    const ring = [...side(out, at(false)), ...side(within_, at(true)).reverse()];
    return [{ b, from, land: polygon(signedArea(ring) < 0 ? ring.reverse() : ring) }];
  });
  /** A line beside a chain, its ends started again where a bend takes over. */
  const trim = (c: Chain, line: Pt[], by: (b: Bend, i: 0 | 1) => number | null): Pt[] => {
    let l = line;
    for (const b of bends) for (const i of [0, 1] as const) if (b.ends[i].c === c) { const t = by(b, i); if (t !== null) l = b.ends[i].last ? startAt([...l].reverse(), t).reverse() : startAt(l, t); }
    return l;
  };
  const lanes = union(all.flatMap((c) => bufferLine(trim(c, Math.abs(shift(c)) > 1e-6 ? besideLine(c.line, shift(c)) : c.line, (b, i) => { const x = paved.find((y) => y.b === b); return x ? x.from[i] - LAP : null; }), c.section.pavement / 2)), [...paved.map((x) => x.land), ...q.bulbs.map((b) => circlePolygon(b.centre, b.curbRadius))]);
  // The end of a pavement moved off the middle has to reach the street it meets.
  const chainOf = new Map(all.flatMap((c) => c.ids.map((id) => [id, c] as const)));
  const groups = new Map<number, { at: Pt; reach: number }[]>(), put = (r: number, at: Pt, reach: number) => { if (r > 0) groups.set(r, [...(groups.get(r) ?? []), { at, reach }]); };
  for (const j of q.junctions) {
    const [x, y] = [chainOf.get(j.ids[0]!), chainOf.get(j.ids[1] ?? j.ids[0]!)];
    if (x && y && x !== y) { const r = q.curb(x.roadClass, y.roadClass); put(r, j.at, Math.max(x.section.row, y.section.row) + r); }
  }
  for (const b of q.bulbs) put(q.shoulder, b.centre, b.curbRadius + q.shoulder);
  // Closing gaps also moves the curb a hair along every curve, so it is kept only near a corner.
  const returns = [...groups].flatMap(([r, at]) => intersection(offsetRound(offsetRound(lanes, r), -r), union(at.map((j) => circlePolygon(j.at, j.reach, 0.5)))));
  const laybys = q.laybys ?? [], pavement = intersection(union(union(lanes, returns), laybys.map((l) => l.pave)), row).filter((p) => polygonArea(p) > 0.01);

  // Sidewalks and cycle tracks as bands along the street, broken by pavement; wider beside shops, schools and parks.
  const circles = q.bulbs.map((b) => circlePolygon(b.centre, b.streetLineRadius)), wideAt = q.value['walk.wide'];
  // Round a bend a band runs on into the same band of the next street, where that has one on the same side.
  type Strip = { from: number; width: number } | null;
  const offOf = (c: Chain, left: boolean, x: NonNullable<Strip>) => (left ? 1 : -1) * (c.section.row / 2 - x.from - x.width / 2);
  const band = (c: Chain, left: boolean, of: (c: Chain, left: boolean) => Strip): Polygon[] => {
    const own = of(c, left)!, off = offOf(c, left, own), extra: Polygon[] = [];
    const line = trim(c, besideLine(c.line, off), (b, i) => {
      const j = (1 - i) as 0 | 1, o = b.ends[j].c, side = innerOf(b, i) === left ? innerOf(b, j) : !innerOf(b, j), next = paved.some((x) => x.b === b) ? of(o, side) : null;
      if (!next) return null;
      const both = (i ? [offOf(o, side, next), off] : [off, offOf(o, side, next)]) as [number, number], r = roundBend(b, both, radiusAt(b, both));
      if (!r) return null;
      if (!i) extra.push(...bufferLine(r.line, Math.min(own.width, next.width) / 2));
      return r.from[i] - LAP;
    });
    return [...bufferLine(line, own.width / 2), ...extra];
  };
  const pathOn = (c: Chain, left: boolean) => c.paths.length > 0 && left === c.walkLeft;
  const walkOf = (c: Chain, left: boolean): Strip => { const s = sideOf(c, left); return s.walk && !pathOn(c, left) ? { from: s.gap, width: s.walk } : null; };
  const cycleOf = (c: Chain, left: boolean): Strip => { const s = sideOf(c, left); return s.cycle ? { from: s.cycle.at - s.cycle.width / 2, width: s.cycle.width } : null; };
  const wideOf = (c: Chain, left: boolean): Strip => { const s = sideOf(c, left); return s.walk && !pathOn(c, left) && q.busy.length && s.walk < wideAt && s.gap + wideAt <= (s.cycle ? s.cycle.at - s.cycle.width / 2 : s.boulevard) ? { from: s.gap, width: wideAt } : null; };
  const plain: Polygon[] = [], wide: Polygon[] = [], tracks: Polygon[] = [];
  let reach = 0;
  for (const c of all) for (const left of [true, false]) {
    const s = sideOf(c, left);
    if (s.cycle) tracks.push(...band(c, left, cycleOf));
    if (!s.walk) continue;
    // A path takes the place of the sidewalk along its length.
    if (pathOn(c, left)) {
      const ends = c.paths.flat().sort((x, y) => x - y), stops = [0, ...ends, c.length];
      for (let i = 0; i < stops.length; i += 2) if (stops[i + 1]! - stops[i]! > STEP) plain.push(...bufferLine(besideLine(slice(c, stops[i]!, stops[i + 1]!), (left ? 1 : -1) * (c.section.row / 2 - s.gap - s.walk / 2)), s.walk / 2));
      continue;
    }
    plain.push(...band(c, left, walkOf));
    // Not where a cycle track or the curb leaves no room.
    if (wideOf(c, left)) { wide.push(...band(c, left, wideOf)); reach = Math.max(reach, s.gap + wideAt); }
  }
  // At each corner a sidewalk crosses to the one opposite, or stops at the one it meets.
  const corners = q.junctions.filter((j, i) => !q.junctions.slice(0, i).some((k) => gone(k.at, j.at) < SAME)).map((j) => {
    const here = all.filter((c) => within(c, j.at) && near(c, j.at).d < SAME && !c.bulbs.some((b) => gone(place(c, b.at, 0), j.at) < b.radius));
    const curb = Math.max(0, ...here.flatMap((c, i) => here.slice(i + 1).map((o) => q.curb(c.roadClass, o.roadClass)))), far = 2 * (Math.max(0, ...here.map((c) => c.section.row)) + curb);
    const arms = here.flatMap((c): Arm[] => {
      const t = near(c, j.at).t, walk = (left: boolean): ArmWalk | null => { const s = sideOf(c, left); return s.walk && !(left === c.walkLeft && c.paths.some(([x, y]) => t > x - far && t < y + far)) ? { off: c.section.row / 2 - s.gap - s.walk / 2, width: s.walk } : null; };
      const [l, r] = [walk(true), walk(false)], base = { street: c.ids[0]!, pavement: c.section.pavement };
      return [...(t < c.length - STEP ? [{ ...base, out: slice(c, t, Math.min(c.length, t + far)), left: l, right: r }] : []), ...(t > STEP ? [{ ...base, out: slice(c, Math.max(0, t - far), t).reverse(), left: r, right: l }] : [])];
    });
    return streetCorners({ at: j.at, arms, pavement, curb });
  }), cutAway = corners.flatMap((c) => c.cut);
  const beside = wide.length ? offset(q.busy, reach + ON) : [];
  const walked = union(cutAway.length ? difference(union(plain), cutAway) : plain, [...(beside.length ? intersection(union(wide), beside) : []), ...corners.flatMap((c) => c.add)]);
  const clean = (ps: Polygon[]) => ps.filter((p) => polygonArea(p) > 0.05), walks = clean(intersection(difference(laybys.length ? union(walked, laybys.flatMap((l) => l.walk)) : walked, [...pavement, ...circles, ...laybys.map((l) => l.aisle)]), row)), cycle = tracks.length ? clean(intersection(difference(union(tracks), [...pavement, ...circles, ...walks, ...laybys.map((l) => l.aisle)]), row)) : [];

  const bands = union(pathBands(all, q)), paths = bands.length ? clean(intersection(difference(bands, [...pavement, ...circles, ...laybys.map((l) => l.aisle)]), row)) : [];
  const crossings = bands.length ? clean(intersection(bands, pavement)).filter((p) => polygonArea(p) > 1) : [], besidePaths = paths.length ? clean(difference(walks, paths)) : walks;

  const aprons = mouths.length ? clean(difference(intersection(union(mouths.map((m) => {
    const far = (sideOf(m.chain, m.left).boulevard + m.chain.section.pavement / 4) / SKEW, on = (p: Pt) => pt(p.x + m.toward.x * far, p.y + m.toward.y * far), ring = [...m.run, on(m.run[m.run.length - 1]!), on(m.run[0]!)];
    return polygon(signedArea(ring) < 0 ? ring.reverse() : ring);
  })), row), pavement)) : [];

  // Hydrants first, then transformers, lights and trees, each clear of driveways, corners and what is already there.
  const items: StreetPlan['items'] = [], v = q.value;
  for (const c of all) for (const left of [true, false]) {
    const s = sideOf(c, left), own: { kind: StreetItem; t: number; off: number }[] = [], half = c.section.row / 2;
    const drives = mouths.filter((m) => m.chain === c && m.left === left).map((m) => [m.from, m.to] as const), corners: [number, number][] = c.bulbs.map((b) => [b.at - b.radius, b.at + b.radius]);
    for (const o of all) if (o !== c) for (const j of q.junctions) {
      const x = near(c, j.at), y = near(o, j.at);
      if (x.d > SAME || y.d > SAME) continue;
      // Only where the other street leaves on this side, or the chain ends there.
      const leaves = [y.t - 10, y.t + 10].some((t) => { if (t < 0 || t > o.length) return false; const p = near(c, place(o, t, 0)); return p.d > 1 && p.left === left; }), end = x.t < SAME || x.t > c.length - SAME;
      if (!leaves && !end) continue;
      const w = (end ? o.section.row : o.section.pavement) / 2 + q.curb(c.roadClass, o.roadClass);
      corners.push([x.t - w, x.t + w]);
    }
    for (const b of bends) for (const i of [0, 1] as const) if (b.ends[i].c === c) { const o = b.ends[1 - i]!.c, w = o.section.row / 2 + curbAt(b), at = b.ends[i].last ? c.length : 0; corners.push([at - w, at + w]); }
    // Everything beside a lay-by keeps clear of it, a hydrant a little farther.
    for (const l of laybys) { const at = l.pave.outer.map((p) => near(c, p)), side = near(c, l.aisle.outer[0]!); if (side.d < half + 6 && side.left === left && at.some((x) => x.d < half)) { const ts = at.map((x) => x.t); corners.push([Math.min(...ts) - LAYBY_CLEAR, Math.max(...ts) + LAYBY_CLEAR]); } }
    const free = (t: number, clear: number) => t > 1 && t < c.length - 1 && corners.every(([a, b]) => t < a || t > b) && drives.every(([a, b]) => t < a - clear || t > b + clear);
    const gap: Record<StreetItem, (o: StreetItem) => number> = {
      tree: (o) => (o === 'light' ? v['tree.light'] : o === 'tree' ? 0 : v['tree.hydrant']), light: (o) => (o === 'tree' ? v['tree.light'] : v['item.driveway'] * 2), hydrant: (o) => (o === 'tree' ? v['tree.hydrant'] : v['item.driveway'] * 2), transformer: (o) => (o === 'tree' ? v['tree.hydrant'] : v['item.driveway'] * 2),
    };
    const add = (kind: StreetItem, target: number, slack: number, at: number, clear: number) => {
      for (let k = 0; k <= slack; k += STEP) for (const t of k ? [target + k, target - k] : [target]) {
        const off = (left ? 1 : -1) * (half - at);
        if (!free(t, clear) || own.some((o) => Math.hypot(o.t - t, o.off - off) < gap[kind](o.kind))) continue;
        own.push({ kind, t, off });
        return;
      }
    };
    // Where the sidewalk is wider, what stands beside it moves toward the curb.
    const clearOfWalk = (at: number | null) => (at !== null && s.walk && s.walk < wideAt && beside.length && at > s.gap + s.walk && at < s.gap + wideAt + 0.5 ? Math.min(s.boulevard - 0.8, s.gap + wideAt + 0.5) : at);
    const run = (kind: StreetItem, spacing: number, position: number | null, start = 0.5) => {
      const at = clearOfWalk(position);
      if (at === null || !(spacing > 0)) return;
      const n = Math.max(1, Math.round(c.length / spacing)), step = c.length / n;
      if (c.length > spacing / 2) for (let i = 0; i < n; i++) add(kind, (i + start) * step, step / 2 - STEP, at, v['item.driveway']);
    };
    run('hydrant', v['hydrant.spacing'], s.hydrant);
    const homes = s.transformer === null ? 0 : q.homes.filter((p) => within(c, p) && near(c, p).d < half + 1).length;
    if (homes) run('transformer', c.length / Math.ceil(homes / v['transformer.homes']), s.transformer);
    // Lights stand along the sidewalk; both sides only where the street has two and is wide.
    const lit = left === c.walkLeft || c.section.pavement > 9;
    if (lit) run('light', v['light.spacing'], s.light, left === c.walkLeft ? 0.25 : 0.75);
    for (const position of [s.tree, s.tree2]) {
      const at = clearOfWalk(position);
      if (at !== null) for (let t = v['tree.spacing'] / 2, last = -Infinity; t < c.length; t += STEP) {
        const off = (left ? 1 : -1) * (half - at);
        if (t - last < v['tree.spacing'] || !free(t, v['tree.driveway']) || own.some((o) => Math.hypot(o.t - t, o.off - off) < (o.kind === 'tree' ? v['tree.spacing'] / 2 : gap.tree(o.kind)))) continue;
        own.push({ kind: 'tree', t, off });
        last = t;
      }
    }
    for (const o of own) { const at = place(c, o.t, o.off), street = c.ids.length === 1 ? c.ids[0]! : c.ids.reduce((b, id) => { const l = q.streets.find((x) => x.id === id)!.centreline, d = Math.min(...l.map((p) => gone(p, at))); return d < b.d ? { id, d } : b; }, { id: c.ids[0]!, d: Infinity }).id; items.push({ kind: o.kind, at, street }); }
  }
  // Trees round a turning circle, in the middle of its boulevard, clear of driveways and of what stands along the street.
  const keepOff = aprons.length ? offset(aprons, v['tree.driveway']) : [];
  for (const b of q.bulbs) {
    const c = chainOf.get(b.roadId), r = (b.streetLineRadius + b.curbRadius) / 2;
    if (!c || (c.section.a.tree === null && c.section.b.tree === null)) continue;
    const turn = STEP / r / 2, placed: Pt[] = [];
    for (let k = 0; k * turn < 2 * Math.PI; k++) {
      const p = pt(b.centre.x + r * Math.cos(k * turn), b.centre.y + r * Math.sin(k * turn));
      if (placed.some((o) => gone(o, p) < v['tree.spacing']) || inside(p, keepOff) || inside(p, pavement) || inside(p, walks) || items.some((o) => gone(o.at, p) < (o.kind === 'tree' ? v['tree.spacing'] / 2 : o.kind === 'light' ? v['tree.light'] : v['tree.hydrant']))) continue;
      placed.push(p);
      items.push({ kind: 'tree', at: p, street: b.roadId });
    }
  }
  // Rounding at a bend can put a place outside the street or on a sidewalk of another.
  return { pavement, walks: besidePaths, cycle, paths, crossings, crosswalks: clean(corners.flatMap((c) => c.crossings)), ramps: clean(corners.flatMap((c) => c.ramps)), tactile: clean(corners.flatMap((c) => c.tactile)), aprons, items: items.filter((i) => inside(i.at, row) && !inside(i.at, pavement) && !inside(i.at, walks) && !inside(i.at, paths)), side };
}
