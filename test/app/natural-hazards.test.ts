/** Natural hazards in the app: reserved land follows them, map layers land in place, streets and lots stay off. Every shape is invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { intersection, polygon, rect, totalArea } from '../../src/geometry/index.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { hazardChecks, hazardsFromFile, hazardsOf } from '../../src/app/hazards.ts';
import { PERMIT_SOURCE } from '../../src/principles/naturalHazards.ts';
import { useStore } from '../../src/app/store.ts';
import type { GisSource } from '../../src/io/gisImport.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { defaultPresetIds } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';

const site = rect(0, 0, 300, 260).outer, st = useStore.getState, bank = { id: 'b', kind: 'bank' as const, ring: rect(-10, 0, 310, 40).outer, source: 'test', by: 'person' as const };
const kept = () => totalArea(intersection(st().doc.openSpace.filter((o) => o.hazard).map((o) => polygon([...o.ring])), [polygon(site)]));
/** Never less than asked, and within a few centimetres of it along the line. */
const near = (m2: number) => { expect(kept()).toBeGreaterThan(m2 - 0.1); expect(kept()).toBeLessThan(m2 + 300 * 0.06); };
beforeEach(() => { useStore.setState({ doc: { ...freshDoc(), boundary: site }, undoStack: [], redoStack: [] }); });

describe('natural hazards on a plan', () => {
  it('reserves the land with its setback, follows a change, and undoes in one step', () => {
    st().addHazards('Add', [bank]);
    near(300 * 40); // No municipality: no distance is made up.
    st().setHazardDistance('bank', 30);
    near(300 * 70);
    st().updateHazards(['b'], { off: true });
    expect(kept()).toBe(0);
    st().undo(); st().undo();
    near(300 * 40);
    st().updateHazards(['b'], null);
    expect(st().doc.openSpace).toEqual([]);
  });
  it('survives saving and goes with the site', () => {
    st().addHazards('Add', [bank]);
    const back = migrateDoc(JSON.parse(JSON.stringify(st().doc)));
    expect(back.hazards).toEqual(st().doc.hazards);
    expect(back.openSpace).toEqual(st().doc.openSpace);
    st().loadBoundary(site);
    expect(st().doc.hazards.features).toEqual([]);
    expect(st().doc.openSpace.filter((o) => o.hazard)).toEqual([]);
  });
  it('places a map layer, leaves out what is far away, and asks about one it cannot name', () => {
    const georef = { crs: 'EPSG:26917', transform: { origin: { x: 600000, y: 4800000 }, rotation: 0, scale: 1 } };
    const at = (r: { x: number; y: number }[]) => [...r, r[0]!].map((p): [number, number] => [p.x + 600000, p.y + 4800000]);
    const src = (name: string): GisSource => ({ format: 'shapefile', fileName: `${name}.zip`, detectedCrs: null, bounds: null, warnings: [], layers: [{ name, crs: { id: 'EPSG:26917', via: 'prj' }, features: [{ geometry: { type: 'Polygon', coordinates: [at(rect(0, 0, 300, 50).outer)] }, properties: {} }, { geometry: { type: 'Polygon', coordinates: [at(rect(5000, 0, 5300, 50).outer)] }, properties: {} }] }] });
    let n = 0; const id = () => `h${n++}`, got = hazardsFromFile(src('Regulatory_Floodplain'), georef, site, id);
    expect(got.features).toHaveLength(1);
    expect(got.features[0]).toMatchObject({ kind: 'floodplain', by: 'map' });
    expect(totalArea(intersection([polygon(got.features[0]!.ring!)], [rect(0, 0, 300, 50)]))).toBeCloseTo(15000, 0);
    expect(hazardsFromFile(src('Layer 7'), georef, site, id)).toMatchObject({ features: [], unknown: ['Layer 7'] });
    expect(hazardsFromFile(src('Layer 7'), georef, site, id, { 'Layer 7': 'habitat' }).features[0]!.kind).toBe('habitat');
    expect(hazardsFromFile(src('Wetland'), { crs: 'LOCAL' }, site, id).problem).toMatch(/Place the site/);
  });
  it('proposes streets off the land kept clear, and reports a lot that is on it', () => {
    st().addHazards('Add', [bank]); st().setHazardDistance('bank', 30);
    useStore.setState({ doc: { ...st().doc, accessPoints: [{ id: 'a', at: { x: 150, y: 260 }, externalClass: 'collector', movement: 'full' }] } });
    const doc = st().doc, plan = hazardsOf(doc)!, ids = defaultPresetIds(doc), r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
    expect(r.streets.length).toBeGreaterThan(0);
    for (const s of r.streets) for (const p of s.points) if (p.y > 1) expect(p.y).toBeGreaterThan(69);
    const lay = (y: number) => hazardChecks(plan, doc.hazards, { lots: [{ number: 7, polygon: rect(20, y, 32, y + 30) }], row: [], blocks: [] }, null, PERMIT_SOURCE);
    expect(lay(60)[0]).toMatchObject({ level: 'stop', text: expect.stringContaining('lots 7') });
    expect(lay(71)[0]).toMatchObject({ level: 'fine' });
    expect(lay(71).some((c) => c.id === 'habitat')).toBe(true);
  });
});
