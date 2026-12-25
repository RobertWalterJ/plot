/**
 * The vehicle turning check of a laid-out block (SPEC section 6): each vehicle is driven in to its stop and back out, and
 * the result reads pass, at risk or fails, with the rule, the place and the distance.
 *
 * Where no way is found, the limits are let go one at a time to say what stands in the way: the space kept to curbs, the
 * length of the reverse, the property line, or room. A planning check, not a traffic engineer's swept path drawing. Pure functions.
 */
import { difference, intersection, offset, pointInPolygon, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { convexHull } from '../generators/lots/cells.ts';
import { planCheck, type Level, type LimitRow, type PlanCheck } from './limits.ts';
import { driveTo, drove, fieldOf, roomer, startsAt, type Drive, type Failed, type Field, type TurnGoal, type TurnLimits, type TurnSite } from './turningSearch.ts';
import { bodies, planView, shape, wheels, wheelTracks, type PlanView, type Pose } from './vehiclePath.ts';
import { askFor, type TestVehicle, type TurnRules, type VehicleUse } from './vehicles.ts';

export interface TurnTask {
  id: string; use: VehicleUse; label: string;
  /** The stops, in order. */
  goals: TurnGoal[];
  /** Pavement only this vehicle uses, such as a garage ramp or the pad at a waste enclosure. */
  extra?: Polygon[];
  /** The space it has to fit, in words, where it has one (m). */
  room?: { length: number; width: number };
  /** Said instead of a test. */
  skip?: string;
}
export interface TurnQuery {
  site: TurnSite;
  /** Snow piles, solid in winter only. */
  snow?: readonly Polygon[];
  tasks: readonly TurnTask[];
  vehicles: Partial<Record<VehicleUse, TestVehicle>>;
  /** The municipality by name, or null. */
  town: string | null;
  /** Longest dead end a fire truck may reverse out of (m). */
  deadEnd: LimitRow;
}
export interface TurnResult {
  id: string; use: VehicleUse; level: Level; check: PlanCheck;
  /** Path of the middle of the rear wheels, with the reversing parts again on their own, and the ground the body and the wheels cover. */
  path: Pt[]; back: Pt[][]; body: Polygon[]; wheels: Polygon[];
  /** The line each wheel leaves, and the vehicle from above where it starts, stops and ends. */
  tracks: { front: Pt[][]; rear: Pt[][] }; stands: { name: string; view: PlanView }[]; vehicle: string;
  /** Where it is tightest, or where it is stopped. */
  spot: Pt | null; clear: number | null;
}
export interface TurnReport { results: TurnResult[]; /** The municipality's own words on private collection, where a collection truck fails. */ privately?: PlanCheck }

const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 }), RAD = Math.PI / 180;
/** Steps the space asked for is let go by to find how much is missing (m). A search setting. */
const SHORT = [0.5, 1, 1.5, 2];
/** Room measured on the search grid is good to about this much (m). */
const FINE = 0.05;

interface Trip { poses: Pose[]; reverses: number[]; /** The place in `poses` of each stop. */ stops: number[] }
type Tried = { trip: Trip } | { last: Pose | null; limit: boolean; at: number };

function drive(f: Field, v: TestVehicle, goals: readonly TurnGoal[], lim: TurnLimits, gap: number): Tried {
  let from = startsAt(v.vehicle, f.site), left = lim.times, was: Drive | null = null as Drive | null;
  const poses: Pose[] = [], reverses: number[] = [], stops: number[] = [];
  for (const [i, g] of goals.entries()) {
    let r: Drive | Failed = driveTo(f, v.vehicle, from, g, { ...lim, times: left }, gap);
    // No way out of that stop: try others.
    if (!drove(r) && was?.others) for (const a of was.others()) {
      const spare: number = left + was.reverses.length - a.reverses.length, again: Drive | Failed = spare < 0 ? r : driveTo(f, v.vehicle, [a.poses.at(-1)!], g, { ...lim, times: spare }, gap);
      if (!drove(again)) continue;
      poses.splice(-was.poses.length, was.poses.length, ...a.poses); reverses.splice(reverses.length - was.reverses.length, was.reverses.length, ...a.reverses); left = spare; stops[stops.length - 1] = poses.length - 1; r = again;
      break;
    }
    if (!drove(r)) return { last: r.last, limit: r.limit, at: i };
    was = r;
    poses.push(...r.poses); reverses.push(...r.reverses); left -= r.reverses.length;
    from = [r.poses.at(-1)!];
    if (g.kind !== 'out') stops.push(poses.length - 1);
  }
  return { trip: { poses, reverses, stops } };
}

/** The ground covered by a drive, and its line, with the reversing parts apart. */
function drawn(v: TestVehicle, t: Trip): Pick<TurnResult, 'path' | 'back' | 'body' | 'wheels' | 'tracks' | 'stands'> {
  const swept = (rings: (p: Pose) => Pt[][]) => union(t.poses.slice(1).flatMap((p, i) => { const was = rings(t.poses[i]!); return rings(p).map((r, k) => shape(convexHull([...r, ...was[k]!]))); })), back: Pt[][] = [];
  let open = false;
  for (let i = 1; i < t.poses.length; i++) {
    const a = t.poses[i - 1]!, b = t.poses[i]!, away = (b.x - a.x) * Math.cos(a.h) + (b.y - a.y) * Math.sin(a.h) < -1e-6;
    if (away) { if (!open) back.push([pt(a.x, a.y)]); back.at(-1)!.push(pt(b.x, b.y)); }
    open = away;
  }
  const last = t.poses.length - 1, stands = [{ name: 'Start', view: planView(v.vehicle, t.poses[0]!) }, ...t.stops.filter((i) => i < last).map((i) => ({ name: 'Stop', view: planView(v.vehicle, t.poses[i]!) })), { name: t.stops.includes(last) ? 'Stop' : 'End', view: planView(v.vehicle, t.poses[last]!) }];
  return { stands, tracks: wheelTracks(v.vehicle, t.poses), path: t.poses.map((p) => pt(p.x, p.y)), back, body: swept((p) => bodies(v.vehicle, p)), wheels: swept((p) => wheels(v.vehicle, p)) };
}
/** The tightest place of a drive: how much room there is, and where. */
function tightest(f: Field, v: TestVehicle, t: Trip): { clear: number; at: Pt; wheels: boolean } {
  const room = roomer(f, v.vehicle), mid = v.vehicle.wheelbase / 2;
  let clear = Infinity, at = pt(0, 0), byWheels = false;
  for (const p of t.poses) { const r = room(p), c = Math.min(r.wheels, r.body); if (c < clear) { clear = c; at = pt(p.x + Math.cos(p.h) * mid, p.y + Math.sin(p.h) * mid); byWheels = r.wheels < r.body; } }
  return { clear, at, wheels: byWheels };
}

/** Ground a vehicle may share with something solid before it counts as touching it: a hair of overlap from rounding (m2). */
const TOUCH = 1e-3;
/**
 * Where a drive the map gives no room turns out to touch something, measured on the shapes themselves: the map is good to
 * part of a cell only, so the shapes settle it. Null where it clears.
 */
function touches(f: Field, v: TestVehicle, t: Trip, solids: readonly Polygon[], extra: readonly Polygon[]): string | null {
  const room = roomer(f, v.vehicle), near = offset(f.ground(), FINE);
  for (const p of t.poses) {
    const r = room(p);
    if (r.body < 0 && totalArea(intersection(difference(bodies(v.vehicle, p).map(shape), extra), solids)) > TOUCH) return 'it would touch something solid. ';
    if (r.wheels < 0 && wheels(v.vehicle, p).flat().some((q) => !near.some((g) => pointInPolygon(q, g)))) return 'its wheels would leave the pavement. ';
  }
  return null;
}

/** One vehicle on its way in and out. */
function testTask(q: TurnQuery, task: TurnTask, v: TestVehicle, rules: TurnRules, solids: readonly Polygon[]): TurnResult {
  const gapRow = rules.design('gap'), gap = gapRow.value, mostRow = rules.town('most') ?? rules.design('reverse.most'), timesRow = rules.town('times') ?? rules.design('reverse.times'), roadRow = rules.town('road'), turnRow = rules.town('turning');
  const truck = task.use === 'waste', name = v.name, none = { path: [], back: [], body: [], wheels: [], tracks: { front: [], rear: [] }, stands: [], vehicle: name, spot: null, clear: null };
  const say = (level: Level, row: LimitRow, text: string, more: Partial<TurnResult> = {}): TurnResult => ({ id: task.id, use: task.use, level, check: planCheck(task.id, task.label, level, row, text), ...none, ...more });
  if (task.skip) return say('ask', gapRow, task.skip);
  if (v.missing.length) return say('ask', gapRow, `${name}: ${askFor(v)}`);
  if (task.room && (v.vehicle.length > task.room.length + 0.25 || v.vehicle.width > task.room.width)) return say('stop', gapRow, `${name}: it is ${n1(v.vehicle.length)} m by ${n1(v.vehicle.width)} m and the space is ${n1(task.room.length)} m by ${n1(task.room.width)} m.`);
  const f = fieldOf({ ...q.site, solids }, task.extra ?? []), speed = rules.design('speed').value / 3.6;
  // Only a collector's rules on reversing are the collector's: other vehicles keep to the property line and the settings of the check.
  const lim: TurnLimits = truck ? { reverse: mostRow.value, times: Math.round(timesRow.value), turning: turnRow?.value !== 0, speed } : { reverse: rules.design('reverse.most').value, times: Math.round(rules.design('reverse.times').value), turning: true, speed };
  const ways = [...task.goals, { kind: 'out' } as const];
  const good = (r: Tried): r is { trip: Trip } => 'trip' in r;

  const finish = (t: Trip, row: LimitRow, level: Level, words: string) => {
    const at = tightest(f, v, t), long = t.reverses.length ? `It reverses ${t.reverses.map((x) => `${n1(x)} m`).join(', then ')}. ` : 'It never reverses. ';
    return say(level, row, `${name}: ${words}${long}${level === 'stop' ? '' : `The least room beside it is about ${n1(Math.max(0, at.clear))} m, ${at.wheels ? 'from its wheels to the curb' : 'from its body to something solid'}.`}`.trim(), { ...drawn(v, t), spot: at.at, clear: at.clear });
  };
  const settle = (t: Trip): TurnResult => {
    const hit = touches(f, v, t, solids, task.extra ?? []);
    if (hit) return finish(t, gapRow, 'stop', hit);
    const at = tightest(f, v, t), risks = [...(at.clear < gap - FINE ? [`Less than the ${n1(gap)} m to keep free. `] : []), ...(truck && t.reverses.length > 1 ? ['More than one reverse in a visit. '] : []), ...(v.standIn ? [`${v.standIn} `] : [])];
    return finish(t, gapRow, risks.length ? 'warn' : 'fine', risks.join(''));
  };
  const first = drive(f, v, ways, lim, gap);
  if (good(first)) return settle(first.trip);
  const tight = drive(f, v, ways, lim, 0);
  if (good(tight)) return settle(tight.trip);
  if (task.use === 'fire') {
    // A fire truck may reverse out of a short dead end.
    const into = drive(f, v, task.goals, lim, 0);
    if (good(into)) {
      const hit = touches(f, v, into.trip, solids, task.extra ?? []);
      if (hit) return finish(into.trip, gapRow, 'stop', hit);
      const p = into.trip.poses, far = p.reduce((s, a, i) => (i ? s + Math.hypot(a.x - p[i - 1]!.x, a.y - p[i - 1]!.y) : 0), 0);
      const risk = tightest(f, v, into.trip).clear < gap - FINE || !!v.standIn;
      return far <= q.deadEnd.value ? finish(into.trip, q.deadEnd, risk ? 'warn' : 'fine', `${v.standIn ? `${v.standIn} ` : ''}It gets in ${n1(far)} m and reverses out: a turnaround is asked for past ${n1(q.deadEnd.value)} m. `) : finish(into.trip, q.deadEnd, 'stop', `it gets in ${n1(far)} m but cannot turn around, and a dead end longer than ${n1(q.deadEnd.value)} m needs a turnaround. `);
    }
  }
  const far: TurnLimits = { reverse: 60, times: 3, turning: true, speed, moves: 200_000 }, longer = drive(f, v, ways, far, 0);
  if (good(longer)) {
    const most = Math.max(...longer.trip.reverses, 0), many = longer.trip.reverses.length;
    if (most > lim.reverse) return finish(longer.trip, truck ? mostRow : rules.design('reverse.most'), 'stop', `it needs to reverse ${n1(most)} m, ${n1(most - lim.reverse)} m more than the ${n1(lim.reverse)} m allowed. `);
    // The longer look found one within the limits after all.
    if (lim.turning && many <= lim.times) return settle(longer.trip);
    if (!lim.turning) return finish(longer.trip, turnRow!, 'stop', 'it needs to turn while reversing, which is not allowed. ');
    return finish(longer.trip, truck ? timesRow : rules.design('reverse.times'), 'stop', `it needs ${many} reverse moves, and ${lim.times} ${lim.times === 1 ? 'is' : 'are'} allowed. `);
  }
  const over = drive(f, v, ways, { ...far, over: true }, 0);
  if (good(over)) {
    const room = roomer(f, v.vehicle);
    const back = over.trip.poses.filter((p, i, a) => i > 0 && (p.x - a[i - 1]!.x) * Math.cos(p.h) + (p.y - a[i - 1]!.y) * Math.sin(p.h) < 0), past = Math.max(0, ...back.map((p) => -room(p).lot));
    return finish(over.trip, roadRow ?? gapRow, 'stop', `it can only leave by reversing over the property line, ${n1(past)} m into the street. `);
  }
  for (const less of SHORT) {
    const squeezed = drive(f, v, ways, { ...far, over: true }, -less);
    if (!good(squeezed)) continue;
    const at = tightest(f, v, squeezed.trip);
    const unsure = 'limit' in longer && longer.limit;
    return say(unsure ? 'ask' : 'stop', gapRow, `${name}: no way was found in the room there is${unsure ? ', but not every way was tried' : ''}. One was found with about ${n1(Math.max(0.1, gap - at.clear))} m more room at the marked place, ${at.wheels ? 'where its wheels leave the pavement' : 'where its body meets something solid'}.${unsure ? ' A traffic engineer should look at it.' : ''}`, { ...drawn(v, squeezed.trip), spot: at.at, clear: at.clear });
  }
  const last = 'last' in tight ? tight.last : null, stuck = 'limit' in tight && tight.limit;
  return say(stuck ? 'ask' : 'stop', gapRow, stuck ? `${name}: no way was found in the moves tried, so this is not settled. A traffic engineer should look at it.` : `${name}: no way was found${'at' in tight && tight.at >= task.goals.length ? ' back out to the street' : ' to its stop'}, even with ${n1(SHORT.at(-1)!)} m less room kept beside it. The marked place is as far as it gets.`, last ? { spot: pt(last.x, last.y) } : {});
}

export function checkTurning(q: TurnQuery, rules: TurnRules): TurnReport {
  const solids = [...q.site.solids, ...(q.snow ?? [])], results = q.tasks.flatMap((t) => { const v = q.vehicles[t.use]; return v ? [testTask(q, t, v, rules, solids)] : []; });
  if (!results.some((r) => r.use === 'waste' && r.level === 'stop')) return { results };
  const row = rules.town('private'), own = 'A private truck still has to fit and must not reverse onto the street.';
  const privately = row ? planCheck('private', 'Private collection', 'ask', row, `${row.text} ${own}`) : planCheck('private', 'Private collection', 'ask', rules.design('reverse.most'), `Not found${q.town ? ` for ${q.town}` : ''}. Ask the municipality. ${own}`);
  return { results, privately };
}

/** The width a turning vehicle takes on a curve of steady radius, measured at the middle of its lane (m). */
export function widthOnCurve(v: TestVehicle, radius: number): number | null {
  const c = v.vehicle, half = c.width / 2;
  // The rear wheels' circle for which the band between the inside of the body and its outside front corner is centred on the lane.
  let lo = half, hi = radius;
  const outer = (r: number) => Math.hypot(r + half, c.wheelbase + c.front);
  for (let i = 0; i < 40; i++) { const r = (lo + hi) / 2; if ((outer(r) + r - half) / 2 > radius) hi = r; else lo = r; }
  return c.wheelbase / Math.tan(c.steer * RAD) > lo ? null : outer(lo) - (lo - half);
}
