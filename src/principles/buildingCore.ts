/**
 * The core of an apartment building (SPEC Phase 17): lifts, exit stairs, the garbage room with its chute, the
 * electrical room and the pipe space, at the size each needs with its walls.
 *
 * A long floor has a stair near each end and a bank of lifts and rooms between them. A tower has one core with a
 * corridor round it, with two stairs wound round each other (a scissor stair) or two separate stairs. A scissor stair
 * is for towers only: on a straight corridor its two doors stand about 7 m apart, under the 9 m the Building Code asks.
 *
 * Sizes are in rulesets/plot-design-defaults/building-core.json, each with its source. Lift shafts are one
 * manufacturer's and room sizes are measured on single projects. No Ontario rule sets the number of lifts. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/building-core.json' with { type: 'json' };
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';
import { pt, type Pt } from '../geometry/index.ts';
import type { Box } from './apartmentForm.ts';
import { ruleRow, type LimitRow } from './limits.ts';

export const CORE_RULES: LoadedRuleset = loadRuleset(data);
export const coreRow = (key: string, rules: LoadedRuleset = CORE_RULES): LimitRow => ruleRow(rules, `design.core.${key}`);
/** The municipality's own row, else the one for anywhere; null where neither was found. */
export const townRow = (key: string, town: string | null | undefined, rules: LoadedRuleset = CORE_RULES): LimitRow | null =>
  town && rules.rules.has(`design.core.${key}.${town}`) ? coreRow(`${key}.${town}`, rules) : rules.rules.has(`design.core.${key}`) ? coreRow(key, rules) : null;
const v = (k: string) => coreRow(k).value;

export type RoomKind = 'lift' | 'stair' | 'scissor' | 'chute' | 'electrical' | 'pipes';
/** The end of a stair its door is on. */
export type StairEnd = 'x0' | 'x1' | 'y0' | 'y1';
export interface CoreRoom { kind: RoomKind; box: Box; door?: StairEnd }
export type StairKind = 'scissor' | 'separate';

/** Lifts for a building: one below six storeys, then at least two, and one for every so many homes. */
export const liftsFor = (storeys: number, homes: number): number => Math.max(storeys >= v('lift.two') ? 2 : 1, storeys >= v('lift.two') ? Math.ceil(homes / v('lift.homes') - 1e-6) : 1);

/** Room a lift takes with its walls (m): a stretcher has to fit past three storeys, and a long way up needs the larger shaft. */
export function liftSize(storeys: number, travel: number): { width: number; depth: number; row: LimitRow } {
  const k = travel > v('lift.travel') ? 'lift.high' : storeys > v('lift.stretcher.storeys') ? 'lift' : 'lift.low';
  return { width: v(`${k}.width`) + v('wall'), depth: v(`${k}.depth`) + v('wall'), row: coreRow(`${k}.width`) };
}

const room = (k: 'chute' | 'electrical' | 'pipes') => ({ kind: k, long: v(`room.${k}.length`) + v('wall'), short: v(`room.${k}.width`) + v('wall') });

/** Lifts and rooms side by side along a corridor, from 0 along it and back from 0. */
export function bankOf(lifts: number, storeys: number, travel: number, chute: 'x0' | 'x1' = 'x0'): { rooms: CoreRoom[]; width: number; depth: number } {
  const l = liftSize(storeys, travel), c = room('chute'), e = room('electrical'), p = room('pipes'), rooms: CoreRoom[] = [];
  let x = 0;
  const put = (kind: RoomKind, w: number, d: number) => rooms.push({ kind, box: { x0: x, x1: x + w, y0: 0, y1: d } });
  put('chute', c.short, c.long); x += c.short;
  for (let i = 0; i < lifts; i++) { put('lift', l.width, l.depth); x += l.width; }
  // Pipes and ducts run up the building in a space with its own access door on the corridor.
  put('pipes', p.short, p.long); x += p.short;
  put('electrical', e.short, e.long); x += e.short;
  // The chute goes at the end nearest the garbage room and the shops below.
  if (chute === 'x1') for (const r of rooms) r.box = { ...r.box, x0: x - r.box.x1, x1: x - r.box.x0 };
  return { rooms, width: x, depth: Math.max(...rooms.map((r) => r.box.y1)) };
}

export interface CorePlan { rooms: CoreRoom[]; length: number; width: number; /** Between the two exit doors, along the corridor (m). */ apart: number }
/** The core of a tower round its middle: stairs along one side, lifts along the other, and the rooms where each side has space. */
export function towerCore(lifts: number, storeys: number, travel: number, stairs: StairKind, corridor: number, stair: { length: number; width: number }): CorePlan {
  const wall = v('wall'), l = liftSize(storeys, travel), scissor = { length: v('stair.scissor.length') + wall, width: v('stair.scissor.width') + wall };
  type Piece = { kind: RoomKind; w: number; d: number };
  const s: Piece = stairs === 'scissor' ? { kind: 'scissor', w: scissor.length, d: scissor.width } : { kind: 'stair', w: stair.length, d: stair.width };
  const a: Piece[] = [s], b: Piece[] = Array.from({ length: lifts }, () => ({ kind: 'lift' as const, w: l.width, d: l.depth })), long = (r: Piece[]) => r.reduce((t, x) => t + x.w, 0), ends = stairs === 'separate' ? s.w : 0;
  // The chute stands beside the lifts, on the side away from the street, over the garbage room.
  for (const k of ['electrical', 'pipes', 'chute'] as const) { const r = room(k); (k !== 'chute' && long(a) + ends <= long(b) ? a : b).push({ kind: k, w: r.long, d: r.short }); }
  if (stairs === 'separate') a.push(s);
  const length = Math.max(long(a), long(b)), da = Math.max(...a.map((x) => x.d)), width = da + Math.max(...b.map((x) => x.d)), rooms: CoreRoom[] = [];
  let x = -length / 2;
  // A stair at each end keeps to its end, whatever is between them.
  a.forEach((r, i) => { if (stairs === 'separate' && i === a.length - 1) x = length / 2 - r.w; rooms.push({ kind: r.kind, box: { x0: x, x1: x + r.w, y0: -width / 2, y1: -width / 2 + r.d }, ...(r.kind === 'stair' ? { door: i ? 'x1' as const : 'x0' as const } : {}) }); x += r.w; });
  x = -length / 2;
  for (const r of b) { rooms.push({ kind: r.kind, box: { x0: x, x1: x + r.w, y0: width / 2 - r.d, y1: width / 2 } }); x += r.w; }
  // One door of a scissor stair is on the end of the core and the other at the far end of its long side.
  return { rooms, length, width, apart: stairs === 'scissor' ? scissor.width / 2 + corridor + scissor.length - v('door') / 2 : length };
}

/** A door from a room or a home onto a corridor: hinge, end of the open leaf, and the other side of the opening. Null where they do not touch. */
export function doorOn(parts: readonly Box[], corridors: readonly Box[], width = v('door')): [Pt, Pt, Pt] | null {
  let best: { long: number; door: [Pt, Pt, Pt] } | null = null;
  for (const b of parts) for (const c of corridors) {
    const x0 = Math.max(b.x0, c.x0), x1 = Math.min(b.x1, c.x1), y0 = Math.max(b.y0, c.y0), y1 = Math.min(b.y1, c.y1);
    if (Math.abs(y0 - y1) < 0.01 && x1 - x0 >= width - 1e-6 && x1 - x0 > (best?.long ?? 0) + 0.01) { const m = (x0 + x1) / 2 - width / 2, into = b.y1 <= y0 + 0.01 ? -1 : 1; best = { long: x1 - x0, door: [pt(m, y0), pt(m, y0 + into * width), pt(m + width, y0)] }; }
    if (Math.abs(x0 - x1) < 0.01 && y1 - y0 >= width - 1e-6 && y1 - y0 > (best?.long ?? 0) + 0.01) { const m = (y0 + y1) / 2 - width / 2, into = b.x1 <= x0 + 0.01 ? -1 : 1; best = { long: y1 - y0, door: [pt(x0, m), pt(x0 + into * width, m), pt(x0, m + width)] }; }
  }
  return best && (best as { door: [Pt, Pt, Pt] }).door;
}

/** What a stair looks like from above: the treads of each flight, what stands between the flights (an open well or a wall), and each line of travel, going up. */
export interface StairSymbol { treads: [Pt, Pt][]; middle: Pt[]; wall: boolean; travel: Pt[][]; /** Doors from the corridor: hinge, end of the open leaf, and the other side of the opening. */ doors: [Pt, Pt, Pt][]; /** Across one flight (m). */ flight: number }
/** A line of travel starts this far back on the landing, and the open well between two flights is this wide (m). */
const TAIL = 0.3, WELL = 0.16;
/** From a door to the corner of the stair (m). */
const NIB = 0.2;
/** Width of a stair door, and its distance from the corner of the stair (m). */
export const stairDoor = () => ({ door: v('door'), nib: NIB });
/**
 * An exit stair in plan. A conventional stair turns back: two flights with a well between them, and one line of travel
 * that turns on the half landing. Its one door on each floor is at the floor landing. A scissor stair is two straight flights with a wall between them, each its own exit,
 * climbing opposite ways. The landing at each end has a door of its own, one on the end and one on the long side.
 */
export function stairSymbol(b: Box, kind: 'stair' | 'scissor', door: StairEnd, storey: number): StairSymbol {
  const alongX = b.x1 - b.x0 > b.y1 - b.y0, long = alongX ? b.x1 - b.x0 : b.y1 - b.y0, wide = alongX ? b.y1 - b.y0 : b.x1 - b.x0, back = door === 'x1' || door === 'y1';
  /** `t` runs from the door to the far end and `s` across. */
  const at = (t: number, s: number): Pt => { const u = back ? long - t : t; return alongX ? pt(b.x0 + u, b.y0 + s) : pt(b.x0 + s, b.y0 + u); };
  const cross = kind === 'scissor', risers = Math.ceil(storey / v('stair.riser') - 1e-6), n = (cross ? risers : Math.ceil(risers / 2)) - 1, run = Math.min(n * v('stair.tread'), long * 0.8), far = cross ? (long - run) / 2 : Math.min(wide / 2, long - run), t0 = long - far - run, t1 = long - far, half = wide / 2, gap = cross ? 0 : WELL / 2, d = v('door'), side = wide - NIB, end = long - NIB;
  return {
    treads: Array.from({ length: n + 1 }, (_, i) => t0 + (i * run) / n).flatMap((t): [Pt, Pt][] => [[at(t, 0), at(t, half - gap)], [at(t, half + gap), at(t, wide)]]),
    middle: cross ? [at(t0, half), at(t1, half)] : [at(t0, half - gap), at(t1, half - gap), at(t1, half + gap), at(t0, half + gap), at(t0, half - gap)],
    wall: cross,
    travel: cross ? [[at(t0 - TAIL, half / 2), at(t1, half / 2)], [at(t1 + TAIL, half * 1.5), at(t0, half * 1.5)]] : [[at(t0 - TAIL, half / 2), at(t1 + far / 2, half / 2), at(t1 + far / 2, half * 1.5), at(t0, half * 1.5)]],
    doors: [[at(0, side), at(d, side), at(0, side - d)], ...(cross ? [[at(end, 0), at(end, d), at(end - d, 0)] as [Pt, Pt, Pt]] : [])],
    flight: half,
  };
}
