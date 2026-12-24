/**
 * The ramp down to an underground garage: straight, a quarter turn, a half turn or a full circle (SPEC Phase 17).
 *
 * A ramp is a centre line of straight and curved legs, widened to its lanes. The slope is gentler at the top and bottom.
 * On a curve it is measured along the middle of the inside lane, which is shorter than the centre line and so steeper.
 * The ramp is open to the sky until there is headroom under a roof. A full circle comes back under its own start.
 *
 * Every figure comes from the municipality chosen or rulesets/plot-design-defaults/underground-parking.json.
 */
import data from '../../rulesets/plot-design-defaults/underground-parking.json' with { type: 'json' };
import { polygon, polygonArea, pt, union, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { planCheck, ruleRow, type Level, type PlanCheck } from './limits.ts';

export const GARAGE_DEFAULTS: LoadedRuleset = loadRuleset(data);
const KEYS = ['uplift', 'space', 'cost.low', 'cost.high', 'levels', 'level', 'clear', 'roof', 'soil', 'depth.least', 'setback.street', 'setback.line', 'ramp.width', 'ramp.wall', 'ramp.slope', 'ramp.unheated', 'ramp.transition', 'ramp.transitionSlope', 'ramp.transitionLeast', 'landing', 'landing.slope', 'corner', 'curve.radius', 'curve.radiusStop', 'curve.inside', 'curve.outside', 'curve.median', 'curve.slope', 'curve.slopeGood', 'curve.levels'] as const;
export const RAMP_SHAPES = ['straight', 'quarter', 'half', 'circle'] as const;
export type RampShape = (typeof RAMP_SHAPES)[number];
export const RAMP_NAMES: Record<RampShape, string> = { straight: 'Straight', quarter: 'Quarter turn', half: 'Half turn', circle: 'Circular' };
export type GarageParams = Record<(typeof KEYS)[number], number> & {
  /** The shape the person asked for. */
  shape?: RampShape;
  /** The municipality's own rows, for whose figure each one is. */
  town?: LoadedRuleset | null;
};
export const garageParams = (town: LoadedRuleset | null = null, shape?: RampShape): GarageParams => ({
  ...(Object.fromEntries(KEYS.map((k) => [k, (town?.rules.get(`garage.${k}`) ?? GARAGE_DEFAULTS.rules.get(`garage.${k}`))!.rule.value!])) as Record<(typeof KEYS)[number], number>),
  ...(town ? { town } : {}), ...(shape ? { shape } : {}),
});

export interface Ramp {
  shape: RampShape;
  /** The part open to the sky, side walls included, and the part under cover. */
  open: Polygon; covered: Polygon;
  /** The near-level drive from the street, where the ramp starts on one. */
  drive: Polygon | null;
  /** Middle of the top of the ramp, and the way down there. */
  at: Pt; down: Pt;
  /** Centre line from top to bottom, and how far along it the ramp is open (m). */
  line: Pt[]; openTo: number;
  /** Length along the centre line (m), clear width of a straight leg (m) and steepest slope along the centre line (%). */
  length: number; width: number; slope: number;
  /** The curve: centre line radius, width of the inside and outside lanes (m), and slope along the centre and the inside lane (%). */
  curve?: { radius: number; inside: number; outside: number; slope: number; insideSlope: number };
  /** Each stretch of one slope from the top down: where it starts and ends along the centre line (m), and its slope (%). */
  grades: { from: number; to: number; slope: number }[];
  /** How far the bottom is below the top (m). */
  depth: number;
}

/** Floor of the first level below the ground (m). */
export const firstLevel = (p: GarageParams): number => p.soil + p.roof + p.clear;
const ends = (p: GarageParams) => ({ s: p['ramp.slope'] / 100, t: Math.min(p['ramp.transitionSlope'], p['ramp.slope']) / 100, T: p['ramp.transition'] });

/** A leg of a ramp: its length along the centre line, its slope, and how far it turns (radians). */
export interface Leg { length: number; slope: number; turn: number }
const TURN: Record<RampShape, number> = { straight: 0, quarter: Math.PI / 2, half: Math.PI, circle: 2 * Math.PI };
/** Radius of the middle of the inside lane (m). */
const insideRadius = (p: GarageParams) => p['curve.radius'] - (p['curve.median'] + p['curve.inside']) / 2;

/**
 * The legs of a ramp down to a depth, with the inside lane of a curve no steeper than `inside` percent. `before` is the
 * share of the straight run that comes before the curve. Null where the shape does not suit the depth.
 */
export function rampLegs(p: GarageParams, depth: number, shape: RampShape, inside = p['curve.slope'], before = 0): Leg[] | null {
  const { s, t, T } = ends(p), rest = depth - 2 * T * t, end: Leg = { length: T, slope: t, turn: 0 };
  if (shape === 'straight') return rest <= 0 ? [{ length: depth / t, slope: t, turn: 0 }] : [end, { length: rest / s, slope: s, turn: 0 }, end];
  if (rest <= 0) return null;
  const R = p['curve.radius'], round = TURN[shape] * R, drop = Math.min(rest, round * Math.min(s, ((inside / 100) * insideRadius(p)) / R)), run = (rest - drop) / s;
  // A full circle passes under its own start, so it has to drop a whole storey on the way round.
  if (shape === 'circle' && drop < p.clear + p.roof) return null;
  return [end, { length: run * before, slope: s, turn: 0 }, { length: round, slope: drop / round, turn: TURN[shape] }, { length: run * (1 - before), slope: s, turn: 0 }, end].filter((l) => l.length > 1e-6);
}
/** Ramp length to a depth along the centre line, with the gentler slope at each end (m). */
export const rampLength = (p: GarageParams, depth: number, shape: RampShape = 'straight'): number => (rampLegs(p, depth, shape) ?? []).reduce((a, l) => a + l.length, 0);
/** How far down some legs there is headroom under a roof (m). */
function openTo(p: GarageParams, legs: readonly Leg[]): number {
  let need = p.clear + p.roof, along = 0;
  for (const l of legs) { if (need <= l.length * l.slope) return along + need / l.slope; need -= l.length * l.slope; along += l.length; }
  return along;
}
/** How far down a straight ramp there is headroom under a roof (m). */
export const openLength = (p: GarageParams): number => openTo(p, rampLegs(p, firstLevel(p), 'straight')!);

/** How finely a curve is drawn (radians), and how far the covered part runs into the garage (m). */
const FINE = Math.PI / 36, INTO = 1;

/** A ramp drawn from the origin along x, ready to be set down at a place. */
export interface RampShapeAt extends Pick<Ramp, 'shape' | 'open' | 'covered' | 'line' | 'openTo' | 'length' | 'width' | 'slope' | 'curve' | 'grades' | 'depth'> {
  /** Points well inside each part: a place that does not hold them is passed over before the full test. */
  probeOpen: Pt[]; probeCovered: Pt[];
}

/** Draw some legs as one ramp, turning left (1) or right (-1). */
export function drawRamp(p: GarageParams, shape: RampShape, legs: readonly Leg[], hand: 1 | -1): RampShapeAt {
  const R = p['curve.radius'], length = legs.reduce((a, l) => a + l.length, 0), sky = openTo(p, legs), wall = p['ramp.wall'], half = p['ramp.width'] / 2;
  const starts = legs.map((_, i) => legs.slice(0, i).reduce((a, l) => a + l.length, 0)), k = legs.findIndex((l) => l.turn > 0), bend = k < 0 ? null : { from: starts[k]!, to: starts[k]! + legs[k]!.length };
  /** Where the centre line is, and which way it runs, some way down. */
  const on = (d: number): { x: number; y: number; a: number } => {
    let x = 0, y = 0, a = 0;
    for (const [i, l] of legs.entries()) {
      const go = i === legs.length - 1 ? d - starts[i]! : Math.min(l.length, d - starts[i]!);
      if (go <= 0) break;
      if (l.turn) { const b = a + (hand * go) / R; x += hand * R * (Math.sin(b) - Math.sin(a)); y += hand * R * (Math.cos(a) - Math.cos(b)); a = b; } else { x += Math.cos(a) * go; y += Math.sin(a) * go; }
    }
    return { x, y, a };
  };
  // Straight legs widen to the lanes of the curve over the length of an end.
  const wide = (d: number, at: number) => { if (!bend) return half; const off = Math.max(bend.from - d, d - bend.to, 0); return half + (at - half) * Math.max(0, 1 - off / p['ramp.transition']); };
  const edges = (d: number) => ({ inside: wide(d, p['curve.inside'] + p['curve.median'] / 2) + wall, outside: wide(d, p['curve.outside'] + p['curve.median'] / 2) + wall });
  const stops = [0, sky, length, length + INTO, ...starts, ...(bend ? [bend.from - p['ramp.transition'], bend.to + p['ramp.transition'], ...Array.from({ length: Math.ceil(legs[k]!.turn / FINE) }, (_, i) => bend.from + ((i + 1) * legs[k]!.length) / Math.ceil(legs[k]!.turn / FINE))] : [])].sort((a, b) => a - b).filter((d, i, all) => d >= 0 && (!i || d - all[i - 1]! > 1e-6));
  const side = (d: number, off: number) => { const c = on(d); return pt(c.x - Math.sin(c.a) * off, c.y + Math.cos(c.a) * off); };
  const between = (a: number, b: number) => stops.filter((d) => d > a - 1e-6 && d < b + 1e-6);
  const band = (a: number, b: number) => { const s = between(a, b); return polygon([...s.map((d) => side(d, -hand * edges(d).outside)), ...[...s].reverse().map((d) => side(d, hand * edges(d).inside))]); };
  const probe = (a: number, b: number) => between(a, b).flatMap((d) => { const e = edges(d), q = Math.min(Math.max(d, a + 0.05), b - 0.05); return [side(q, 0), side(q, hand * (e.inside - 0.05)), side(q, -hand * (e.outside - 0.05))]; });
  let open = band(0, sky);
  if (shape === 'circle') {
    // The middle of the circle is part of the opening, not a yard no one can reach.
    const c = on(bend!.from), mid = pt(c.x - Math.sin(c.a) * hand * R, c.y + Math.cos(c.a) * hand * R), r = R - edges(bend!.from).inside + 0.05;
    open = union([open, polygon(Array.from({ length: 72 }, (_, i) => pt(mid.x + r * Math.cos(i * FINE), mid.y + r * Math.sin(i * FINE))))]).sort((a, b) => polygonArea(b) - polygonArea(a))[0]!;
  }
  const curve = k < 0 ? undefined : { radius: R, inside: p['curve.inside'], outside: p['curve.outside'], slope: 100 * legs[k]!.slope, insideSlope: (100 * legs[k]!.slope * R) / insideRadius(p) };
  return {
    shape, open, covered: band(sky, length + INTO), line: between(0, length).map((d) => side(d, 0)), openTo: sky, length, width: p['ramp.width'], slope: 100 * Math.max(...legs.map((l) => l.slope)), ...(curve ? { curve } : {}),
    grades: legs.map((l, i) => ({ from: starts[i]!, to: starts[i]! + l.length, slope: 100 * l.slope })).reduce<Ramp['grades']>((all, g) => { const last = all.at(-1); if (last && Math.abs(last.slope - g.slope) < 0.05) last.to = g.to; else all.push(g); return all; }, []),
    depth: legs.reduce((a, l) => a + l.length * l.slope, 0),
    probeOpen: probe(0, sky), probeCovered: probe(sky, length + INTO),
  };
}

/** The part of a line between two distances along it. */
function along(line: readonly Pt[], from: number, to: number): Pt[] {
  const out: Pt[] = [];
  let at = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.y - a.y), cut = (d: number) => pt(a.x + ((b.x - a.x) * (d - at)) / l, a.y + ((b.y - a.y) * (d - at)) / l);
    if (from >= at && from < at + l) out.push(cut(from));
    if (at + l > from && at + l < to) out.push(b);
    if (to >= at && to < at + l) out.push(cut(to));
    at += l;
  }
  return out;
}
/** A line moved over to its left (m). */
function beside(line: readonly Pt[], off: number): Pt[] {
  return line.map((q, i) => { const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return pt(q.x - ((b.y - a.y) / l) * off, q.y + ((b.x - a.x) / l) * off); });
}
const longOf = (line: readonly Pt[]) => line.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - line[i]!.x, q.y - line[i]!.y), 0);

/** One lane of a ramp: the arrow the way it is driven, and the word at its tail. */
export interface RampLane { line: Pt[]; head: [Pt, Pt]; word: 'DN' | 'UP'; at: Pt }
/** What a drawing of a two-way ramp shows on its open part: the centre line between the lanes, and an arrow in each. */
export interface RampMarks { centre: Pt[]; lanes: [RampLane, RampLane]; middle: Pt }
/** Drawing sizes: the tail and tip of an arrow as shares of the open part, and its head (m). */
const TAIL = 0.2, TIP = 0.88, HEAD = 1.4, WING = 0.6;
/** The marks on a ramp, for the plan and the sheets alike. Cars keep right, so the lane down is on the right going down. */
export function rampMarks(r: Pick<Ramp, 'line' | 'openTo' | 'width'>): RampMarks {
  const centre = along(r.line, 0, r.openTo);
  const lane = (off: number, word: 'DN' | 'UP'): RampLane => {
    const side = beside(centre, off), whole = word === 'DN' ? side : [...side].reverse(), l = longOf(whole), line = along(whole, l * TAIL, l * TIP), tip = line.at(-1)!, back = [...line].reverse().find((q) => Math.hypot(q.x - tip.x, q.y - tip.y) > 0.5) ?? line[0]!, d = Math.hypot(tip.x - back.x, tip.y - back.y) || 1, u = pt((tip.x - back.x) / d, (tip.y - back.y) / d);
    const wing = (k: number) => pt(tip.x - u.x * HEAD - u.y * k, tip.y - u.y * HEAD + u.x * k);
    return { line, head: [wing(WING), wing(-WING)], word, at: along(whole, (l * TAIL) / 2, l)[0]! };
  };
  return { centre, lanes: [lane(-r.width / 4, 'DN'), lane(r.width / 4, 'UP')], middle: along(r.line, r.openTo / 2, r.openTo)[0]! };
}
/** The slope of each stretch from the top down, as written on a drawing. */
export const rampGrades = (r: Pick<Ramp, 'grades'>): string => r.grades.map((g) => `${g.slope.toFixed(0)}%`).join(', ');
/** What is written beside a ramp on a sheet: its width, slopes and curve, and how far it drops. */
export const rampNotes = (r: Pick<Ramp, 'grades' | 'width' | 'curve' | 'depth'>): string[] => [
  'GARAGE RAMP, TWO-WAY', `${r.width.toFixed(2)} CLEAR, SLOPE ${rampGrades(r)}`, ...(r.curve ? [`CURVE R ${r.curve.radius.toFixed(2)}, LANES ${r.curve.inside.toFixed(2)} AND ${r.curve.outside.toFixed(2)}`] : []), `BOTTOM ${r.depth.toFixed(2)} BELOW TOP`,
];

const n1 = (v: number) => v.toFixed(1);
/** What a ramp is held against, with whose figure each one is. */
export function rampChecks(r: Ramp, p: GarageParams): PlanCheck[] {
  const own = p.town ?? null, row = (k: string) => ruleRow(own?.rules.has(`garage.${k}`) ? own : GARAGE_DEFAULTS, `garage.${k}`), out: PlanCheck[] = [];
  const add = (item: string, label: string, level: Level, key: string, text: string) => out.push(planCheck(item, label, level, row(key), text));
  if (p.shape && p.shape !== r.shape) add('shape', 'Ramp shape', 'warn', 'curve.levels', `There is no room for the ${RAMP_NAMES[p.shape].toLowerCase()} ramp you chose, so a ${RAMP_NAMES[r.shape].toLowerCase()} ramp is drawn.`);
  const c = r.curve;
  if (c) {
    const place = own?.rulesets[0]?.jurisdiction.split(',')[0], known = !place || own!.rules.has('garage.curve.radius') || row('curve.radius').source.includes(place);
    add('radius', 'Radius of the curve', c.radius < p['curve.radiusStop'] ? 'stop' : c.radius < p['curve.radius'] - 1e-6 ? 'warn' : 'fine', 'curve.radius', `The centre line has a radius of ${c.radius.toFixed(2)} m; ${p['curve.radius'].toFixed(2)} m is the least for two-way traffic.${known ? '' : ` Size for ${place}: not found.`}`);
    add('lanes', 'Lanes on the curve', c.inside < p['curve.inside'] - 1e-6 || c.outside < p['curve.outside'] - 1e-6 ? 'warn' : 'fine', 'curve.inside', `The inside lane is ${n1(c.inside)} m wide and the outside lane ${n1(c.outside)} m${p['curve.median'] ? `, with a ${n1(p['curve.median'])} m median` : ''}.${known ? '' : ` Size for ${place}: not found.`}`);
    const steep = c.insideSlope > p['curve.slope'] + 1e-6, some = c.insideSlope > p['curve.slopeGood'] + 1e-6;
    add('inside', 'Slope of the inside lane', steep ? 'stop' : some ? 'warn' : 'fine', steep || !some ? 'curve.slope' : 'curve.slopeGood', `${n1(c.insideSlope)}% along the middle of the inside lane and ${n1(c.slope)}% along the centre line. The inside lane is shorter, so it is steeper.`);
  }
  add('slope', 'Steepest slope', r.slope > p['ramp.slope'] + 1e-6 ? 'stop' : 'fine', 'ramp.slope', `${n1(r.slope)}% along the centre line; ${n1(p['ramp.slope'])}% is the most.`);
  if (Math.max(r.slope, c?.insideSlope ?? 0) > p['ramp.unheated'] + 1e-6) add('heat', 'Heating', 'ask', 'ramp.unheated', `The open part has to be heated: a ramp without heating may be ${n1(p['ramp.unheated'])}% at most.`);
  const least = p.town?.rules.has('garage.ramp.transition') ? 'ramp.transition' : 'ramp.transitionLeast', T = p['ramp.transition'];
  add('transition', 'Gentler slope at each end', T <= 0 ? 'stop' : T < p[least] - 1e-6 ? 'warn' : 'fine', least, `${T.toFixed(2)} m at ${n1(p['ramp.transitionSlope'])}% at the top and bottom.`);
  add('clear', 'Clear height', 'fine', 'clear', `${n1(p.clear)} m under the roof of the garage.`);
  if (r.drive) add('landing', 'Drive from the street', 'ask', 'landing.slope', `The first ${p.landing.toFixed(2)} m may slope ${n1(p['landing.slope'])}% at most. Confirm it when the grades are set.`);
  add('turning', 'Turning path and sight line', 'ask', c ? 'curve.radius' : 'ramp.width', `The turn in at the top, the turn out at the bottom${c ? ', two cars passing on the curve' : ''} and the view at each end are not tested here. Vehicle turning, lower on this card, drives a car to the top of the ramp and checks cars passing on a curve. The view and the turn at the bottom need a traffic engineer.`);
  return out;
}
