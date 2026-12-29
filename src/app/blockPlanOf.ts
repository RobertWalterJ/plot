/** The block plan of a layout: its lots, blocks and streets as numbered blocks in the phases the person drew. */
import type { Pt, Polygon } from '../geometry/index.ts';
import { blockPlan, type BlockPlan, type Parcel, type PhaseArea } from '../principles/blockPlan.ts';
import { planBlocks } from '../principles/planNames.ts';
import { PENDING } from '../generators/lots/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { resolveIfApplicable } from '../rules/index.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { decisionNotes, decisionsOf } from './decisions.ts';
import type { Phasing } from './exportPlan.ts';
import { usable } from './access.ts';
import { LATER_USES } from './brief.ts';
import { loadCombined } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';

/** The phases of a project, its future connections and its turning circle sizes, for the block plan. */
export function phasingOf(doc: Doc, taken: readonly string[] = []): Phasing {
  const ids = defaultPresetIds(doc), rule = 'road.culdesac.radius.streetline';
  const circle = (roadClass: string): number | null => {
    try { const r = loadCombined(ids); return r.rules.has(rule) ? resolveIfApplicable(r, rule, { roadClass })?.value ?? null : null; } catch { return null; }
  };
  const future = usable(doc.accessPoints).filter((a) => a.movement === 'future-connection').map((a) => a.at);
  const unsettled = [...decisionNotes(decisionsOf(doc)), ...taken];
  return { phases: doc.phases, future, circle, unsettled, key: JSON.stringify([doc.phases, future, ids, unsettled]) };
}

type Laid = Pick<FabricResult, 'lots' | 'remnants' | 'walkways' | 'lanes' | 'openSpace' | 'placed'>;

export function parcelsOf(roads: Pick<RoadResult, 'remnants'>, f: Laid): Parcel[] {
  const placed = new Map((f.placed ?? []).map((b) => [b.id, b]));
  const ID = { remnant: 'r', bit: 's', open: 'o', walkway: 'w' };
  // A walkway in more than one piece is one walkway here, by its first number.
  const numbers = new Map(planBlocks(f, roads.remnants).reverse().map((b) => [`${ID[b.of]}${b.at}`, b.number]));
  const one = (id: string, kind: Parcel['kind'], use: string, polygon: Polygon[], homes: number | null = 0): Parcel => { const n = numbers.get(id); return { id, kind, use, polygon, homes, ...(n !== undefined ? { number: n } : {}) }; };
  return [
    ...f.lots.map((l): Parcel => {
      const front = l.lines.find((x) => x.role === 'front');
      return { id: l.id, kind: 'lots', use: 'residential', group: l.blockId, polygon: [l.polygon], homes: l.units,
        lot: { number: l.number, type: l.typology, frontage: l.frontage, ...(front ? { front: { x: (front.a.x + front.b.x) / 2, y: (front.a.y + front.b.y) / 2 } } : {}) } };
    }),
    ...f.remnants.map((r, i) => {
      const use = r.use ?? '';
      if (use === 'conservation') return one(`r${i}`, 'natural', use, [r.polygon]);
      if (use === 'park' || use === 'stormwater') return one(`r${i}`, 'open', use, [r.polygon]);
      if (r.planned && use) return one(`r${i}`, 'block', use, [r.polygon], LATER_USES.includes(use) || placed.get(r.planned)?.homesOpen ? null : placed.get(r.planned)?.homes ?? 0);
      return one(`r${i}`, 'leftover', r.reason === PENDING ? 'pending' : 'leftover', [r.polygon]);
    }),
    ...roads.remnants.map((p, i) => one(`s${i}`, 'leftover', 'leftover', [p])),
    ...f.openSpace.map((p, i) => one(`o${i}`, 'open', 'park', [p])),
    ...f.lanes.map((l, i) => one(`l${i}`, 'lane', 'lane', l.polygon)),
    ...f.walkways.map((w, i) => one(`w${i}`, 'walkway', 'walkway', w.polygon)),
  ];
}

export function blockPlanOf(site: Polygon, roads: RoadResult, f: Laid, phases: readonly PhaseArea[], future: readonly Pt[], circle: (roadClass: string) => number | null): BlockPlan {
  return blockPlan({
    site, row: roads.row, junctions: roads.junctions.map((j) => j.at), parcels: parcelsOf(roads, f), phases, future,
    streets: roads.roads.map((r) => ({ id: r.id, centreline: r.centreline, width: r.width, circle: circle(r.roadClass), ends: roads.bulbs.filter((b) => b.roadId === r.id).map((b) => ({ at: b.centre, radius: b.streetLineRadius })) })),
  });
}
