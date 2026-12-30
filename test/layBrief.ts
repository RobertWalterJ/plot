/** A synthetic suburb with a block list laid out in it, for tests of blocks inside a plan. */
import { polygon } from '../src/geometry/index.ts';
import type { BriefItem } from '../src/app/brief.ts';
import { DEFAULTS } from '../src/app/defaults.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../src/app/docmodel.ts';
import { curvedStreets } from '../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../src/app/rulesets.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../src/app/sample.ts';
import { computeFabric, computeRoads } from '../src/app/subdivide.ts';
import { findPattern } from '../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from './fabricChecks.ts';

export const layBrief = (style: 'hierarchy' | 'grid' | 'cluster', brief: BriefItem[], more: Partial<Doc> = {}) => {
  const base = layoutStreets([...SAMPLE_SUBURB_SITE], 'propose', 'curvilinear', style, SAMPLE_SUBURB_ACCESS).doc;
  const ask: Doc = { ...base, ...more, brief, openSpace: [], streets: [] }, ids = defaultPresetIds(ask);
  const r = curvedStreets(ask, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  const doc: Doc = { ...ask, streets: r.streets, openSpace: r.openSpace, planned: r.planned, ...(r.frame ? { frame: r.frame } : {}) }, roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  return { doc, roads, fab: computeFabric(fabricRequest(doc, roads)) };
};
