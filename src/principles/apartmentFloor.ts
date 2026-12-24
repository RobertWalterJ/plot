/**
 * The inside of an apartment floor (SPEC Phase 17): its corridor, exit stairs and homes, and whether the floor makes
 * sense. A long floor has a corridor down the middle with a stair near each end; a tower floor has homes round a core.
 *
 * Every limit is in rulesets/plot-design-defaults/apartment-checks.json with its source: Building Code rows can stop a
 * floor, city guides and Plot's own suggestions are named as such. No source gives the size of a lift or of a tower's
 * core, so neither is made up: lifts take no room here, and a tower is not tested until the person enters its core. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/apartment-checks.json' with { type: 'json' };
import { pt, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import { boxArea, type Box, type Tier } from './apartmentForm.ts';

export const CHECK_RULES: LoadedRuleset = loadRuleset(data);

/** How a result reads: fine, a warning, a stop, or not tested because a figure is missing. */
export type Level = 'fine' | 'warn' | 'stop' | 'ask';
export interface PlanCheck { item: string; label: string; level: Level; basis: 'code' | 'guideline' | 'suggestion'; text: string; source: string; url?: string; ruleId: string }
/** The core of a tower: lifts and stairs, without the corridor round them (m). */
export interface CoreSize { length: number; width: number }

export interface LimitRow { value: number; basis: PlanCheck['basis']; source: string; url?: string; ruleId: string; confirm: string }
/** A limit with whose it is and where it was read. */
export function limitRow(rules: LoadedRuleset, key: string): LimitRow {
  const r = resolve(rules, `design.check.${key}`), c = r.citation, own = c.document === 'Plot design default';
  return { value: r.value, ruleId: r.ruleId, basis: own ? 'suggestion' : /Building Code/.test(c.document) ? 'code' : 'guideline', source: own ? c.document : `${c.document}, ${c.clause}`, confirm: rules.rules.get(r.ruleId)?.rule.notes?.startsWith('Confirm') ? ` ${rules.rules.get(r.ruleId)!.rule.notes}` : '', ...(c.url ? { url: c.url } : {}) };
}
export const planCheck = (item: string, label: string, level: Level, l: LimitRow, text: string): PlanCheck => ({ item, label, level, basis: l.basis, text: text + (level === 'ask' ? '' : l.confirm), source: l.source, ruleId: l.ruleId, ...(l.url ? { url: l.url } : {}) });

/** Some storeys of one building laid out the same way. */
export interface FloorPlan {
  building: number; from: number; to: number;
  /** The parts of the floor: a bar with homes on both sides or one side of its corridor, or homes round a core. */
  parts: { box: Box; kind: 'both' | 'one' | 'core' }[];
  corridors: Box[]; stairs: Box[]; homes: Box[]; cores: Box[];
  /** The middle of each lift core. Its size is not drawn. */
  lifts: Pt[];
}
export interface FloorInput {
  /** The floors of each building, lowest first, in the frame of the front street. */
  stacks: readonly (readonly Tier[])[];
  /** The average home (m2). */
  home: number;
  /** Share of a floor that is homes, for a floor that is not divided into homes here. */
  efficiency: number;
  core?: CoreSize;
  rules?: LoadedRuleset;
}

const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
/** How much wider than the rest the home at an end may be, to do without another stair. */
const WIDE_END = 1.6;
const RANK: Record<Level, number> = { fine: 0, ask: 1, warn: 2, stop: 3 };
const floorsText = (p: { from: number; to: number }) => (p.from === p.to ? `floor ${p.from}` : `floors ${p.from} to ${p.to}`);
/** Side by side pieces of a stretch, none much narrower than a home of this width. */
const divide = (a: number, b: number, width: number): [number, number][] => { const n = Math.max(1, Math.round((b - a) / width)); return Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]); };

export function planFloors(q: FloorInput): { floors: FloorPlan[]; checks: PlanCheck[] } {
  const rules = q.rules ?? CHECK_RULES, L = (k: string) => limitRow(rules, k), v = (k: string) => L(k).value;
  const cw = v('corridor.width'), long = v('stair.length'), wide = v('stair.width'), dead = v('corridor.deadEnd'), floors: FloorPlan[] = [];
  const worst = new Map<string, { check: PlanCheck; size: number }>();
  const say = (size: number, c: PlanCheck) => { const had = worst.get(c.item); if (!had || RANK[c.level] > RANK[had.check.level] || (RANK[c.level] === RANK[had.check.level] && size > had.size)) worst.set(c.item, { check: c, size }); };

  q.stacks.forEach((stack, building) => {
    // The ground floor holds the lobby, shops and service rooms, so only a one-storey building is tested there.
    const top = Math.max(0, ...stack.map((t) => t.to)), first = top > 1 ? 2 : 1, cuts = [...new Set(stack.flatMap((t) => [t.from, t.to + 1]).concat(first))].filter((k) => k >= first && k <= top).sort((a, b) => a - b);
    const levels = cuts.map((from, i) => ({ from, to: (cuts[i + 1] ?? top + 1) - 1, on: stack.filter((t) => t.from <= from && t.to >= from) })).filter((l) => l.on.length);
    if (!levels.length) return;
    const bars = levels.flatMap((l) => l.on.filter((t) => !t.core).map((t) => ({ ...t.box, from: l.from, to: l.to }))), deepest = Math.max(0, ...bars.map((b) => b.y1 - b.y0)), one = deepest > 0 && deepest <= v('depth.one.stop');
    // Stairs stand over one another, so the corridor keeps to the middle of the land every floor of the bar has.
    const y0 = Math.max(...bars.map((b) => b.y0)), y1 = Math.min(...bars.map((b) => b.y1)), mid = one ? y1 - cw / 2 : (y0 + y1) / 2, c0 = mid - cw / 2, c1 = mid + cw / 2;
    const behind = one ? c0 - y0 : y1 - c1, across = behind >= long, sx = across ? wide : long, sy = across ? long : wide;
    /** A stair opening on the corridor, on the side away from the street. */
    const stairAt = (x: number): Box => (one ? { x0: x, x1: x + sx, y0: c0 - sy, y1: c0 } : { x0: x, x1: x + sx, y0: c1, y1: c1 + sy });
    const stairs: (Box & { to: number })[] = [];
    /** Width of a home at one side of the corridor. */
    const width = (b: Box) => q.home / Math.max(4, one ? c0 - b.y0 : b.y1 - c1);
    const free = levels.every((l) => !l.on.some((t) => t.core));
    for (const l of [...levels].reverse()) {
      const own = l.on.filter((t) => !t.core).map((t) => t.box), cores = l.on.filter((t) => t.core), plan: FloorPlan = { building, from: l.from, to: l.to, parts: l.on.map((t) => ({ box: t.box, kind: t.core ? 'core' : one ? 'one' : 'both' })), corridors: [], stairs: [], homes: [], cores: [], lifts: [] };
      let homes = 0, taken = 0, walk = 0, end = 0, unlit = 0, apart = Infinity;
      for (const t of cores) {
        const b = t.box, w = b.x1 - b.x0, d = b.y1 - b.y0, at = t.core!, m = pt((at.x0 + at.x1) / 2, (at.y0 + at.y1) / 2);
        homes += Math.max(1, Math.round((w * d * q.efficiency) / q.home));
        plan.lifts.push(m);
        const stop = v('depth.window.stop'), f = L('depth.window.fine');
        if (!q.core) {
          const need = [w - 2 * stop, d - 2 * stop].map((x) => Math.max(0, x)).sort((x, y) => y - x) as [number, number];
          say(w * d, planCheck('window', 'Window to corridor, tower', 'ask', f, `No source gives the size of a tower's core. On ${floorsText(l)}, homes ${n1(stop)} m deep need the core and the corridor round it to fill at least ${n1(need[0])} by ${n1(need[1])} m. Enter the core size to test it.`));
          continue;
        }
        const turned = d > w, cx = (turned ? q.core.width : q.core.length) / 2, cy = (turned ? q.core.length : q.core.width) / 2, core = { x0: m.x - cx, x1: m.x + cx, y0: m.y - cy, y1: m.y + cy }, ring = { x0: core.x0 - cw, x1: core.x1 + cw, y0: core.y0 - cw, y1: core.y1 + cw };
        const deep = Math.max(ring.x0 - b.x0, b.x1 - ring.x1, ring.y0 - b.y0, b.y1 - ring.y1), least = Math.min(ring.x0 - b.x0, b.x1 - ring.x1, ring.y0 - b.y0, b.y1 - ring.y1);
        if (least <= 0) { say(1e6, planCheck('window', 'Window to corridor, tower', 'stop', f, `The core entered, ${n1(q.core.length)} by ${n1(q.core.width)} m, does not fit in the tower floor with a corridor round it.`)); continue; }
        plan.cores.push(core); plan.corridors.push(...frameOf(ring, core));
        say(deep, planCheck('window', 'Window to corridor, tower', deep <= f.value + 1e-6 ? 'fine' : deep <= stop + 1e-6 ? 'warn' : 'stop', f, `Homes are up to ${n1(deep)} m deep on ${floorsText(l)}; up to ${n1(f.value)} m is fine and over ${n1(stop)} m is too deep for daylight.`));
        const share = (100 * (boxArea(ring))) / boxArea(b), limit = L('corridor.share');
        say(share, planCheck('share', 'Corridor, stairs and lifts', share <= limit.value ? 'fine' : 'warn', limit, `${n1(share)}% of ${floorsText(l)}, tower; over ${n1(limit.value)}% is a sign of a poor corridor.`));
      }
      for (const b of own) {
        const W = width(b), depth = b.y1 - b.y0, len = b.x1 - b.x0;
        // A stair stands behind the home at each end. Beside a core, only the far end needs one.
        const west = free || !cores.some((t) => t.box.x1 <= b.x0 + 0.01), east = free || !cores.some((t) => t.box.x0 >= b.x1 - 0.01), ends = Number(west) + Number(east);
        const room = Math.max(0, (len - v('corridor.apart') - 2 * Math.min(sx, wide)) / 2), inset = ends === 2 ? Math.min(W, room) : Math.min(W, Math.max(0, len - sx));
        let from = west ? b.x0 + inset : b.x0, to = east ? b.x1 - inset : b.x1;
        const here = () => stairs.filter((s) => s.x0 >= b.x0 - 0.01 && s.x1 <= b.x1 + 0.01).sort((x, y) => x.x0 - y.x0);
        // The home at an end grows a little before a floor takes a stair of its own.
        const old = here();
        if (west) for (const s of old) if (s.x0 - dead > from && s.x0 - dead <= b.x0 + WIDE_END * inset) { from = s.x0 - dead; break; }
        if (east) for (const s of old) if (s.x1 + dead < to && s.x1 + dead >= b.x1 - WIDE_END * inset) { to = s.x1 + dead; break; }
        const covered = (x: number, side: 1 | -1) => here().some((s) => (side > 0 ? s.x0 - x : x - s.x1) <= dead + 1e-6 && (side > 0 ? s.x0 - x : x - s.x1) >= -sx - 1e-6);
        // A wing whose corridor is no longer than a dead end may be needs no stair of its own.
        const short = ends === 1 && len - inset <= dead;
        if (west && !short && !covered(from, 1)) stairs.push({ ...stairAt(from), to: l.to });
        if (east && !short && !covered(to, -1)) stairs.push({ ...stairAt(to - sx), to: l.to });
        const set = here();
        if (west && set.length) from = Math.min(from, set[0]!.x0);
        if (east && set.length) to = Math.max(to, set.at(-1)!.x1);
        plan.corridors.push({ x0: from, x1: to, y0: c0, y1: c1 }); plan.stairs.push(...set.map(({ to: _, ...s }) => s));
        // Homes along the street side, and on the other side between the stairs. A home beside a stair takes the land behind it.
        const front = one ? [] : divide(b.x0, b.x1, q.home / Math.max(4, c0 - b.y0)).map(([x0, x1]): Box => ({ x0, x1, y0: b.y0, y1: c0 })), rear: Box[] = [];
        const lines = [b.x0, ...set.flatMap((s) => [s.x0, s.x1]), b.x1], [ya, yb] = one ? [b.y0, c0] : [c1, b.y1];
        for (let i = 0; i < lines.length; i += 2) if (lines[i + 1]! - lines[i]! > 1) rear.push(...divide(lines[i]!, lines[i + 1]!, W).map(([x0, x1]): Box => ({ x0, x1, y0: ya!, y1: yb! })));
        plan.homes.push(...front, ...rear); homes += front.length + rear.length;
        taken += (to - from) * cw + set.reduce((s, x) => s + boxArea(x), 0);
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
        say(part, planCheck('share', cores.length ? 'Corridor and stairs, wings' : 'Corridor and stairs', part <= share.value ? 'fine' : 'warn', share, `${n1(part)}% of ${floorsText(l)}, lifts not counted because no source gives their size; over ${n1(share.value)}% is a sign of a poor corridor.`));
        const blank = one ? 100 : 0;
        say(blank, planCheck('blank', 'Blank corridor walls', blank ? 'warn' : 'fine', L('depth.one.fine'), blank ? 'Homes on one side only, so one wall of the corridor is blank.' : 'Homes, stairs or lifts line both sides of the corridor.'));
      }
      if (cores.length && !q.core) say(0, planCheck('exits', 'Exit stairs', 'ask', L('corridor.exits'), `Enter the core size to test the stairs in it. At least ${v('corridor.exits')} are needed, ${n1(v('corridor.apart'))} m apart.`));
      if (cores.length && q.core) { const far = Math.max(q.core.length, q.core.width), gap = L('corridor.apart'); say(-far, planCheck('apart', 'Distance between exits', far >= gap.value ? 'fine' : 'stop', gap, `Up to ${n1(far)} m, with a stair at each end of the core; at least ${n1(gap.value)} m.`)); }
      const lifts = Math.max(1, plan.lifts.length), each = Math.ceil(homes / lifts), most = L('core.homes');
      say(each, planCheck('homes', 'Homes for each lift core', each <= most.value ? 'fine' : 'warn', most, `${each} on ${floorsText(l)}; over ${most.value} is more than London or New South Wales aim for, though common in Ontario (14 to 17 measured).`));
      floors.unshift(plan);
    }
  });
  floors.sort((a, b) => a.building - b.building || a.from - b.from);
  const order = ['depth', 'window', 'deadEnd', 'walk', 'exits', 'apart', 'homes', 'light', 'blank', 'share'];
  return { floors, checks: [...worst.values()].map((w) => w.check).sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item)) };
}
/** The strip between two boxes, one inside the other. */
function frameOf(o: Box, i: Box): Box[] { return [{ ...o, y1: i.y0 }, { ...o, y0: i.y1 }, { x0: o.x0, x1: i.x0, y0: i.y0, y1: i.y1 }, { x0: i.x1, x1: o.x1, y0: i.y0, y1: i.y1 }]; }
