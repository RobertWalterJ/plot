/**
 * Parks in the first quick layout (SPEC Phases 14 and 17). The app runs the leftover search only when the first layout
 * left land to search, so a first layout with none must already be the whole plan, park planting included. Synthetic site.
 */
import { describe, expect, it } from 'vitest';
import { polygon } from '../../src/geometry/index.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { PENDING } from '../../src/generators/lots/index.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

describe('parks in the first layout', () => {
  const start = layoutStreets([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS).doc;
  const ask: Doc = { ...start, brief: [{ id: 'p', use: 'park', count: 1, area: 6000 }], openSpace: [], streets: [] }, ids = defaultPresetIds(ask);
  const r = curvedStreets(ask, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
  const doc: Doc = { ...ask, streets: r.streets, openSpace: r.openSpace, planned: r.planned, ...(r.frame ? { frame: r.frame } : {}) };
  const roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  const first = computeFabric(fabricRequest(doc, roads, { leftovers: 'defer' })), full = computeFabric(fabricRequest(doc, roads));
  it('are planted at once when no land is left to search', () => {
    expect(first.remnants.some((x) => x.reason === PENDING)).toBe(false);
    expect(full.parkPlanting!.length).toBeGreaterThan(0);
    expect(full.parkPlanting!.some((p) => p.trees.length > 0)).toBe(true);
    expect(first.parkPlanting).toEqual(full.parkPlanting);
  });
});
