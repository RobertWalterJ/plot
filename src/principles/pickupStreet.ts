/**
 * Pickup and drop-off on the street in front of an apartment building (SPEC Phase 17): a lay-by cut into the boulevard
 * near the principal entrance, with the accessible aisle level with it and the sidewalk carried round behind.
 *
 * The vehicle keeps to the right, so the block is on its right all along. A lay-by never goes on an arterial, and keeps
 * clear of corners, the block's own driveways, loading and collection. Pure functions.
 */
import { difference, intersection, pointInPolygon, polygon, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { BesideStreet } from './mainStreet.ts';
import { limitRow, CHECK_RULES } from './apartmentFloor.ts';
import { laybyOf, type AisleSize, type PickupPlace, type PickupRules } from './pickup.ts';

export interface StreetInput {
  rules: PickupRules; block: Polygon; streets: readonly BesideStreet[]; size: AisleSize;
  /** Doors on a street that lead to the homes. */
  doors: readonly { at: Pt; out: Pt }[];
  buildings: readonly Polygon[];
  /** Pavement of the block, loading, collection and anything else that meets the street. */
  clear: readonly Polygon[];
  /** Width of the walk behind the aisle (m). */
  walk: number;
  /** The person asked for the street, so one whose class is not known may take it. */
  asked?: boolean;
}
/** Why no street takes the lay-by, in the words shown. */
export type StreetAnswer = { place: PickupPlace } | { why: string };

/** Lay-bys are tried this far apart along a street (m), and a street may bend this much over the length of one. */
const STEP = 1, BEND = 0.5;
/** Land narrower than this is a lane, with no boulevard to cut into (m). */
const LANE = 12;
/** How far past the curb the paving is drawn, so it meets a pavement that stands a little farther out (m). */
const PAST = 2;
/** A door faces a street where it looks within about 45 degrees of it. */
const FACES = Math.SQRT1_2;

const gone = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const off = (p: Pt, line: readonly Pt[]) => { let d = Infinity; for (let i = 0; i + 1 < line.length; i++) { const a = line[i]!, b = line[i + 1]!, x = b.x - a.x, y = b.y - a.y, f = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1))); d = Math.min(d, Math.hypot(p.x - a.x - f * x, p.y - a.y - f * y)); } return d; };
/** Two streets that run on into each other, end to end, are one street for the distance to a corner. */
function runsOn(a: readonly Pt[], b: readonly Pt[]): boolean {
  const ends = (l: readonly Pt[]) => [[l[0]!, l[1]!], [l[l.length - 1]!, l[l.length - 2]!]] as const;
  return ends(a).some(([p, q]) => ends(b).some(([r, s]) => gone(p, r) < 0.05 && ((q.x - p.x) * (s.x - r.x) + (q.y - p.y) * (s.y - r.y)) / (gone(p, q) * gone(r, s) || 1) < -0.94));
}

/** The lay-by nearest the principal entrance on a street that may take one, or why there is none. */
export function placeOnStreet(q: StreetInput): StreetAnswer {
  const at = (k: string) => limitRow(q.rules.rules ?? CHECK_RULES, k).value, lay = laybyOf(q.rules), long = lay.into + lay.stop + lay.out, corner = at('layby.corner'), apart = at('layby.driveway'), reach = at('zone.door');
  const o = q.block.outer, near = q.streets.filter((s) => s.points.length > 1 && s.width >= LANE && o.some((a, i) => { const b = o[(i + 1) % o.length]!; return gone(a, b) > 1 && off(pt((a.x + b.x) / 2, (a.y + b.y) / 2), s.points) < s.width / 2 + 1.5; }));
  const open = near.filter((s) => s.curb && !s.curb.arterial && (s.curb.arterial === false || q.asked));
  if (!open.length) return { why: near.some((s) => s.curb?.arterial) ? 'The street in front is an arterial.' : 'The class of the street in front is not known.' };
  interface Spot { cost: number; a: Pt; d: Pt; r: Pt; y0: number; s: BesideStreet }
  const spots: Spot[] = [];
  let deep = false, faced = false;
  for (const s of open) {
    const p = s.points, along = [0];
    for (let i = 1; i < p.length; i++) along.push(along[i - 1]! + gone(p[i - 1]!, p[i]!));
    const place = (t: number) => { let i = 0; while (i + 2 < p.length && along[i + 1]! < t) i++; const f = (t - along[i]!) / (along[i + 1]! - along[i]! || 1); return pt(p[i]!.x + (p[i + 1]!.x - p[i]!.x) * f, p[i]!.y + (p[i + 1]!.y - p[i]!.y) * f); };
    const others = q.streets.filter((x) => x !== s && x.width >= LANE && x.points.length > 1 && !runsOn(s.points, x.points));
    for (let t = 0; t + long <= along[along.length - 1]!; t += STEP) for (const ahead of [true, false]) {
      const e0 = place(t), e1 = place(t + long), a0 = ahead ? e0 : e1, b0 = ahead ? e1 : e0, l = gone(a0, b0), d = pt((b0.x - a0.x) / l, (b0.y - a0.y) / l), r = pt(d.y, -d.x);
      if (l < long - 0.2) continue;
      const on = (x: number, y: number) => pt(a0.x + d.x * x + r.x * y, a0.y + d.y * x + r.y * y), half = s.width / 2;
      if (!pointInPolygon(on(long / 2, half + 1.2), q.block)) continue;
      let bend = 0;
      p.forEach((v, i) => { if (along[i]! <= t || along[i]! >= t + long) return; const b = (v.x - a0.x) * r.x + (v.y - a0.y) * r.y; if (Math.abs(b) > Math.abs(bend)) bend = b; });
      if (Math.abs(bend) > BEND || ![0.5, long - 0.5].every((x) => pointInPolygon(on(x, half + 1.2), q.block))) continue;
      const y0 = half + bend, inner = -s.curb!.boulevard + lay.wide, back = inner + q.size.width + q.walk, local = (v: Pt) => ({ x: (v.x - a0.x) * d.x + (v.y - a0.y) * d.y, y: (v.x - a0.x) * r.x + (v.y - a0.y) * r.y - y0 });
      const doors = q.doors.filter((g) => -(g.out.x * r.x + g.out.y * r.y) > FACES).map((g) => local(g.at)), cx = lay.into + lay.stop / 2;
      if (!doors.length) continue;
      faced = true;
      const walk = Math.min(...doors.map((g) => Math.abs(g.x - cx) + Math.abs(g.y - (inner + q.size.width))));
      if (walk > reach) continue;
      if (doors.every((g) => g.y < back - 1e-6)) { deep = true; continue; }
      if ([on(0, half), on(long, half), on(long / 2, half)].some((v) => others.some((x) => off(v, x.points) < x.width / 2 + corner))) continue;
      spots.push({ cost: walk, a: on(0, y0), d, r, y0, s });
    }
  }
  if (!spots.length) return { why: deep ? 'The boulevard and front yard are too shallow for a lay-by, a level aisle and a walk behind it.' : faced ? 'No stretch of the street near the principal entrance is long enough and clear of corners.' : 'No principal entrance faces a street that may take one.' };
  for (const c of spots.sort((a, b) => a.cost - b.cost)) {
    const g = (l: readonly (readonly [number, number])[]) => polygon(l.map(([x, y]) => pt(c.a.x + c.d.x * x + c.r.x * y, c.a.y + c.d.y * x + c.r.y * y))), box = (x0: number, x1: number, y0: number, y1: number) => g([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    const curb = -c.s.curb!.boulevard, inner = curb + lay.wide, behind = inner + q.size.width, back = behind + q.walk, s0 = lay.into, s1 = s0 + lay.stop, m = s0 + (lay.stop - q.size.length) / 2, far = s1 + lay.cut, slope = inner - (lay.wide * lay.cut) / lay.out;
    const aisle = box(m, m + q.size.length, inner, behind), pave = g([[0, curb - PAST], [0, curb], [s0, inner], [s1, inner], [long, curb], [long, curb - PAST]]), yard = box(m - q.walk, far, 0, Math.max(back, 0.01));
    if (totalArea(intersection([box(-apart, long + apart, -0.3, 0.6), yard], q.clear)) > 0.01 || totalArea(intersection([yard], q.buildings)) > 0.01) continue;
    const detour = difference([box(m - q.walk, far, slope, back)], [aisle, pave]), door = box(m + q.size.length / 2 - 1, m + q.size.length / 2 + 1, behind, behind + 1.2), mid = (curb + inner) / 2, p1 = (x: number, y: number) => pt(c.a.x + c.d.x * x + c.r.x * y, c.a.y + c.d.y * x + c.r.y * y);
    return { place: { gone: [], taken: [], plan: {
      layby: g([[0, curb], [s0, inner], [s1, inner], [long, curb]]), from: p1(s0, mid), to: p1(s1, mid), landing: intersection(detour, [q.block]),
      cut: g([[s1, inner], [far, slope], [far, slope + 1.2], [s1, inner + 1.2]]), cost: 0, vehicle: box(s0, s1, curb, inner), aisle, ramp: door, spaces: [], walk: c.cost, at: p1((s0 + s1) / 2, mid),
      street: { pave, walk: difference(detour, [q.block]) },
    } } };
  }
  return { why: 'Driveways, loading or buildings leave no clear stretch of street near the principal entrance.' };
}
