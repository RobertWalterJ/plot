import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadRuleset, combineRulesets } from '../../src/rules/index.ts';
import { gradeSite, type GradeSiteResult } from '../../src/grading/index.ts';
import { cellAt, elevationAt, readDxfSurvey, surveyToTin, type Tin } from '../../src/terrain/index.ts';
import { root } from '../helpers.ts';
import { gradingRules, streetLayout } from './layout.ts';

let tin: Tin;
let layout: ReturnType<typeof streetLayout>;
let r: GradeSiteResult;

beforeAll(() => {
  tin = surveyToTin(readDxfSurvey(readFileSync(root + 'fixtures/topo-synthetic.dxf', 'utf8'))).tin;
  layout = streetLayout();
  r = gradeSite({ existing: tin, layout, rules: gradingRules() });
});

describe('gradeSite end to end: synthetic topographic survey plus a street of lots', () => {
  it('states that a P.Eng. must design and seal the result', () => {
    expect(r.disclaimer).toMatch(/P\.Eng\./);
    expect(r.disclaimer).toMatch(/Ontario Land Surveyor/);
  });

  it('grades every lot: type, pad, first floor, spot elevations', () => {
    expect(r.lots).toHaveLength(layout.lots.length);
    for (const l of r.lots) {
      expect(['F', 'FS', 'BS', 'WO']).toContain(l.type);
      expect(l.ffe).toBeGreaterThan(l.streetLine!);
      expect(l.rearWallGround).not.toBeNull();
      expect(l.minBasementFloor).not.toBeNull();
    }
    const kinds = new Set(r.spotElevations.map((s) => s.kind));
    for (const k of ['lot corner', 'house corner', 'swale high point', 'road centreline']) expect(kinds.has(k)).toBe(true);
    // Lot corners carry the elevation the proposed surface has there.
    for (const s of r.spotElevations.filter((q) => q.kind === 'lot corner').slice(0, 40)) expect(elevationAt(r.proposed.tin, s.x, s.y)).toBeCloseTo(s.z, 6);
  });

  it('classifies lots from the fall of the existing ground: the hill makes some back-to-front', () => {
    const types = new Set(r.lots.map((l) => l.type));
    expect(types.has('FS')).toBe(true);
    expect(types.has('F')).toBe(true);
    expect(r.lots.every((l) => l.typeSource === 'rule-based')).toBe(true);
  });

  it('holds swales inside the ruleset limits, with depth from the banks and slopes from the inverts', () => {
    expect(r.swales.length).toBeGreaterThan(10);
    const swaleViolations = r.violations.filter((v) => v.severity === 'violation' && v.ruleId.startsWith('grading.swale.'));
    // The only swale failures are rear swales on the north edge, which take water from the unregraded land beyond the design.
    expect(swaleViolations.every((v) => v.ruleId === 'grading.swale.catchment.max' && v.geometryRef.includes('4834790000'))).toBe(true);
    for (const s of r.swales) for (const sl of s.slopes) expect(Math.abs(sl) * 100).toBeGreaterThanOrEqual(2 - 1e-9);
  });

  it('gives every violation the fields a relief schedule needs', () => {
    expect(r.violations.length).toBeGreaterThan(0);
    for (const v of r.violations) {
      expect(v.ruleId).toMatch(/^(grading|stormwater|road)\./);
      expect(v.citation.document.length).toBeGreaterThan(0);
      expect(v.citation.clause.length).toBeGreaterThan(0);
      expect(typeof v.required).toBe('number');
      expect(typeof v.provided).toBe('number');
      expect(v.delta).toBeCloseTo(v.provided - v.required, 9);
      expect(v.geometryRef.length).toBeGreaterThan(0);
      expect(['violation', 'advisory']).toContain(v.severity);
    }
    // A driveway over the recommended 4% is an advisory with the page cited.
    const adv = r.violations.find((v) => v.ruleId === 'grading.driveway.slope.recommendedMax');
    expect(adv?.severity).toBe('advisory');
    expect(adv?.citation.clause).toMatch(/182 and 186/);
  });

  it('reports road grade checks as not checked because the loaded rulesets have no road grade rule', () => {
    const ids = r.notChecked.map((n) => n.ruleId);
    expect(ids).toEqual(expect.arrayContaining(['road.grade.max', 'road.grade.min']));
    expect(r.roads[0]!.limits).toEqual({ min: null, max: null });
  });

  it('keeps water off the buildings: no ponding in the graded area and grade away from every house', () => {
    expect(r.violations.filter((v) => v.ruleId === 'grading.ponding.nearBuilding.max')).toHaveLength(0);
    expect(r.violations.filter((v) => v.ruleId === 'grading.sideAccess.slope.min')).toHaveLength(0);
    expect(r.violations.filter((v) => v.ruleId === 'grading.driveway.reverseGrade.max')).toHaveLength(0);
    expect(r.violations.filter((v) => v.ruleId === 'grading.rearYard.slope.max')).toHaveLength(0);
  });

  it('finds the existing depression (stage 0) and drains the proposed lots to catch basins', () => {
    expect(r.existing.drainage.depressions.length).toBeGreaterThanOrEqual(1);
    expect(r.inlets.some((q) => q.source.includes('rear yard'))).toBe(true);
    const d = r.proposed.drainage;
    // Every graded cell drains to an outlet: an inlet cell or the edge of the grid.
    const g = r.proposed.burned;
    const inletCells = new Set(r.inlets.map((q) => cellAt(g, q.x, q.y)));
    const c0 = cellAt(g, layout.lots[4]!.polygon.outer[0]!.x + 6, layout.lots[4]!.polygon.outer[0]!.y + 15);
    expect(d.outletOf[c0]).toBeGreaterThanOrEqual(0);
    expect(inletCells.size).toBeGreaterThan(5);
  });

  it('computes cut and fill, and the balance is consistent', () => {
    const e = r.earthwork;
    expect(e.estimate).toBe(true);
    expect(e.area).toBeGreaterThan(10000);
    expect(e.cut).toBeGreaterThanOrEqual(0);
    expect(e.fill).toBeGreaterThan(0);
    expect(e.net).toBeCloseTo(e.cut - e.fill, 6);
    expect(e.importVolume - e.exportVolume).toBeCloseTo(e.fill - e.cut, 6);
    // Cut minus fill equals the existing volume minus the proposed volume over the graded cells.
    let v = 0;
    for (let c = 0; c < e.difference.length; c++) if (!Number.isNaN(e.difference[c]!)) v -= e.difference[c]! * r.proposed.grid.cell ** 2;
    expect(e.cut - e.fill).toBeCloseTo(v, 6);
    expect(e.excessSoilNote).toMatch(/O\. Reg\. 406\/19/);
  });

  it('estimates inlet flows with the Toronto IDF, runoff coefficients and storage', () => {
    const two = r.stormwater.catchments['2']!, hundred = r.stormwater.catchments['100']!;
    expect(two.length).toBeGreaterThan(5);
    const a = two.reduce((s, c) => s + c.area, 0);
    expect(a).toBeCloseTo(r.stormwater.gradedArea, -2);
    for (const c of two) { expect(c.c).toBeGreaterThan(0.2); expect(c.c).toBeLessThanOrEqual(0.9); }
    const big = two[0]!, same = hundred.find((c) => c.id === big.id)!;
    expect(same.q!).toBeGreaterThan(big.q!);
    // Q = 2.78 C I A for the largest catchment, I from I = 21.8 T^-0.78 at the 10 minute inlet time.
    expect(big.q).toBeCloseTo(2.78 * big.c! * 21.8 * Math.pow(1 / 6, -0.78) * (big.area / 10000), 6);
    expect(r.stormwater.postC).toBeGreaterThan(0.5);
    expect(r.stormwater.storage!.volume).toBeGreaterThan(0);
    expect(r.stormwater.storage!.postReturnPeriod).toBe(100);
    expect(r.stormwater.storage!.preReturnPeriod).toBe(2);
  });

  it('labels the water balance as an estimate and needs 5 mm of the impervious area', () => {
    const w = r.waterBalance;
    expect(w.estimate).toBe(true);
    expect(w.label).toMatch(/^Estimate/);
    expect(w.requiredVolume).toBeCloseTo(0.005 * w.basisArea, 9);
    expect(w.requiredVolume).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    const again = gradeSite({ existing: tin, layout, rules: gradingRules() });
    expect(again.violations).toEqual(r.violations);
    expect(again.earthwork.cut).toBe(r.earthwork.cut);
    expect(again.lots).toEqual(r.lots);
  });
});

describe('pins and optional inputs', () => {
  it('keeps a pinned first-floor elevation and shows its consequences in the checks', () => {
    // Without balancing, so moving one lot does not also move the street levels the others follow.
    const free = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { balanceEarthwork: false } });
    const base = free.lots.find((l) => l.lotId === 'S5')!;
    const pinned = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { balanceEarthwork: false }, pins: [{ kind: 'ffe', lotId: 'S5', z: base.ffe! + 0.8 }] });
    const l = pinned.lots.find((q) => q.lotId === 'S5')!;
    expect(l.ffe).toBeCloseTo(base.ffe! + 0.8, 9);
    expect(l.drivewaySlope!).toBeGreaterThan(base.drivewaySlope!);
    expect(pinned.violations.some((v) => v.geometryRef.startsWith('lot:S5') && v.ruleId === 'grading.driveway.slope.max')).toBe(true);
    // Other lots are untouched.
    expect(pinned.lots.find((q) => q.lotId === 'N5')!.ffe).toBeCloseTo(free.lots.find((q) => q.lotId === 'N5')!.ffe!, 9);
  });

  it('keeps a pinned spot elevation on a swale invert and reports the depth it makes', () => {
    const sw = r.swales.find((s) => s.kind === 'side')!;
    const p = sw.invert[1]!;
    const pinned = gradeSite({ existing: tin, layout, rules: gradingRules(), pins: [{ kind: 'spot', x: p.x, y: p.y, z: p.z - 0.5 }] });
    expect(elevationAt(pinned.proposed.tin, p.x, p.y)).toBeCloseTo(p.z - 0.5, 9);
    expect(pinned.violations.some((v) => v.ruleId.startsWith('grading.swale.depth') && v.geometryRef.includes(sw.id))).toBe(true);
  });

  it('places the basement from the first floor and the 1.7 m rule, or from a known HGL', () => {
    const withBasement = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { basementFloorToFirstFloor: 2.4 } });
    for (const l of withBasement.lots) {
      expect(l.basementFloor).toBeCloseTo(l.ffe! - 2.4, 9);
      expect(l.basementFloor!).toBeGreaterThanOrEqual(l.minBasementFloor! - 1e-9);
      expect(l.basementBasis).toBe('road-centreline');
    }
    const high = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { basementFloorToFirstFloor: 2.4, hgl: 140 } });
    for (const l of high.lots) {
      expect(l.basementBasis).toBe('hgl');
      expect(l.minBasementFloor).toBeCloseTo(140.5, 9);
      expect(l.basementFloor!).toBeGreaterThanOrEqual(140.5 - 1e-9);
    }
    // The basement rule raises the houses, so they sit higher than without it.
    expect(high.lots[0]!.ffe!).toBeGreaterThan(r.lots[0]!.ffe!);
  });

  it('honours a lot drainage type override', () => {
    const o = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { lotTypeOverrides: { S3: 'WO', N4: 'R' } } });
    expect(o.lots.find((l) => l.lotId === 'S3')).toMatchObject({ type: 'WO', typeSource: 'override' });
    expect(o.lots.find((l) => l.lotId === 'N4')!.notes.join(' ')).toMatch(/not modelled/);
  });

  it('limits the road profile to grade rules when a ruleset has them, and bends it around a pinned station', () => {
    const roadRules = loadRuleset({
      id: 'test/road-grades', name: 'Test road grades', jurisdiction: 'Nowhere', document: 'Test standard', sourceVersion: 'v1',
      rules: [
        { id: 'road.grade.max', title: 'Maximum road grade', unit: 'percent', comparator: 'max', status: 'transcribed', value: 0.1, citation: { document: 'Test standard', clause: '1', text: 'Test maximum.' } },
        { id: 'road.grade.min', title: 'Minimum road grade', unit: 'percent', comparator: 'min', status: 'transcribed', value: 0.05, citation: { document: 'Test standard', clause: '2', text: 'Test minimum.' } },
      ],
    });
    const out = gradeSite({ existing: tin, layout, rules: [gradingRules(), roadRules] });
    const prof = out.roads[0]!;
    expect(prof.limits).toEqual({ min: 0.0005, max: 0.001 });
    for (const g of prof.grades) expect(Math.abs(g)).toBeLessThanOrEqual(0.001 + 1e-9);
    expect(out.notChecked.map((n) => n.ruleId)).not.toContain('road.grade.max');
    // A station pinned well above the ground is kept, and its neighbours rise to meet it within the grade limit.
    const p = prof.stations[5]!;
    const pinned = gradeSite({ existing: tin, layout, rules: [gradingRules(), roadRules], pins: [{ kind: 'roadStation', roadId: 'R1', x: p.x, y: p.y, z: p.z + 3 }] });
    expect(pinned.roads[0]!.stations[5]!.z).toBeCloseTo(p.z + 3, 9);
    for (const g of pinned.roads[0]!.grades) expect(Math.abs(g)).toBeLessThanOrEqual(0.001 + 1e-9);
    expect(pinned.roads[0]!.stations[0]!.z).toBeGreaterThan(prof.stations[0]!.z + 1);
  });

  it('slopes a small change of level at the site boundary inside the lot and flags no wall', () => {
    const b = layout.lots.flatMap((l) => l.polygon.outer);
    const xs = b.map((p) => p.x), ys = b.map((p) => p.y);
    const site = { outer: [{ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, { x: Math.min(...xs), y: Math.max(...ys) }], holes: [] };
    const o = gradeSite({ existing: tin, layout: { ...layout, site }, rules: gradingRules() });
    expect(o.retainingWalls.filter((w) => w.kind === 'boundary')).toHaveLength(0);
  });

  it('applies the 2006 runoff coefficients by option', () => {
    const o = gradeSite({ existing: tin, layout, rules: gradingRules(), resolveOptions: { settings: { runoffCoefficientEdition: '2006' } } });
    expect(o.stormwater.postC).toBeLessThan(r.stormwater.postC!);
  });

  it('marks a DEM-derived surface planning-only', () => {
    const g = r.existing.grid;
    const o = gradeSite({ existing: g, layout, rules: gradingRules() });
    expect(o.existing.planningOnly).toBe(true);
    expect(o.warnings.map((w) => w.code)).toContain('planning-only');
  });

  it('grades the whole 24 lot street on a worker-sized budget', () => {
    const t0 = performance.now();
    gradeSite({ existing: tin, layout, rules: gradingRules() });
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('can combine the rulesets by hand', () => {
    const l = combineRulesets(loadRuleset(JSON.parse(readFileSync(root + 'rulesets/toronto-design-criteria-sewers-watermains/grading.json', 'utf8'))));
    expect(l.rules.size).toBeGreaterThan(20);
  });
});
