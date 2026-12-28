/**
 * Ponds side by side (SPEC 6.18): those on the plan and other places with room, with what is known of each. It keeps
 * apart four things a plan can show in the same blue: water already there, a facility someone has proposed, land Plot
 * has only set aside, and a place a drainage study supports. Plot never moves a pond into the last group itself.
 */
import { bufferLine, centroid, difference, intersection, polygon, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { buildGraph, distancesFrom, distanceTo, snapToGraph } from '../principles/network.ts';
import { HAZARD_LABELS } from '../principles/naturalHazards.ts';
import { PLACES, gapTo, groundAt, placeNear, pondGround, samePlace, shareOn, streetBeside, type GroundAt } from '../stormwater/pondPlaces.ts';
import { BLOCK_LABELS, pondFor, type BriefItem, type PlannedBlock } from './brief.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import type { Ground } from './ground.ts';
import { hazardLand, hazardsOf } from './hazards.ts';
import { loadCombined } from './rulesets.ts';
import { pondStanding, type PondStanding } from './pondStanding.ts';
import { siteRead } from './siteGround.ts';
import { streetWidth } from './streetWidths.ts';
import type { FabricResult } from './subdivide.ts';
import type { TerrainResult } from './gradeRun.ts';
import { likelyOutlet, nearWater } from './surroundings.ts';

/** What the reason for a place rests on. */
export type Evidence = 'levels' | 'map' | 'none';
export interface PondPlace {
  id: string; label: string; ring: Ring;
  /** The planned block this is, and how settled it is. None for a place only being compared. */
  block?: string; standing?: PondStanding; fixed?: boolean;
  why: string;
  area: number;
  /** What it would take from the plan as drawn. Null before the streets and lots are laid out. */
  takes: { lots: number; streets: number; blocks: string[] } | null;
  ground: GroundAt | null;
  /** The nearest place water leaves the site: how far, and how much higher the pond's ground is (m). */
  outlet: { distance: number; above: number | null; from: Evidence } | null;
  /** From the lots to it along the streets (m). */
  run: { mean: number; farthest: number } | null;
  hazards: { keep: number | null; permit: number; study: number } | null;
  street: { beside: number; away: number | null } | null;
  /** The phases its land is in. Null where no phases are drawn. */
  phases: string[] | null;
}
export interface PondStudy {
  places: PondPlace[];
  /** Water already on or near the site. */
  water: string[];
  evidence: Evidence; ground: string;
  /** What the size covers, and that the rest has no place yet. */
  size: { area: number; drainage: number; flood: number; given: boolean } | null;
  notes: string[];
}

const GROUND_FROM: Record<Ground['format'], string> = { dxf: 'the survey file', csv: 'the survey points', geotiff: 'an elevation grid' };

/** Least share of the site the levels must cover before they say where water goes. A search setting. */
const LEAST_COVERED = 0.9;

interface Input { terrain: Pick<TerrainResult, 'grid'> | null | undefined; row: readonly Polygon[] | null; fabric: Pick<FabricResult, 'lots'> | null }

/** The ponds of a project and other places with room for one, in a fixed order: the plan's own first. */
export function pondStudy(doc: Doc, q: Input): PondStudy {
  const site = polygon([...doc.boundary]), siteArea = polygonArea(site), items = doc.brief.filter((b) => b.use === 'stormwater'), item = items[0];
  const ask: BriefItem = item ?? { id: '', use: 'stormwater', count: 1, area: null }, est = pondFor(ask, item ? doc.brief : [ask], siteArea), notes: string[] = [];
  // Low ground read from part of a site, or from levels centred on it for want of a map position, would point anywhere.
  const all = siteRead(q.terrain, doc.boundary), loose = doc.ground?.placed === 'centred', read = all && !loose && all.covered >= LEAST_COVERED ? all : null, ground = read && q.terrain ? pondGround(q.terrain.grid, site) : null, mapped = likelyOutlet(doc.boundary, doc.surroundings);
  const evidence: Evidence = read ? 'levels' : mapped ? 'map' : 'none';
  const ponds = doc.planned.filter((b) => b.use === 'stormwater'), others = doc.planned.filter((b) => b.use !== 'stormwater');

  // Land a pond could stand on: the site less land kept open, fixed blocks and fixed streets.
  const rules = loadCombined(defaultPresetIds(doc)), hazards = hazardsOf(doc);
  const strip = (s: Doc['streets'][number]) => { const w = streetWidth(rules, s); return w ? bufferLine(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), w / 2) : []; };
  const shutLand = [...hazardLand(doc.openSpace), ...others.filter((b) => b.keep).map((b) => polygon(b.ring)), ...doc.streets.filter((s) => s.keep).flatMap(strip)];
  const open = shutLand.length ? difference([site], shutLand) : [site];

  // A size the person gave keeps the shape of the estimate.
  const area = ask.area ?? est?.area ?? 0, k = est && est.area > 0 ? Math.sqrt(area / est.area) : 0, sides = est ? { width: est.sides.width * k, length: est.sides.length * k } : { width: 0, length: 0 };
  const outlets = read ? (read.outlets.length ? read.outlets : [{ at: read.low.at, elevation: read.low.elevation, drains: 0 }]) : [];
  const seeds: { at: Pt; why: string }[] = [
    ...outlets.map((o, i) => ({ at: o.at, why: o.drains > 0 ? `Nearest land with room to ${i === 0 ? 'the place most water leaves' : 'another place water leaves'} the site, which ${Math.round((o.drains / read!.area) * 100)}% of the site drains to now.` : 'Nearest land with room to the lowest ground.' })),
    ...(read && outlets.some((o) => o.drains > 0) ? [{ at: read.low.at, why: 'Nearest land with room to the lowest ground.' }] : []),
    ...(!read && mapped ? [{ at: mapped.at, why: `Nearest land with room to ${mapped.name ?? 'the nearest mapped stream'}. A map does not show which way the land falls.` }] : []),
  ];

  const net = doc.streets.length ? buildGraph(doc.streets.map((s) => ({ id: s.id, points: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), kind: 'street' as const }))) : null;
  const homes = net && q.fabric?.lots.length ? q.fabric.lots.map((l) => snapToGraph(net, centroid(l.polygon.outer))!) : null;
  const laid = q.row && q.fabric;
  const measure = (id: string, label: string, ring: Ring, why: string, own?: PlannedBlock): PondPlace => {
    const land = polygon(ring), m = centroid(ring), g = ground ? groundAt(ground, ring) : null;
    const leaves = read ? outlets.map((o) => ({ d: gapTo(ring, [polygon([o.at, { x: o.at.x + 0.01, y: o.at.y }, { x: o.at.x, y: o.at.y + 0.01 }])])!, z: o.elevation as number | null })) : mapped ? [{ d: Math.hypot(mapped.at.x - m.x, mapped.at.y - m.y), z: null }] : [];
    const near = leaves.sort((a, b) => a.d - b.d)[0];
    let run: PondPlace['run'] = null;
    if (net && homes) {
      const from = snapToGraph(net, m)!, dist = distancesFrom(net, from), all = homes.map((h) => distanceTo(net, dist, h, from));
      // Streets in separate pieces: a run to some of the lots would read as the run to all.
      if (all.every(Number.isFinite)) run = { mean: all.reduce((a, b) => a + b, 0) / all.length, farthest: Math.max(...all) };
    }
    return {
      id, label, ring, why, area: polygonArea(land), ground: g, run,
      ...(own ? { block: own.id, standing: pondStanding(own, doc.brief.find((b) => b.id === own.item)), fixed: !!own.keep } : {}),
      takes: laid ? {
        lots: q.fabric!.lots.filter((l) => totalArea(intersection([l.polygon], [land])) > PLACES.slip).length, streets: totalArea(intersection([...q.row!], [land])),
        blocks: others.filter((b) => totalArea(intersection([polygon(b.ring)], [land])) > PLACES.slip).map((b) => BLOCK_LABELS[b.use]),
      } : null,
      outlet: near ? { distance: near.d, above: g && near.z !== null ? g.level - near.z : null, from: evidence } : null,
      hazards: hazards || doc.openSpace.length ? { keep: gapTo(ring, hazardLand(doc.openSpace)), permit: shareOn(ring, hazards?.permit ?? []), study: shareOn(ring, hazards?.study ?? []) } : null,
      street: laid ? { beside: streetBeside(ring, q.row!), away: gapTo(ring, q.row!) } : null,
      phases: doc.phases.length ? doc.phases.filter((p) => totalArea(intersection([polygon(p.ring)], [land])) > PLACES.slip).map((p) => p.name) : null,
    };
  };
  const places = ponds.map((b, i) => measure(b.id, ponds.length > 1 ? `Pond ${i + 1} on the plan` : 'The pond on the plan', b.ring, '', b)), found: Ring[] = [];
  for (const s of seeds) {
    if (found.length >= PLACES.most) break;
    const ring = placeNear(s.at, sides, open, doc.boundary);
    if (!ring || [...ponds.map((p) => p.ring), ...found].some((r) => samePlace(r, ring))) continue;
    found.push(ring); places.push(measure(`place-${found.length}`, `Place ${String.fromCharCode(64 + found.length)}`, ring, s.why));
  }
  if (all && !read) notes.push(loose ? 'The ground levels are centred on the site, not placed by their coordinates, so they are not used here. Give the site its map position and import them again.' : `The ground levels cover ${Math.round(all.covered * 100)}% of the site. That is too little to say where water goes, so they are not used here.`);
  if (evidence === 'none') notes.push(`Plot has ${all ? 'no levels it can use' : 'no ground levels'} and no mapped stream near the site, so it cannot suggest other places.${all ? '' : ' Import the ground levels on the Site step, or load what is around the site.'}`);
  const where = evidence === 'levels' ? 'the low ground' : 'the mapped stream';
  if (evidence !== 'none' && !found.length) notes.push(ponds.length ? `Plot found no other place to compare: the land nearest ${where} is the pond\u2019s own, or has no room for one this size.` : `No open land near ${where} has room for a pond this size.`);
  // One pond sized for land that leaves by several ways today: the plan would have to bring it all to one place.
  const ways = read?.outlets.length ?? 0;
  if (ways > 1 && est && !ask.drainage && items.reduce((n, b) => n + b.count, 0) <= 1) notes.push(`The size assumes ${est.drainage.toFixed(1)} ha drains to one pond. On the ground as it is, water leaves the site at ${ways} main places, the largest with ${Math.round((read!.outlets[0]!.drains / read!.area) * 100)}% of the site. It may take regrading, long sewers or more than one pond.`);
  if (items.length > 1) notes.push('The other places are for a pond the size of the first in the list.');

  const seen = doc.hazards.features.filter((f) => ['watercourse', 'drain', 'wetland', 'wetlandSignificant'].includes(f.kind)).map((f) => `${HAZARD_LABELS[f.kind]}${f.name ? `, ${f.name}` : ''}`);
  const around = seen.length ? [] : nearWater(doc.boundary, doc.surroundings).map((w) => `${{ stream: 'Watercourse', water: 'Open water', wetland: 'Wetland' }[w.what]}${w.name ? `, ${w.name}` : ''}, ${w.d < 1 ? 'on the site' : `${Math.round(w.d)} m away`}`);
  return {
    places, water: [...new Set([...seen, ...around])], evidence,
    ground: evidence === 'levels' ? `Levels are from ${doc.ground ? GROUND_FROM[doc.ground.format] : 'the ground loaded'}${read!.covered < 0.98 ? `, over ${Math.round(read!.covered * 100)}% of the site` : ''}. They show where water runs across the ground today, not where pipes, culverts or finished grades would send it.` : evidence === 'map' ? 'There are no ground levels, so nothing here shows which way the land drains.' : '',
    size: est ? { area, drainage: est.drainage, flood: est.flood, given: ask.area !== null } : null, notes,
  };
}
