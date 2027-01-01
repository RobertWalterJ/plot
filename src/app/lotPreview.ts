/** What a lot edit would give, worked out from the lots it meets alone, so the plan follows the pointer while a line is dragged (SPEC Phase 13). */
import { bounds, pointInPolygon, polygonArea, type Pt, type Ring } from '../geometry/index.ts';
import { cellPolygon, editable, layOver } from '../generators/lots/hand.ts';
import { measureLots, type Lot } from '../generators/lots/index.ts';
import { mainRowType } from '../principles/mainRows.ts';
import { DEFAULTS, fixedDepth } from './defaults.ts';
import { bindingFor, type Doc } from './docmodel.ts';
import { editLots, type LotEdit, type PieceRef } from './lotEdits.ts';
import { loadCombined } from './rulesets.ts';
import { fixedStreetClass, surveyGeneratorInputs, type FabricResult } from './subdivide.ts';
import { inZones } from '../generators/lots/zones.ts';
import type { RoadResult } from '../generators/roads/index.ts';

export interface LivePiece { id: string; ring: Ring; lot: Pick<Lot, 'number' | 'frontage' | 'area' | 'status' | 'hand' | 'lines'> | null }
export type LotTool = { kind: 'cut'; of: PieceRef; from?: Pt } | { kind: 'join' | 'give'; of: PieceRef };
export const lotEditLabel = (e: LotEdit): string => (e.kind === 'node' && e.fresh ? 'Add lot corner' : LOT_EDIT_LABEL[e.kind]);
const LOT_EDIT_LABEL: Record<LotEdit['kind'], string> = { 'row-cut': 'Divide the row again', 'row-depth': 'Set the depth of the row', split: 'Split lot', 'split-square': 'Split lot', combine: 'Combine lots', remove: 'Delete lot', retype: 'Change building type', line: 'Move lot line', node: 'Move lot corner', drop: 'Remove lot corner' };

/** The lot or leftover land at a point that can be edited. */
export function pieceAt(f: Pick<FabricResult, 'lots' | 'remnants'>, p: Pt): PieceRef | null {
  const l = f.lots.find((x) => pointInPolygon(p, x.polygon)), i = f.remnants.findIndex((r) => editable(r) && pointInPolygon(p, r.polygon));
  return l ? { lot: l.id } : i >= 0 ? { piece: i } : null;
}

/** How far round an edit the lots that may change stand (m): the lots touching it, and the rows they are attached to. */
const ROUND = 60;
export function previewLots(doc: Doc, sub: { fabric?: FabricResult; roads?: RoadResult }, edit: LotEdit): { lots: LivePiece[] } | { refused: string } {
  const { fabric: f, roads } = sub;
  if (!f || !roads) return { refused: 'There are no lots yet.' };
  let k = 0;
  const r = editLots(f, doc.handLots, edit, () => `new${++k}`);
  if ('refused' in r) return r;
  const pts = r.cells.flatMap((c) => c.ring), b = bounds(pts), near = (ring: Ring) => { const q = bounds(ring); return q.minX <= b.maxX + ROUND && q.maxX >= b.minX - ROUND && q.minY <= b.maxY + ROUND && q.maxY >= b.minY - ROUND; };
  const lots = f.lots.filter((l) => near(l.polygon.outer)), remnants = f.remnants.filter((x) => near(x.polygon.outer) && editable(x));
  const block = f.lots.find((l) => r.cells.some((c) => pointInPolygon({ x: (l.polygon.outer[0]!.x + l.polygon.outer[2]!.x) / 2, y: (l.polygon.outer[0]!.y + l.polygon.outer[2]!.y) / 2 }, cellPolygon(c))))?.blockId ?? lots[0]?.blockId ?? doc.zones.id;
  const binding = bindingFor(doc, doc.zones.children.some((c) => c.id === block) ? block : doc.zones.id), rules = loadCombined(binding.presetIds), typologies = inZones(rules, [...doc.lotMix.typologies, mainRowType(doc.lotMix.typologies)]);
  const over = layOver({
    lots, remnants, cells: r.cells, fixed: [], typologies, blockOf: () => ({ index: 1, id: block }),
    measure: (shapes) => measureLots({
      row: roads.row, typologies, rules, mode: binding.mode, resolveOptions: { settings: binding.settings, overrides: binding.overrides }, maxLotDepth: doc.maxLotDepth ?? undefined, ...(fixedDepth(doc) !== null ? { exactDepth: true } : {}), lotDepth: DEFAULTS.lotDepth,
      lanes: f.lanes, walkways: f.walkways, buildingKeepClear: surveyGeneratorInputs(doc.survey, fixedStreetClass(doc)).buildingKeepClear, lotLineOverrides: doc.lotLineRoles,
    }, shapes),
  });
  // The plan itself is laid out again either way; without figures the outlines still show.
  if (!over) return { lots: r.cells.map((c) => ({ id: c.id, ring: c.ring, lot: null })) };
  const mine = over.lots.filter((l) => over.changed.includes(l.id)).sort((x, y) => Number(!!y.hand) - Number(!!x.hand) || polygonArea(y.polygon) - polygonArea(x.polygon));
  return { lots: [...mine.map((l) => ({ id: l.id, ring: l.polygon.outer, lot: l })), ...r.cells.filter((c) => !c.typology).map((c) => ({ id: c.id, ring: c.ring, lot: null }))] };
}
