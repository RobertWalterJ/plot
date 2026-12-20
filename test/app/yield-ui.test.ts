import { describe, expect, it } from 'vitest';
import { polygon } from '../../src/geometry/index.ts';
import { loadRuleset, type Ruleset } from '../../src/rules/index.ts';
import { bindingFor, centrelinesOf, freshDoc, makeRoot, setAllBlocks, syncBlocks, migrateDoc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { computeFabric, computeRoads, computeScenario } from '../../src/app/subdivide.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { buildQuickZoning, fmtMetric, groupMetrics, quickYieldCsv, quickYieldFromForm, quickZoningDefaults, whyMetric, yieldFromLayout, DENSITY_TARGETS } from '../../src/app/yieldRun.ts';
import { addImported } from '../../src/app/customRulesets.ts';
import { mergeYield, defaultYield } from '../../src/app/yieldModel.ts';
import { walk } from '../../src/core/zones.ts';
import { QUICK_ZONING_STANDARDS, yieldCsv } from '../../src/yield/index.ts';
import { loadCombined, setCustomEntries } from '../../src/app/rulesets.ts';

function sample() {
  let doc = { ...freshDoc(), mode: 'subdivision' as const, boundary: SAMPLE_SUBDIVISION_SITE, streets: SAMPLE_SUBDIVISION_STREETS.map((s) => ({ ...s })) };
  doc.zones = makeRoot(doc.boundary, 'subdivision');
  const roads = computeRoads({ site: polygon(doc.boundary), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  doc = { ...doc, zones: setAllBlocks(syncBlocks(doc.zones, doc.boundary, roads.blocks), 'lot_fabric') };
  const jobs = [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node }) => ({ id: node.id, name: node.name, polygon: node.geometry, program: node.program?.kind, binding: bindingFor(doc, node.id) }));
  const fabric = computeFabric({ blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis, parkingParams: toParkingParams(doc.params), maxLotDepth: doc.maxLotDepth ?? undefined, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio });
  return { doc, roads, fabric };
}

describe('yield of the current layout', () => {
  const { doc, roads, fabric } = sample();
  const y = yieldFromLayout(doc, roads, fabric)!;

  it('builds a land budget from the generated blocks that adds up to the gross area', () => {
    expect(y.land.grossM2).toBeCloseTo(100_000, 6);
    expect(y.land.takeoutM2).toBeGreaterThan(0);
    const sum = y.land.lines.filter((l) => l.group !== 'residential').reduce((s, l) => s + l.areaM2, 0) + y.land.netResidentialM2;
    expect(sum).toBeCloseTo(y.land.grossM2, 4);
  });

  it('measures units from the layout and gives every metric a source and a why card', () => {
    expect(y.byKey['units.total']!.value).toBe(fabric.metrics.units);
    expect(y.byKey['units.total']!.source.kind).toBe('layout');
    for (const m of y.metrics) {
      const w = whyMetric(m, y);
      expect(w.title).toBe(m.label);
      expect(w.result.length).toBeGreaterThan(0);
    }
    const rule = y.metrics.find((m) => m.source.kind === 'ruleset');
    if (rule) expect(whyMetric(rule, y).citation).toBeTruthy();
    expect(groupMetrics(y).map((g) => g.id)).toEqual(expect.arrayContaining(['density', 'people', 'parkland']));
    expect(fmtMetric({ value: 12.34, unit: 'uph' })).toBe('12.3 u/ha');
    expect(fmtMetric({ value: null, unit: 'm2' })).toBe('n/a');
  });

  it('reports parkland (land and cash-in-lieu) and people and jobs against a target', () => {
    expect(y.parkland).not.toBeNull();
    expect(y.byKey['parkland.requiredLandM2']).toBeTruthy();
    expect(y.byKey['peopleAndJobs.perGrossHa']!.value).toBeGreaterThan(0);
    expect(DENSITY_TARGETS.some((t) => t.id === doc.yield.densityTarget)).toBe(true);
    expect(y.byKey['target.peopleAndJobsPerHa']).toBeTruthy();
  });

  it('exports CSV that carries sources, and rounds only at export', () => {
    const csv = yieldCsv(y);
    expect(csv.split('\r\n')[0]).toBe('key,label,value,unit,source,note');
    expect(csv).toMatch(/units\.total/);
    // Not rounded before export: some measure keeps its fraction. (Gross density alone can land on a whole number, as
    // it does at 24 units per ha with the Phase 8 lot cutter.)
    expect(Object.values(y.byKey).some((m) => typeof m.value === 'number' && m.value !== Math.round(m.value))).toBe(true);
  });

  it('feeds the scenario comparison with yield measures', () => {
    const m = computeScenario(doc);
    expect(m['units per net residential ha']).toBeGreaterThan(0);
    expect(m['parkland to convey (m2)']).toBeGreaterThan(0);
  });
});

describe('Quick yield', () => {
  const base = { boundary: SAMPLE_SUBDIVISION_SITE, yield: defaultYield() };
  it('gives low <= likely <= high, labelled an estimate, for each method', () => {
    for (const method of ['density', 'fsi', 'lots'] as const) {
      const r = quickYieldFromForm({ ...base, yield: { ...base.yield, quick: { ...base.yield.quick, method } } });
      expect(r.estimate).toBe(true);
      const u = r.range['units.total']!;
      expect(u.low!).toBeLessThanOrEqual(u.likely!);
      expect(u.likely!).toBeLessThanOrEqual(u.high!);
      expect(r.cases.likely.byKey['units.total']!.label).toMatch(/estimate/);
    }
  });
  it('uses the drawn site unless a parcel area is typed, and says plainly when it has neither', () => {
    const typed = quickYieldFromForm({ boundary: [], yield: { ...base.yield, quick: { ...base.yield.quick, areaM2: 50_000 } } });
    expect(typed.cases.likely.land.grossM2).toBe(50_000);
    expect(() => quickYieldFromForm({ boundary: [], yield: base.yield })).toThrow(/parcel area/);
  });
  it('exports a CSV with the three cases', () => {
    const csv = quickYieldCsv(quickYieldFromForm(base));
    expect(csv.split('\r\n')[0]).toBe('key,label,low,likely,high,note');
    expect(csv).toMatch(/estimate/);
  });
  it('keeps its form through a save, and falls back on a bad range', () => {
    const bad = mergeYield({ quick: { method: 'fsi', fsi: { min: 2, likely: 1, max: 3 } } as never });
    expect(bad.quick.method).toBe('fsi');
    expect(bad.quick.fsi).toEqual(defaultYield().quick.fsi);
    expect(migrateDoc({ yield: { jobs: 40 } } as never).yield.jobs).toBe(40);
  });
});

describe('Quick zoning', () => {
  const doc = { zoningId: freshDoc().zoningId };
  it('fills the form from the by-law in force', () => {
    const f = quickZoningDefaults(doc);
    expect(f.name).toBe('My zoning');
  });
  it('builds a valid user ruleset: filled values cited as user input, blank fields and everything else kept', () => {
    const f = { ...quickZoningDefaults(doc), name: 'Test zoning', minLotFrontageM: 9.5, maxFsi: undefined, maxCoveragePercent: 45 };
    const built = buildQuickZoning(doc, f);
    expect(built.problems).toEqual([]);
    const rs = built.ruleset as Ruleset;
    const loaded = loadRuleset(rs);
    const fr = rs.rules.find((r) => r.id === 'lot.frontage.min')!;
    expect(fr.value).toBe(9.5);
    expect(fr.citation.clause).toBe('User input');
    expect(fr.status).toBe('transcribed');
    expect(rs.rules.find((r) => r.id === 'apartment.fsi.max')!.citation.clause).not.toBe('User input');
    expect(rs.rules.find((r) => r.id === 'lot.coverage.max')!.value).toBe(45);
    expect(rs.rules.some((r) => r.id.startsWith('parking.'))).toBe(true);
    expect(loaded.rules.has('lot.frontage.min')).toBe(true);
    expect(QUICK_ZONING_STANDARDS.length).toBeGreaterThan(10);
  });
  it('rejects a nameless or negative form with a plain message', () => {
    expect(buildQuickZoning(doc, { name: ' ' }).problems[0]).toMatch(/name/);
    expect(buildQuickZoning(doc, { name: 'x', minLotAreaM2: -1 }).ruleset).toBeNull();
  });
  it('becomes loadable as a custom zoning preset, and the lot generator reads it', () => {
    const built = buildQuickZoning(doc, { ...quickZoningDefaults(doc), name: 'Narrow lots', minLotFrontageM: 7 });
    const res = addImported([], [], built.ruleset!, 'zoning');
    expect(res.entry).toBeTruthy();
    setCustomEntries(res.list);
    const rules = loadCombined([res.entry!.id]);
    expect(rules.rules.get('lot.frontage.min')!.rule.citation.clause).toBe('User input');
    setCustomEntries([]);
  });
});
