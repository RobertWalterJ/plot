/**
 * The inside of an apartment floor (SPEC Phase 17): its corridor, exit stairs and homes, and whether the floor makes
 * sense. A long floor has a corridor down the middle with a stair near each end; a tower floor has homes round a core.
 *
 * Every limit is in rulesets/plot-design-defaults/apartment-checks.json with its source: Building Code rows can stop a
 * floor, city guides and Plot's own suggestions are named as such. Lifts, stairs and the rooms round them are laid out by
 * buildingCore.ts; the person can enter a tower's core instead. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/apartment-checks.json' with { type: 'json' };
import { pt, type Pt } from '../geometry/index.ts';
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { boxArea, type Box, type Tier } from './apartmentForm.ts';
import { bankOf, coreRow, liftSize, liftsFor, towerCore, type CoreRoom, type StairEnd, type StairKind } from './buildingCore.ts';
import { planCheck, ruleRow, type Level, type LimitRow, type PlanCheck } from './limits.ts';

export { planCheck, type Level, type LimitRow, type PlanCheck } from './limits.ts';

export const CHECK_RULES: LoadedRuleset = loadRuleset(data);

/** The core of a tower as the person enters it: lifts and stairs, without the corridor round them (m). */
export interface CoreSize { length: number; width: number }
/** A limit with whose it is and where it was read. */
export const limitRow = (rules: LoadedRuleset, key: string): LimitRow => ruleRow(rules, `design.check.${key}`);

/** Some storeys of one building laid out the same way. */
export interface FloorPlan {
  building: number; from: number; to: number;
  /** The parts of the floor: a bar with homes on both sides or one side of its corridor, or homes round a core. */
  parts: { box: Box; kind: 'both' | 'one' | 'core' }[];
  corridors: Box[]; stairs: StairBox[]; homes: HomeBox[]; cores: Box[];
  /** Lifts, the garbage room, the electrical room and the pipe space, and the stairs of a tower. */
  rooms: CoreRoom[];
  /** Floor round a tower's core with no window, for lockers and amenity rooms. */
  middle: Box[];
  /** The middle of each lift core. */
  lifts: Pt[];
  /** A shared amenity room beside a roof terrace, in place of the homes there. */
  amenity?: Box[];
}
/** A stair, and the end its door from the corridor is on. */
export interface StairBox extends Box { door: StairEnd }
/** A home, and the parts of it behind the stair or lifts beside it, or past the end of the corridor. */
export interface HomeBox extends Box { more?: Box[] }
/** The lifts and exit stairs of one building. */
export interface CoreFacts { building: number; lifts: number; homes: number; stairs: StairKind; tower: boolean; /** The core of a tower (m). */ size?: CoreSize }
export interface FloorInput {
  /** The floors of each building, lowest first, in the frame of the front street. */
  stacks: readonly (readonly Tier[])[];
  /** The average home (m2). */
  home: number;
  /** Share of a floor that is homes, for a floor that is not divided into homes here. */
  efficiency: number;
  core?: CoreSize;
  /** What the person sets: the stairs of a tower, and lifts in each building. */
  stairKind?: StairKind; liftCount?: number;
  /** The end of each building nearest its shops, where the chute goes. */
  chuteEnd?: readonly ('x0' | 'x1')[];
  /** Top of a storey over the ground (m). */
  heightOf?: (storeys: number) => number;
  rules?: LoadedRuleset;
}

const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
/** How much wider than the rest the home at an end may be, to do without another stair. */
const WIDE_END = 1.6;
const RANK: Record<Level, number> = { fine: 0, ask: 1, warn: 2, stop: 3 };
const floorsText = (p: { from: number; to: number }) => (p.from === p.to ? `floor ${p.from}` : `floors ${p.from} to ${p.to}`);
/** A one-bedroom home measured on real Ontario floors is about this wide or more (m). */
export const GOOD_WIDTH = 5.6;
/** Side by side pieces of a stretch, none much narrower than a home of this width. */
const LEAST_WIDTH = 3.5;
/** Homes along a stretch, about this size each. The one at an end has the land behind the stair or lifts beside it as well. */
function share(x0: number, x1: number, depth: number, home: number, before: number, after: number): [number, number][] {
  for (let n = Math.max(1, Math.round(((x1 - x0) * depth + before + after) / home)); n > 1; n--) {
    const each = ((x1 - x0) * depth + before + after) / n, first = (each - before) / depth, last = (each - after) / depth;
    if (first < LEAST_WIDTH || last < LEAST_WIDTH) continue;
    const cuts = [x0, ...Array.from({ length: n - 1 }, (_, i) => x0 + first + (i * each) / depth), x1];
    return cuts.slice(1).map((x, i) => [cuts[i]!, x]);
  }
  return [[x0, x1]];
}
const divide = (a: number, b: number, width: number): [number, number][] => { const n = Math.max(1, Math.round((b - a) / width)); return Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]); };

export function planFloors(q: FloorInput): { floors: FloorPlan[]; checks: PlanCheck[]; cores: CoreFacts[] } {
  const rules = q.rules ?? CHECK_RULES, L = (k: string) => limitRow(rules, k), v = (k: string) => L(k).value;
  const cw = v('corridor.width'), long = v('stair.length'), wide = v('stair.width'), dead = v('corridor.deadEnd'), floors: FloorPlan[] = [], coreFacts: CoreFacts[] = [];
  /** A corridor reaches this far past the edge of a home, for its door. */
  const doorAt = coreRow('door').value + coreRow('wall').value;
  const worst = new Map<string, { check: PlanCheck; size: number }>();
  const say = (size: number, c: PlanCheck) => { const had = worst.get(c.item); if (!had || RANK[c.level] > RANK[had.check.level] || (RANK[c.level] === RANK[had.check.level] && size > had.size)) worst.set(c.item, { check: c, size }); };

/** Walls this close on two floors stand over one another (m). */
const STACK = 0.3;
/** The homes of the floor above carried down to a floor that is longer or deeper, where they still come out about the right size. */
function overAbove(above: readonly number[] | null, b: Box, each: number): [number, number][] | null {
  const inside = above?.filter((x) => x > b.x0 + 1 && x < b.x1 - 1) ?? [];
  if (!inside.length) return null;
  const ends = (a: number, z: number) => (z - a > 1.5 * each ? divide(a, z, each).slice(1).map(([x]) => x) : []);
  const cuts = [b.x0, ...ends(b.x0, inside[0]!), ...inside, ...ends(inside.at(-1)!, b.x1), b.x1], out = cuts.slice(1).map((x, i): [number, number] => [cuts[i]!, x]);
  return out.every(([x0, x1]) => x1 - x0 > 0.65 * each && x1 - x0 < 1.6 * each) ? out : null;
}

/**
 * Homes round the corridor of a tower: along the street side and the back, then between them at each end. A corner home
 * is wide enough to reach the corridor. An end that meets a wing has no windows, so it holds storage beside the
 * corridor that runs through to the wing (`band`).
 */
function homesAround(b: Box, ring: Box, home: number, doorAt: number, wings: { x0: boolean; x1: boolean }, band: { y0: number; y1: number }): { homes: HomeBox[]; halls: Box[]; middle: Box[] } {
  const homes: HomeBox[] = [], halls: Box[] = [], middle: Box[] = [], west = ring.x0 - b.x0, east = b.x1 - ring.x1;
  const count = (wide: number, deep: number) => Math.max(1, Math.min(Math.round((wide * deep) / home), Math.floor(wide / GOOD_WIDTH + 1e-6)));
  for (const [y0, y1] of [[b.y0, ring.y0], [ring.y1, b.y1]] as const) {
    if (y1 - y0 < 1) { if (y1 - y0 > 1e-6) middle.push({ x0: b.x0, x1: b.x1, y0, y1 }); continue; }
    const wide = b.x1 - b.x0, deep = y1 - y0, n = count(wide, deep), each = wide / n, a = n > 1 ? Math.max(each, west + doorAt) : wide, z = n > 1 ? Math.max(each, east + doorAt) : 0, rest = wide - a - z;
    const inside = n > 2 && rest > LEAST_WIDTH ? count(rest, deep) : 0, cuts = n === 1 || a + z > wide ? [b.x0, b.x1] : inside ? [b.x0, ...Array.from({ length: inside + 1 }, (_, i) => b.x0 + a + (rest * i) / inside), b.x1] : [b.x0, b.x0 + a + rest / 2, b.x1];
    for (let i = 1; i < cuts.length; i++) homes.push({ x0: cuts[i - 1]!, x1: cuts[i]!, y0, y1 });
  }
  for (const [x0, x1, wing] of [[b.x0, ring.x0, wings.x0], [ring.x1, b.x1, wings.x1]] as const) {
    if (x1 - x0 < 1e-6) continue;
    if (wing) {
      halls.push({ x0, x1, ...band });
      for (const [y0, y1] of [[ring.y0, band.y0], [band.y1, ring.y1]] as const) if (y1 - y0 > 1e-6) middle.push({ x0, x1, y0, y1 });
      continue;
    }
    const long = ring.y1 - ring.y0, wide = x1 - x0, box: Box = { x0, x1, y0: ring.y0, y1: ring.y1 };
    // Too small for a home of its own: the corner home beside it takes it.
    if (long * wide < 0.55 * home || long < LEAST_WIDTH || wide < LEAST_WIDTH) { const beside = homes.find((h) => (x0 === b.x0 ? h.x0 === b.x0 : h.x1 === b.x1)); if (beside) (beside.more ??= []).push(box); else middle.push(box); continue; }
    const n = count(long, wide);
    for (let i = 0; i < n; i++) homes.push({ x0, x1, y0: ring.y0 + (long * i) / n, y1: ring.y0 + (long * (i + 1)) / n });
  }
  return { homes, halls, middle };
}

/** A room between the core and the corridor is at least this deep, or it is corridor (m). */
const STORE_LEAST = 1.5;
/**
 * The space between a core and a corridor that stands clear of it: halls against every side of the core, run through to
 * the corridor so each stair and lift opens on a way out, and the rooms left between them.
 */
function aroundCore(inner: Box, core: Box, hall: number): { halls: Box[]; stores: Box[] } {
  const cuts = (lo: number, a: number, b: number, hi: number) => { const p = Math.max(lo, a - hall), q = Math.min(hi, b + hall); return [lo, p - lo < STORE_LEAST ? lo : p, a, b, hi - q < STORE_LEAST ? hi : q, hi]; };
  const xs = cuts(inner.x0, core.x0, core.x1, inner.x1), ys = cuts(inner.y0, core.y0, core.y1, inner.y1), box = (i: number, k: number, a: number, b: number): Box => ({ x0: xs[i]!, x1: xs[k]!, y0: ys[a]!, y1: ys[b]! }), real = (b: Box) => b.x1 - b.x0 > 1e-6 && b.y1 - b.y0 > 1e-6;
  return { halls: [box(1, 2, 0, 5), box(3, 4, 0, 5), box(2, 3, 1, 2), box(2, 3, 3, 4)].filter(real), stores: [box(0, 1, 0, 5), box(4, 5, 0, 5), box(2, 3, 0, 1), box(2, 3, 4, 5)].filter(real) };
}

  q.stacks.forEach((stack, building) => {
    // The ground floor holds the lobby, shops and service rooms, so only a one-storey building is tested there.
    const top = Math.max(0, ...stack.map((t) => t.to)), first = top > 1 ? 2 : 1, cuts = [...new Set(stack.flatMap((t) => [t.from, t.to + 1]).concat(first))].filter((k) => k >= first && k <= top).sort((a, b) => a - b);
    const levels = cuts.map((from, i) => ({ from, to: (cuts[i + 1] ?? top + 1) - 1, on: stack.filter((t) => t.from <= from && t.to >= from) })).filter((l) => l.on.length);
    if (!levels.length) return;
    const bars = levels.flatMap((l) => l.on.filter((t) => !t.core).map((t) => ({ ...t.box, from: l.from, to: l.to }))), deepest = Math.max(0, ...bars.map((b) => b.y1 - b.y0)), one = deepest > 0 && deepest <= v('depth.one.stop');
    // Stairs stand over one another, so the corridor keeps to the middle of the land every floor of the bar has.
    const y0 = Math.max(...bars.map((b) => b.y0)), y1 = Math.min(...bars.map((b) => b.y1)), mid = one ? y1 - cw / 2 : (y0 + y1) / 2, c0 = mid - cw / 2, c1 = mid + cw / 2;
    const behind = one ? c0 - y0 : y1 - c1, across = behind >= long, sx = across ? wide : long, sy = across ? long : wide;
    /** A stair on the side away from the street. It stands at the outside wall, so it lets out there at the ground, with a short passage from the corridor. */
    const stairAt = (x: number, door: StairEnd): StairBox => (one ? { x0: x, x1: x + sx, y0: c0 - sy, y1: c0, door: across ? 'y1' : door } : across ? { x0: x, x1: x + sx, y0: y1 - sy, y1, door: 'y0' } : { x0: x, x1: x + sx, y0: c1, y1: c1 + sy, door });
    const stairs: (StairBox & { to: number })[] = [];
    const tower = levels.some((l) => l.on.some((t) => t.core)), travel = q.heightOf ? q.heightOf(top) - q.heightOf(1) : 0;
    const count = q.liftCount ?? liftsFor(top, levels.reduce((n, l) => n + ((l.to - l.from + 1) * l.on.reduce((a, t) => a + boxArea(t.box), 0) * q.efficiency) / q.home, 0)), bank = bankOf(count, top, travel, q.chuteEnd?.[building]), facts: CoreFacts = { building, lifts: count, homes: 0, stairs: 'separate', tower };
    /** Lifts and rooms stand over one another, so the top floor places them. */
    let bankAt: number | null = null, noBank = 0;
    /** Walls between homes on the floor above, kept on the floor below so pipes run straight. */
    let above: number[] | null = null, wallsAbove: number[] = [], shared = 0, stacked = 0;
    /** Width of a home at one side of the corridor. */
    const width = (b: Box) => q.home / Math.max(4, one ? c0 - b.y0 : b.y1 - c1);
    const free = levels.every((l) => !l.on.some((t) => t.core));
    /** The core drawn at each place: the same stairs, the same way round, on every floor. */
    const chosen = new Map<string, { turned: boolean; drawn: { kind: 'scissor' | 'separate' } & ReturnType<typeof towerCore> }>();
    for (const l of [...levels].reverse()) {
      const own = l.on.filter((t) => !t.core).map((t) => t.box), cores = l.on.filter((t) => t.core), plan: FloorPlan = { building, from: l.from, to: l.to, parts: l.on.map((t) => ({ box: t.box, kind: t.core ? 'core' : one ? 'one' : 'both' })), corridors: [], stairs: [], homes: [], cores: [], rooms: [], middle: [], lifts: [] };
      let homes = 0, taken = 0, walk = 0, end = 0, unlit = 0, apart = Infinity;
      for (const t of cores) {
        const b = t.box, w = b.x1 - b.x0, d = b.y1 - b.y0, at = t.core!, m = pt((at.x0 + at.x1) / 2, (at.y0 + at.y1) / 2);
        plan.lifts.push(m);
        const stop = v('depth.window.stop'), f = L('depth.window.fine');
        const place = `${m.x.toFixed(2)} ${m.y.toFixed(2)}`, turned = chosen.get(place)?.turned ?? d > w, lay = (length: number, width: number, b = t.box) => { const cx = (turned ? width : length) / 2, cy = (turned ? length : width) / 2, core = { x0: m.x - cx, x1: m.x + cx, y0: m.y - cy, y1: m.y + cy }, ring = { x0: core.x0 - cw, x1: core.x1 + cw, y0: core.y0 - cw, y1: core.y1 + cw }; return { core, ring, deep: Math.max(ring.x0 - b.x0, b.x1 - ring.x1, ring.y0 - b.y0, b.y1 - ring.y1), least: Math.min(ring.x0 - b.x0, b.x1 - ring.x1, ring.y0 - b.y0, b.y1 - ring.y1) }; };
        // Two separate stairs are the usual choice. A scissor stair takes less floor, so it is for a small floor plate where the longer core leaves homes too shallow, too deep or no room.
        const plans = (q.stairKind ? [q.stairKind] : ['separate', 'scissor'] as const).map((kind) => ({ kind, ...towerCore(count, top, travel, kind, cw, { length: long, width: wide }) })), score = (x: CoreSize, b: Box) => { const at = lay(x.length, x.width, b); return at.least <= 0 ? 9 : at.least < coreRow('home.depth.least').value ? 3 : at.deep <= f.value ? 0 : at.deep <= stop ? 1 : 2; };
        // Every floor the core passes through counts by its storeys.
        const over = (x: CoreSize) => levels.reduce((n, o) => n + o.on.reduce((a, u) => (u.core && Math.abs((u.core.x0 + u.core.x1) / 2 - m.x) < 0.1 && Math.abs((u.core.y0 + u.core.y1) / 2 - m.y) < 0.1 ? a + score(x, u.box) * (o.to - o.from + 1) : a), 0), 0);
        const drawn = chosen.get(place)?.drawn ?? plans.reduce((x, y) => (over(y) < over(x) ? y : x));
        chosen.set(place, { turned, drawn });
        const size = q.core ?? drawn, tight = lay(size.length, size.width), { core, least } = tight, most = tight.deep > stop + 1e-6 && least > 0 ? f.value : Infinity;
        // A wing beside the tower on this floor shares its corridor, so the corridor round the core reaches out to meet it.
        const wings = { x0: own.some((o) => Math.abs(o.x1 - b.x0) < 0.1), x1: own.some((o) => Math.abs(o.x0 - b.x1) < 0.1) }, meets = (wings.x0 || wings.x1) && c0 > b.y0 && c1 < b.y1;
        // Where homes round the core would be too deep, the corridor moves out and the middle holds lockers and amenity rooms.
        const ring = { x0: tight.ring.x0 - Math.max(0, tight.ring.x0 - b.x0 - most), x1: tight.ring.x1 + Math.max(0, b.x1 - tight.ring.x1 - most), y0: Math.min(tight.ring.y0 - Math.max(0, tight.ring.y0 - b.y0 - most), meets ? c0 : Infinity), y1: Math.max(tight.ring.y1 + Math.max(0, b.y1 - tight.ring.y1 - most), meets ? c1 : -Infinity) }, deep = Math.min(tight.deep, most), inner = { x0: ring.x0 + cw, x1: ring.x1 - cw, y0: ring.y0 + cw, y1: ring.y1 - cw }, { halls, stores } = aroundCore(inner, core, cw), spare = stores.reduce((n, x) => n + boxArea(x), 0);
        if (!facts.size) { facts.size = { length: size.length, width: size.width }; facts.stairs = drawn.kind; }
        if (least <= 0) { say(1e6, planCheck('window', 'Window to corridor, tower', 'stop', f, `The core, ${n1(size.length)} by ${n1(size.width)} m, does not fit in the tower floor with a corridor round it.`)); continue; }
        plan.cores.push(core); plan.corridors.push(...frameOf(ring, inner), ...halls);
        plan.middle.push(...stores);
        const round = homesAround(b, ring, q.home, doorAt, { x0: meets && wings.x0, x1: meets && wings.x1 }, { y0: c0, y1: c1 });
        plan.homes.push(...round.homes); plan.corridors.push(...round.halls); plan.middle.push(...round.middle); homes += round.homes.length;
        if (!q.core) {
          // Turned a quarter, the end of a stair that faced along the core faces across it.
          const facing = (e: StairEnd): StairEnd => (turned ? (e === 'x0' ? 'y0' : 'y1') : e);
          plan.rooms.push(...drawn.rooms.map((r) => ({ kind: r.kind, ...(r.door ? { door: facing(r.door) } : {}), box: turned ? { x0: m.x + r.box.y0, x1: m.x + r.box.y1, y0: m.y + r.box.x0, y1: m.y + r.box.x1 } : { x0: m.x + r.box.x0, x1: m.x + r.box.x1, y0: m.y + r.box.y0, y1: m.y + r.box.y1 } })));
          const gap = L('corridor.apart'), need = Math.min(gap.value, Math.hypot(w, d) / 2);
          say(-drawn.apart, planCheck('apart', 'Distance between exits', drawn.apart >= need - 1e-6 ? 'fine' : 'stop', gap, `${n1(drawn.apart)} m along the corridor round the core; at least ${n1(need)} m.`));
        }
        say(deep, planCheck('window', 'Window to corridor, tower', deep <= f.value + 1e-6 ? 'fine' : deep <= stop + 1e-6 ? 'warn' : 'stop', f, `Homes are up to ${n1(deep)} m deep on ${floorsText(l)}; up to ${n1(f.value)} m is fine and over ${n1(stop)} m is too deep for daylight.${spare > 1 ? ` The ${n1(spare)} m\u00b2 round the core has no window and suits lockers or amenity rooms.` : ''}`));
        const share = (100 * (boxArea(ring))) / boxArea(b), limit = L('corridor.share');
        say(share, planCheck('share', 'Corridor, stairs and lifts', share <= limit.value ? 'fine' : 'warn', limit, `${n1(share)}% of ${floorsText(l)}, tower; over ${n1(limit.value)}% is a sign of a poor corridor.`));
      }
      for (const b of own) {
        const W = width(b), depth = b.y1 - b.y0, len = b.x1 - b.x0;
        // A stair stands behind the home at each end. Beside a core, only the far end needs one.
        const west = free || !cores.some((t) => t.box.x1 <= b.x0 + 0.01), east = free || !cores.some((t) => t.box.x0 >= b.x1 - 0.01), ends = Number(west) + Number(east);
        const room = Math.max(0, (len - Math.max(v('corridor.apart'), cores.length ? 0 : bank.width) - 2 * Math.min(sx, wide)) / 2), inset = ends === 2 ? Math.min(W, room) : Math.min(W, Math.max(0, len - sx));
        let from = west ? b.x0 + inset : b.x0, to = east ? b.x1 - inset : b.x1;
        const here = () => stairs.filter((s) => s.x0 >= b.x0 - 0.01 && s.x1 <= b.x1 + 0.01).sort((x, y) => x.x0 - y.x0);
        // The home at an end grows a little before a floor takes a stair of its own.
        const old = here();
        if (west) for (const s of old) if (s.x0 - dead > from && s.x0 - dead <= b.x0 + WIDE_END * inset) { from = s.x0 - dead; break; }
        if (east) for (const s of old) if (s.x1 + dead < to && s.x1 + dead >= b.x1 - WIDE_END * inset) { to = s.x1 + dead; break; }
        const covered = (x: number, side: 1 | -1) => here().some((s) => (side > 0 ? s.x0 - x : x - s.x1) <= dead + 1e-6 && (side > 0 ? s.x0 - x : x - s.x1) >= -sx - 1e-6);
        // A wing whose corridor is no longer than a dead end may be needs no stair of its own.
        const short = ends === 1 && len - inset <= dead;
        /** A new stair, unless one stands there already. */
        const add = (s: StairBox) => { if (!here().some((o) => o.x0 < s.x1 - 0.01 && o.x1 > s.x0 + 0.01)) stairs.push({ ...s, to: l.to }); };
        if (west && !short && !covered(from, 1)) add(stairAt(bankAt === null || bankAt - sx < b.x0 ? from : Math.min(from, bankAt - sx), 'x0'));
        if (east && !short && !covered(to, -1)) add(stairAt(bankAt === null || bankAt + bank.width + sx > b.x1 ? to - sx : Math.max(to - sx, bankAt + bank.width), 'x1'));
        const set = here();
        if (west && set.length) from = Math.min(from, set[0]!.x0);
        if (east && set.length) to = Math.max(to, set.at(-1)!.x1);
        // The corridor runs on until the home at each corner of the street side has a door on it. Where that would be too long a dead end, the home is wider instead.
        const each = q.home / Math.max(4, c0 - b.y0), streetHomes: [number, number][] = one ? [] : overAbove(above, b, each) ?? divide(b.x0, b.x1, each);
        if (streetHomes.length) {
          let a = streetHomes[0]![1], z = streetHomes.at(-1)![0];
          if (west) { from = Math.max(b.x0, Math.min(from, Math.max(a - doorAt, (set[0]?.x0 ?? to) - dead))); a = Math.max(a, from + doorAt); }
          if (east) { to = Math.min(b.x1, Math.max(to, Math.min(z + doorAt, (set.at(-1)?.x1 ?? from) + dead))); z = Math.min(z, to - doorAt); }
          if (streetHomes.length > 1) streetHomes.splice(0, streetHomes.length, [b.x0, a], ...(z - a > 1 ? divide(a, z, each) : []), [z - a > 1 ? z : a, b.x1]);
        }
        plan.corridors.push({ x0: from, x1: to, y0: c0, y1: c1 }); plan.stairs.push(...set.map(({ to: _, ...s }) => s));
        if (!one) for (const s of set) if (s.y0 > c1 + 0.01) plan.corridors.push({ x0: s.x0, x1: s.x1, y0: c1, y1: s.y0 });
        // Lifts and rooms stand between the stairs, over one another on every floor.
        const deepOf = (r: Box) => r.y1 - r.y0, solid: Box[] = set.map((s) => (one ? s : { x0: s.x0, x1: s.x1, y0: c1, y1: s.y1 }));
        if (!cores.length && set.length) {
          const inner = set.length > 1 ? [set[0]!.x1, set.at(-1)!.x0] : [set[0]!.x1, b.x1], space = inner[1]! - inner[0]!;
          if (bankAt === null && space >= bank.width - 1e-6) {
            // In the middle, unless that leaves strips too narrow for a home: then beside one stair, with the chute facing the space left.
            const spare = space - bank.width, far = q.chuteEnd?.[building] === 'x1' ? inner[0]! : inner[1]! - bank.width;
            bankAt = spare < 2 * GOOD_WIDTH && set.length > 1 ? far : Math.min(inner[1]! - bank.width, Math.max(inner[0]!, (b.x0 + b.x1 - bank.width) / 2));
          }
          if (bankAt === null || bankAt < b.x0 || bankAt + bank.width > b.x1) noBank = Math.max(noBank, space);
          else {
            const at = bankAt;
            plan.rooms.push(...bank.rooms.map((r) => ({ kind: r.kind, box: { x0: at + r.box.x0, x1: at + r.box.x1, y0: one ? c0 - r.box.y1 : c1 + r.box.y0, y1: one ? c0 - r.box.y0 : c1 + r.box.y1 } })));
            solid.push({ x0: at, x1: at + bank.width, y0: one ? c0 - bank.depth : c1, y1: one ? c0 : c1 + bank.depth });
          }
        }
        solid.sort((x, y) => x.x0 - y.x0);
        // Homes along the street side, and on the other side between the stairs and lifts. A home beside them takes half the land behind.
        const front = streetHomes.map(([x0, x1]): Box => ({ x0, x1, y0: b.y0, y1: c0 })), rear: HomeBox[] = [];
        const [ya, yb] = one ? [b.y0, c0] : [c1, b.y1], edges = [b.x0, ...solid.flatMap((s) => [s.x0, s.x1]), b.x1], open = edges.filter((_, i) => i % 2 === 0).map((x, i) => edges[2 * i + 1]! - x > 1);
        const back = (r: Box, x0: number, x1: number): Box => ({ x0, x1, y0: one ? b.y0 : r.y1, y1: one ? r.y0 : b.y1 });
        open.forEach((is, i) => {
          if (!is) return;
          const x0 = edges[2 * i]!, x1 = edges[2 * i + 1]!, l = solid[i - 1], r = solid[i], before = l ? back(l, open[i - 1] ? (l.x0 + l.x1) / 2 : l.x0, l.x1) : null, after = r ? back(r, r.x0, open[i + 1] ? (r.x0 + r.x1) / 2 : r.x1) : null;
          const row = share(x0, x1, yb - ya, q.home, before ? boxArea(before) : 0, after ? boxArea(after) : 0).map(([p, e]): HomeBox => ({ x0: p, x1: e, y0: ya, y1: yb }));
          if (before && deepOf(before) > 0.5) row[0]!.more = [before];
          if (after && deepOf(after) > 0.5 && !(row.length === 1 && row[0]!.more)) row.at(-1)!.more = [after];
          rear.push(...row);
        });
        if (rear.length && open[0] && from > b.x0 + 0.01) (rear[0]!.more ??= []).push({ x0: b.x0, x1: from, y0: c0, y1: c1 });
        if (rear.length && open.at(-1) && to < b.x1 - 0.01) (rear.at(-1)!.more ??= []).push({ x0: to, x1: b.x1, y0: c0, y1: c1 });
        if (!one && !cores.length) {
          above = front.slice(1).map((h) => h.x0);
          const walls = [...above, ...rear.flatMap((h) => [h.x0, h.x1])];
          if (wallsAbove.length) { shared += wallsAbove.length; stacked += wallsAbove.filter((x) => walls.some((w) => Math.abs(w - x) < STACK)).length; }
          wallsAbove = walls;
        }
        plan.homes.push(...front, ...rear); homes += front.length + rear.length;
        taken += (to - from) * cw + solid.reduce((s, x) => s + boxArea(x), 0);
        const mids = set.map((s) => (s.x0 + s.x1) / 2), lift = cores.length ? null : (b.x0 + b.x1) / 2;
        if (lift !== null) { plan.lifts.push(pt(lift, mid)); unlit = Math.max(unlit, lift - from, to - lift); }
        const stops = [...(west ? [] : [b.x0]), ...mids, ...(east ? [] : [b.x1])].sort((x, y) => x - y);
        if (stops.length) { end = Math.max(end, set.length && west ? set[0]!.x0 - from : 0, set.length && east ? to - set.at(-1)!.x1 : 0, short ? to - from : 0); for (let i = 1; i < stops.length; i++) walk = Math.max(walk, (stops[i]! - stops[i - 1]!) / 2); walk = Math.max(walk, stops[0]! - from, to - stops.at(-1)!); }
        if (set.length > 1) apart = Math.min(apart, set.at(-1)!.x0 - set[0]!.x1 + 2 * Math.max(0, sx - wide)); // a stair along the corridor has its door at the far end
        const kind = one ? 'one' : 'both', fine = L(`depth.${kind}.fine`), stop = v(`depth.${kind}.stop`), thin = L('depth.both.thin'), sides = one ? 'homes on one side' : 'homes on both sides';
        say(depth, depth > fine.value + 1e-6 || one || depth >= thin.value - 1e-6
          ? planCheck('depth', 'Building depth', depth <= fine.value + 1e-6 ? 'fine' : depth <= stop + 1e-6 ? 'warn' : 'stop', fine, `${n1(depth)} m on ${floorsText(l)}, ${sides}; up to ${n1(fine.value)} m is fine and over ${n1(stop)} m is too deep.${depth > stop ? ' Narrow the building, cut in a courtyard, or keep the middle for parking, lockers and amenity rooms.' : ''}`)
          : planCheck('depth', 'Building depth', 'warn', thin, `${n1(depth)} m on ${floorsText(l)}: thin for homes on both sides, where the shallowest Ontario building measured is ${n1(thin.value)} m. Homes there are wide and shallow.`));
      }
      if (own.length) {
        const code = L('corridor.deadEnd'), far = L('corridor.walk'), gap = L('corridor.apart'), light = L('corridor.light'), share = L('corridor.share'), area = own.reduce((s, b) => s + boxArea(b), 0), part = (100 * taken) / area;
        say(end, planCheck('deadEnd', 'Dead-end corridor', end <= code.value + 1e-6 ? 'fine' : 'stop', code, `${n1(end)} m on ${floorsText(l)}; at most ${n1(code.value)} m.`));
        say(walk, planCheck('walk', 'Walk to the nearest exit', walk <= far.value + 1e-6 ? 'fine' : 'stop', far, `Up to ${n1(walk)} m along the corridor; at most ${n1(far.value)} m with sprinklers.`));
        if (!cores.length) {
          const exits = L('corridor.exits'), n = plan.stairs.length, storeys = top >= 3;
          say(-n, planCheck('exits', 'Exit stairs', n >= exits.value || !storeys ? 'fine' : 'stop', exits, `${n} from ${floorsText(l)}; at least ${exits.value} in a building of 3 storeys or more.`));
          const b = own[0]!, need = Math.min(gap.value, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2);
          if (apart < Infinity) say(-apart, planCheck('apart', 'Distance between exits', apart >= need - 1e-6 ? 'fine' : 'stop', gap, `${n1(apart)} m; at least ${n1(need)} m.`));
          if (unlit > 0) say(unlit, planCheck('light', 'Corridor daylight', unlit <= light.value + 1e-6 ? 'fine' : 'warn', light, unlit <= light.value ? `The corridor runs ${n1(unlit)} m from the lift.` : `The corridor runs ${n1(unlit)} m from the lift with no window; past ${n1(light.value)} m, add a window at its end or a wider place.`));
        }
        say(part, planCheck('share', cores.length ? 'Corridor and stairs, wings' : 'Corridor, stairs and lifts', part <= share.value ? 'fine' : 'warn', share, `${n1(part)}% of ${floorsText(l)}; over ${n1(share.value)}% is a sign of a poor corridor.`));
        const blank = one ? 100 : 0;
        say(blank, planCheck('blank', 'Blank corridor walls', blank ? 'warn' : 'fine', L('depth.one.fine'), blank ? 'Homes on one side only, so one wall of the corridor is blank.' : 'Homes, stairs or lifts line both sides of the corridor.'));
      }
      if (cores.length) say(0, planCheck('exits', 'Exit stairs', 'fine', L('corridor.exits'), `Two in the core of the tower; at least ${v('corridor.exits')} in a building of 3 storeys or more.`));
      if (cores.length && q.core) { const far = Math.max(q.core.length, q.core.width), gap = L('corridor.apart'); say(-far, planCheck('apart', 'Distance between exits', far >= gap.value ? 'fine' : 'stop', gap, `Up to ${n1(far)} m, with a stair at each end of the core; at least ${n1(gap.value)} m.`)); }
      const lifts = Math.max(1, plan.lifts.length), each = Math.ceil(homes / lifts), most = L('core.homes');
      say(each, planCheck('homes', 'Homes for each lift core', each <= most.value ? 'fine' : 'warn', most, `${each} on ${floorsText(l)}; over ${most.value} is more than London or New South Wales aim for, though common in Ontario (14 to 17 measured).`));
      floors.unshift(plan);
      facts.homes += homes * (l.to - l.from + 1);
    }
    const per = Math.ceil(facts.homes / count), most = coreRow('lift.homes.most'), two = coreRow('lift.two'), few = top >= two.value && count < 2;
    coreFacts.push(facts);
    say(per, planCheck('lifts', 'Number of lifts', per > most.value || few ? 'warn' : 'fine', few ? two : most, `${count} in a building of ${facts.homes} homes, ${per} for each lift; ${few ? `at least 2 from ${two.value} storeys` : `over ${most.value} is a warning`}. No Ontario rule was found: a lift consultant sets the number.`));
    if (top > coreRow('lift.stretcher.storeys').value) say(0, planCheck('stretcher', 'Lift that fits a stretcher', 'fine', coreRow('lift.stretcher.storeys'), `Every lift drawn is the size of one that takes a stretcher (${liftSize(top, travel).row.source}). A high building needs a firefighter lift as well.`));
    if (shared) { const row = coreRow('risers.share'), of = (100 * stacked) / shared; say(-of, planCheck('risers', 'Homes over homes', of >= row.value - 1e-6 ? 'fine' : 'warn', row, `${n1(of)}% of the walls between homes stand over one another where the floors change. Pipes inside the homes run straight there and shift elsewhere.`)); }
    if (noBank) say(bank.width, planCheck('bank', 'Lifts and service rooms', 'warn', coreRow('wall'), `They need ${n1(bank.width)} m along the corridor and there are ${n1(noBank)} m between the stairs. A longer building would hold them.`));
  });
  floors.sort((a, b) => a.building - b.building || a.from - b.from);
  const order = ['depth', 'window', 'deadEnd', 'walk', 'exits', 'apart', 'homes', 'lifts', 'stretcher', 'bank', 'risers', 'light', 'blank', 'share'];
  return { floors, cores: coreFacts, checks: [...worst.values()].map((w) => w.check).sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item)) };
}
/** The strip between two boxes, one inside the other. */
function frameOf(o: Box, i: Box): Box[] { return [{ ...o, y1: i.y0 }, { ...o, y0: i.y1 }, { x0: o.x0, x1: i.x0, y0: i.y0, y1: i.y1 }, { x0: i.x1, x1: o.x1, y0: i.y0, y1: i.y1 }]; }
