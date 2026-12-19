/** One-line summaries for the step rail, so each step says where it stands. */
import type { Doc } from './docmodel.ts';
import { findPreset } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';
import { polygonArea, polygon } from '../geometry/index.ts';
import { getCrs, isGeoreferenced } from '../geo/crs.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import { viewById } from './views.ts';

const short = (label: string) => label.split(' (')[0]!.replace(/: Zoning By-law /, ' ');

export function stepSummaries(doc: Doc, fabric: FabricResult | undefined, layout: ParkingLayout | null | undefined, viewId: string, hasGround = false): [string, string, string, string, string, string] {
  const has = doc.boundary.length >= 3;
  const area = has ? polygonArea(polygon(doc.boundary)) / 1e4 : 0;
  const crs = isGeoreferenced(doc.georef) ? `, ${getCrs(doc.georef.crs).name.split(' / ').pop()}` : '';
  const site = has ? `${area.toFixed(1)} ha, ${doc.boundary.length} edges${crs}` : 'No site yet';
  const rules = short(findPreset(doc.zoningId)?.label ?? doc.zoningId);
  const sub = doc.mode === 'subdivision';
  const layoutText = sub ? `Subdivision, ${doc.streets.length} ${doc.streets.length === 1 ? 'street' : 'streets'}` : `Parking, ${doc.params.stallAngles.map((a) => `${a}\u00b0`).join(' ')}`;
  const check = sub
    ? (fabric ? `${fabric.metrics.lots} lots, ${fabric.metrics.relief} relief` : 'No result yet')
    : (layout ? `${layout.metrics.stalls} stalls, ${layout.violations.length} relief` : 'No result yet');
  const analyse = !hasGround ? 'No ground yet' : viewId === 'grading' ? 'Grading' : 'Terrain';
  const exportLabel = viewId === 'grading' ? 'Mock-up' : viewById(viewId).label;
  return [site, rules, layoutText, check, analyse, exportLabel];
}
