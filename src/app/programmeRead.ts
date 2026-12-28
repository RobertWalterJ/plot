/** What the person asked for round the blocks of the programme, read on the finished plan (SPEC 25.1). Pure functions. */
import { difference, polygon } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { laneLimit } from '../principles/lanes.ts';
import { readWants, roundOf, type RoundWant, type WantRead } from '../principles/programme.ts';
import { BLOCK_LABELS } from './brief.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

export const WANT_LABEL: Record<RoundWant, string> = { lane: 'A rear lane beside it', rear: 'Garages on a lane for homes facing it', open: 'No back yards against it' };

export interface ProgrammeRead { id: string; label: string; ring: Doc['boundary']; wants: WantRead[] }
export function programmeOn(doc: Pick<Doc, 'planned'>, roads: RoadResult, fabric: Pick<FabricResult, 'lanes'>): ProgrammeRead[] {
  const asked = doc.planned.filter((b) => b.round?.length); if (!asked.length) return [];
  const land = difference(roads.blocks, doc.planned.map((b) => polygon([...b.ring]))), lanes = fabric.lanes.map((l) => ({ polygon: l.polygon, line: l.centreline }));
  return asked.map((b) => ({ id: b.id, label: BLOCK_LABELS[b.use], ring: [...b.ring], wants: readWants(b.round!, roundOf(polygon([...b.ring]), { row: roads.row, land, most: laneLimit('lotDepth.max'), lanes })) }));
}
