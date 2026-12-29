/**
 * Whether people can get to the places a plan has (SPEC 25.5): each park, school, shops or mixed-use block, read along the
 * network and not across the land between. On foot and by vehicle are two networks, as a walkway carries no cars and a
 * closure may stop one and not the other. A route that needs land or an access somebody else has still to confirm is
 * given apart from one that does not, and stays that way until the person confirms it.
 *
 * Distances and routes only: not a forecast of how many people walk or drive.
 */
import { intersection, bufferLine, pointInPolygon, polygon, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { linesFor, type Home, type MoveLine } from '../principles/movement.ts';
import { buildGraph, distancesFrom, distanceTo, snapToGraph, type NetLine } from '../principles/network.ts';
import { BLOCK_LABELS } from './brief.ts';
import type { Doc } from './docmodel.ts';
import { isKept, standingOf } from './kept.ts';
import { networksOf } from './movementOf.ts';
import type { FabricResult } from './subdivide.ts';

export interface Reach {
  /** Homes with a route, and those with none. */
  homes: number; cut: number; cutIds: string[];
  /** Homes with a route only by way of something not confirmed. */
  waiting: number;
  /** The mean route and the longest (m). */
  mean: number | null; most: number | null;
  /** Homes nearer than the walk in a straight line, whose route is longer than it. */
  past: number;
  /** No line of this network touches the place. */
  apart: boolean;
}
export interface Destination { id: string; label: string; at: Pt; walk: Reach; drive: Reach }
type ReachDoc = Pick<Doc, 'streets' | 'accessPoints' | 'openSpace'>;
type ReachFabric = Parameters<typeof networksOf>[2] & Pick<FabricResult, 'remnants'>;

const PLACES: readonly string[] = ['park', 'school', 'commercial', 'mixed_use', 'civic'];
/** Drawing tolerances: how far apart the edge of a place is sampled (m), how near a walkway comes to it to reach it (m), and the length of a line on land before it counts as crossing it (m). */
const EVERY = 8, MEETS = 1.5, CROSSED = 2;

/** Points round a piece of land, its corners and places between. */
const round = (p: Polygon): Pt[] => p.outer.flatMap((a, i) => { const b = p.outer[(i + 1) % p.outer.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / EVERY)); return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })); });

/** Lines that run over land kept clear by somebody else's rule, or still to be studied: whether they may is not Plot's to say. */
export function waitingLines(doc: Pick<Doc, 'openSpace'>, lines: readonly NetLine[]): ReadonlySet<string> {
  const land = doc.openSpace.filter((o) => isKept(o) && standingOf(o) !== 'chosen').map((o) => polygon([...o.ring]));
  return new Set(land.length ? lines.filter((l) => l.points.length > 1 && totalArea(intersection(bufferLine(l.points, 0.5), land)) > CROSSED).map((l) => l.id) : []);
}

function reachOf(lines: readonly NetLine[], widths: ReadonlyMap<string, number>, homes: readonly Home[], places: readonly Polygon[], waiting: ReadonlySet<string>, walk: number | null): Reach[] {
  const read = (own: readonly NetLine[]) => {
    const g = buildGraph(own), on = homes.map((h) => snapToGraph(g, h.at));
    return places.map((p) => {
      const doors = round(p).flatMap((q) => { const s = snapToGraph(g, q); return s && s.offset <= (widths.get(g.edges[s.edge]!.line) ?? 0) / 2 + MEETS ? [s] : []; });
      // Doors at the same place, as at a corner, are read once.
      const kept = doors.reduce<typeof doors>((k, s) => (k.some((x) => Math.hypot(x.at.x - s.at.x, x.at.y - s.at.y) < EVERY) ? k : [...k, s]), []), from = kept.map((s) => ({ s, d: distancesFrom(g, s) }));
      return { apart: !from.length, d: on.map((s) => (s ? Math.min(Infinity, ...from.map((f) => distanceTo(g, f.d, s, f.s))) : Infinity)) };
    });
  };
  const all = read(lines), sure = waiting.size ? read(lines.filter((l) => !waiting.has(l.id))) : all;
  return places.map((p, i) => {
    const a = all[i]!, b = sure[i]!, edge = walk === null ? [] : round(p);
    let units = 0, sum = 0, most = 0, cut = 0, wait = 0, past = 0; const cutIds: string[] = [];
    homes.forEach((h, k) => {
      if (!Number.isFinite(a.d[k]!)) { cut += h.units; cutIds.push(h.id); return; }
      units += h.units; sum += h.units * a.d[k]!; most = Math.max(most, a.d[k]!);
      if (!Number.isFinite(b.d[k]!)) wait += h.units;
      if (walk !== null && a.d[k]! > walk && (pointInPolygon(h.at, p) || edge.some((q) => Math.hypot(q.x - h.at.x, q.y - h.at.y) <= walk))) past += h.units;
    });
    return { homes: units, cut, cutIds, waiting: wait, mean: units ? sum / units : null, most: units ? most : null, past, apart: a.apart };
  });
}

/** The places of a plan and how its homes reach them. `walk`: the walk the plan is measured by (m). */
export function destinationsOf(doc: ReachDoc, roads: Pick<RoadResult, 'roads'>, fabric: ReachFabric, walk: number | null): Destination[] {
  const { streets, lanes, paths, homes } = networksOf(doc, roads, fabric);
  const blocks = (fabric.placed ?? []).filter((b) => PLACES.includes(b.use)).map((b) => ({ id: b.id, name: b.label, polygon: b.polygon }));
  const parks = fabric.remnants.filter((r) => r.use === 'park' && !r.planned).map((r, i) => ({ id: `park-${i}`, name: BLOCK_LABELS.park, polygon: r.polygon })), places = [...blocks, ...parks];
  if (!places.length || !homes.length) return [];
  const widths = new Map([...roads.roads.map((r): [string, number] => [r.id, r.width]), ...fabric.lanes.map((l): [string, number] => [l.id, l.width])]);
  const rings = places.map((p) => p.polygon), onFoot = [...linesFor(streets, 'walk'), ...linesFor(lanes, 'walk'), ...paths], byCar = [...linesFor(streets, 'car'), ...linesFor(lanes, 'car')] as MoveLine[], wait = waitingLines(doc, [...onFoot]);
  const foot = reachOf(onFoot, widths, homes, rings, wait, walk), car = reachOf(byCar, widths, homes, rings, wait, null);
  const of = new Map<string, number>(); for (const p of places) of.set(p.name, (of.get(p.name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return places.map((p, i) => { const n = (seen.get(p.name) ?? 0) + 1; seen.set(p.name, n); return { id: p.id, label: of.get(p.name)! > 1 ? `${p.name} ${n}` : p.name, at: p.polygon.outer[0]!, walk: foot[i]!, drive: car[i]! }; });
}

const m = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m`, some = (n: number) => `${n.toLocaleString('en-CA')} ${n === 1 ? 'home' : 'homes'}`;
export interface DestinationRow { id: string; ok: boolean | null; text: string; at: Pt }
/** One line for each place, in words. */
export const destinationRows = (list: readonly Destination[], walk: number | null): DestinationRow[] => list.map((d) => {
  const say = (r: Reach, how: string) => (r.apart ? `no ${how === 'on foot' ? 'street, walkway or path' : 'street'} reaches it` : `${r.cut ? `${some(r.cut)} with no route ${how}, ${some(r.homes)} with one` : `every home has a route ${how}`}${r.mean === null ? '' : `, ${m(r.mean)} on average and ${m(r.most!)} at most`}`);
  const wait = d.walk.waiting || d.drive.waiting ? ` ${[...(d.walk.waiting ? [`${some(d.walk.waiting)} on foot`] : []), ...(d.drive.waiting ? [`${some(d.drive.waiting)} by vehicle`] : [])].join(' and ')} ${d.walk.waiting + d.drive.waiting === 1 ? 'has' : 'have'} a route only if a crossing of land to keep clear is allowed.` : '';
  const past = d.walk.past && walk ? ` ${some(d.walk.past)} within ${m(walk)} in a straight line ${d.walk.past === 1 ? 'has' : 'have'} a longer walk than that.` : '';
  const first = say(d.walk, 'on foot');
  return { id: d.id, at: d.at, ok: !(d.walk.apart || d.drive.apart || d.walk.cut || d.drive.cut) ? (wait ? null : true) : false, text: `${d.label}: ${first}; ${say(d.drive, 'by vehicle')}.${wait}${past}` };
});
