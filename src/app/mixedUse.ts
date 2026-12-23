/**
 * The mixed use check for the plan on screen (SPEC Phase 17): what its homes and the community round it support, and
 * whether the place shops would go suits them. Pure: no browser APIs.
 */
import { centroid, type Pt } from '../geometry/index.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { externalClassOf, roadRank } from '../principles/mainStreets.ts';
import { walkDistances } from '../principles/metrics.ts';
import { buildGraph, type NetLine } from '../principles/network.ts';
import { mixedUseGate, resolveRetail, retailCapacity, type YieldResult } from '../yield/index.ts';
import { EXTERNAL_LABEL, vehicular } from './access.ts';
import { SHOP_USES, leastStore } from './brief.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

type CheckDoc = Pick<Doc, 'streets' | 'accessPoints' | 'principles' | 'nearbyHomes' | 'nearbyShops'>;

/** "a collector", "an arterial". */
function roadName(roadClass: string, article: 'a' | 'the'): string {
  const name = EXTERNAL_LABEL[externalClassOf(roadClass)].toLowerCase();
  return `${article === 'a' && name.startsWith('a') ? 'an' : article} ${name}`;
}

/** Null with no homes on the plan yet. `at`: the shops placed, else the busiest way in. */
export function mixedUseCheck(doc: CheckDoc, fabric: Pick<FabricResult, 'lots' | 'massings' | 'placed' | 'walkways'>, y: YieldResult | null) {
  const homes = y?.byKey['units.total']?.value ?? 0, people = y?.byKey['population.total']?.value ?? 0;
  if (!(homes > 0)) return null;
  const each = people / homes, shops = fabric.placed?.find((b) => SHOP_USES.includes(b.use as never));
  const ways = vehicular(doc.accessPoints).filter((a) => a.movement !== 'future-connection').sort((a, b) => roadRank(b.externalClass) - roadRank(a.externalClass));
  const station = doc.principles.tod.station, at: Pt | null = shops ? centroid(shops.polygon.outer) : station ?? ways[0]?.at ?? null;
  const lines: NetLine[] = [...doc.streets.map((s): NetLine => ({ id: s.id, points: s.points, kind: 'street' })), ...fabric.walkways.map((w): NetLine => ({ id: w.id, points: w.centreline, kind: 'walkway' }))];
  const points = [...fabric.lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })), ...fabric.massings.map((m) => ({ at: centroid(m.polygon.outer), units: m.units })), ...(fabric.placed ?? []).filter((b) => b.homes > 0).map((b) => ({ at: centroid(b.polygon.outer), units: b.homes }))];
  const walk = resolveRetail('design.mixedUse.walk');
  const d = at && lines.length ? walkDistances(buildGraph(lines), at, points.map((p) => p.at)) : [];
  const homesInWalk = points.reduce((s, p, i) => s + ((d[i] ?? Infinity) <= walk ? p.units : 0), 0);
  // The street the place is on, and the outside road that street comes in from.
  const near = (p: Pt) => doc.streets.map((s) => ({ s, d: distToLine(p, s.points) })).sort((a, b) => a.d - b.d)[0]?.s;
  const own = at && near(at), way = shops ? ways.find((a) => near(a.at) === own) : ways[0];
  const frontage = own && roadRank(own.roadClass) > 0 ? roadName(own.roadClass, 'a')
    : way && roadRank(way.externalClass) > 0 ? `the main street in from ${roadName(way.externalClass, 'the')}`
      : station && at && Math.hypot(station.x - at.x, station.y - at.y) <= walk ? 'the way to the station' : null;
  const capacity = retailCapacity({ newPeople: people, areaPeople: doc.nearbyHomes * each, competing: doc.nearbyShops });
  return { capacity, homes, people, asked: !!shops, ...mixedUseGate({ capacity, competing: doc.nearbyShops, frontage, homesInWalk, peopleInWalk: homesInWalk * each, cornerStore: leastStore() }) };
}
