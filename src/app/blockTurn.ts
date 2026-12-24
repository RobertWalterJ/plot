import type { BlockTurningQuery, TurnBlock, TurnSettings } from '../principles/blockTurning.ts';
import { serviceRules } from '../principles/siteServices.ts';
import { wasteRules } from '../principles/waste.ts';
import type { LimitRow } from '../principles/limits.ts';
import type { Principles } from './docmodel.ts';
import { loadTown, townOf } from './rulesets.ts';
import type { PlacedBrief } from './subdivide.ts';

/** A laid-out block as the turning check sees it, or null where the block has no layout. */
export function turnBlock(b: PlacedBrief): TurnBlock | null {
  const lot = b.shops ?? b.flats ?? b.plan, { town, land } = b;
  if (!lot && !town) return null;
  const halls = [b.flats?.amenity?.building, town?.hall].flatMap((h) => (h ? [h.polygon] : [])), racks = land ? [...land.racks, ...land.seatWalls, ...land.planters, ...(land.transformer ? [land.transformer.pad] : [])] : [];
  const required = b.shops ? b.shops.spacesNeeded : b.flats && !town ? b.flats.surfaceNeeded : town && !b.flats ? town.visitorsNeeded + (town.shared && !town.shared.underground ? town.shared.spaces : 0) : null;
  return {
    block: b.polygon, room: b.waste?.room ?? lot?.collection ?? town?.collection ?? null,
    parking: [...(lot?.parking ?? []), ...(town?.parking ?? [])], stalls: [...(lot?.stalls ?? []), ...(town?.stalls ?? [])], accessible: lot?.accessible ?? [],
    loading: [...(lot?.loading ? [lot.loading] : []), ...(lot?.moreLoading ?? [])],
    pads: lot?.waste ? [lot.waste] : [],
    solids: [...(lot?.buildings.map((x) => x.polygon) ?? []), ...(town?.rows.map((r) => r.polygon) ?? []), ...halls, ...racks],
    trees: land?.trees.map((t) => ({ x: t.x, y: t.y })) ?? [], snow: land?.snow ?? [],
    doors: [...(lot?.doors.map((d) => d.at) ?? []), ...(town?.rows.flatMap((r) => r.doors.map((d) => d.at)) ?? [])],
    fireLines: b.services?.fireLines ?? [],
    ramps: [b.flats?.garage, town?.garage].flatMap((g) => (g ? [g.ramp, ...(g.more ?? [])] : [])).map(({ at, down, open, drive, curve }) => ({ at, down, open, drive, ...(curve ? { curve } : {}) })),
    required,
  };
}

/** What the check is asked, for a block on the plan. */
export function turnQuery(b: PlacedBrief, principles: Pick<Principles, 'planting' | 'services'>, settings: TurnSettings): BlockTurningQuery | null {
  const block = turnBlock(b), town = townOf(principles.planting);
  if (!block) return null;
  const waste = wasteRules(loadTown(principles.planting, 'waste')), services = serviceRules(loadTown(principles.planting, 'services'), principles.services), end = services.source['fire.deadEnd'];
  const deadEnd: LimitRow = { value: services.value['fire.deadEnd'], basis: end.basis === 'set' ? 'suggestion' : end.basis, source: end.text, ...(end.url ? { url: end.url } : {}), ruleId: 'services.fire.deadEnd', confirm: '' };
  return { block, settings, town: town ? { id: town.id, name: town.name } : null, truck: { length: waste.value['truck.length'], own: waste.source['truck.length'].own }, deadEnd };
}
