/**
 * Phase 7 app wiring: access points (SPEC 4.4), lot line roles in the project (4.5),
 * survey regions reaching the generators (21.13), park access in the fabric (22.1)
 * and the About credits read from NOTICE (17). Sites are synthetic fixtures.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { polygon, pt, totalArea, intersection, type Pt } from '../../src/geometry/index.ts';
import { singleAccess, snapToBoundary, solverAccess, suggestAccess, sanitiseAccessPoints, type SiteAccess } from '../../src/app/access.ts';
import { freshDoc, makeRoot, migrateDoc, defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { applyPattern, curvedStreets } from '../../src/app/pattern.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeFabric, surveyGeneratorInputs } from '../../src/app/subdivide.ts';
import { exportSourceFrom } from '../../src/app/exportAction.ts';
import { parseCreditLine, parseNotice } from '../../src/app/credits.ts';
import { newSurveyState } from '../../src/survey/state.ts';
import type { SurveyConstraint } from '../../src/survey/types.ts';
import { readJson, root } from '../helpers.ts';
import { NO_ACCESS_NOTE } from '../../src/principles/boundary.ts';

const fx = readJson('fixtures/curvilinear-site.json') as { site: number[][] };
const site: Pt[] = fx.site.map(([x, y]) => pt(x!, y!));
const west = site.reduce((a, p) => (p.x < a.x ? p : a));
const east = site.reduce((a, p) => (p.x > a.x ? p : a));

function curvedDoc(accessPoints: SiteAccess[]): Doc {
  let doc: Doc = { ...freshDoc(), mode: 'subdivision', boundary: site, engineeringId: 'toronto-dips/local-streets', zones: makeRoot(site, 'subdivision'), accessPoints };
  doc = { ...doc, ...applyPattern(doc, findPattern('curvilinear')!) };
  return doc;
}
const propose = (doc: Doc) => curvedStreets(doc, findPattern('curvilinear')!, loadCombined(defaultPresetIds(doc)), roadClasses(defaultPresetIds(doc)));

describe('access points (SPEC 4.4)', () => {
  it('a confirmed access point is where the street solver connects', () => {
    const a: SiteAccess = { id: 'a1', at: pt(west.x - 2, west.y), externalClass: 'collector', movement: 'full' };
    const b: SiteAccess = { id: 'a2', at: pt(east.x + 2, east.y), externalClass: 'collector', movement: 'full' };
    const r = propose(curvedDoc([a, b]));
    const col = r.streets[0]!;
    const ends = [col.points[0]!, col.points[col.points.length - 1]!];
    for (const want of [west, east]) expect(Math.min(...ends.map((e) => Math.hypot(e.x - want.x, e.y - want.y)))).toBeLessThan(1e-6);
  });

  it('with no confirmed points nothing is proposed and the person is asked for one (suggestions never reach the solver)', () => {
    const none = propose(curvedDoc([]));
    const base = propose({ ...curvedDoc([]), accessPoints: undefined as unknown as SiteAccess[] });
    expect(none.streets).toEqual([]);
    expect(base.streets).toEqual([]);
    expect(none.notes[0]).toBe(NO_ACCESS_NOTE);
  });

  it('a future connection does not count toward single access', () => {
    const one: SiteAccess[] = [{ id: 'a1', at: west, externalClass: 'local', movement: 'full' }, { id: 'f', at: east, externalClass: 'local', movement: 'future-connection' }];
    expect(singleAccess(one)).toBe(true);
  });

  it('a single access point sets the flag, on the Check step and on exported sheets', () => {
    const one: SiteAccess[] = [{ id: 'a1', at: west, externalClass: 'local', movement: 'full' }];
    expect(singleAccess(one)).toBe(true);
    expect(singleAccess([])).toBe(false);
    expect(singleAccess([...one, { ...one[0]!, id: 'a2', at: east }])).toBe(false);
    const doc: Doc = { ...freshDoc(), mode: 'parking', boundary: site, accessPoints: one };
    const layout = { stalls: [], violations: [] } as unknown as Parameters<typeof exportSourceFrom>[3];
    const src = exportSourceFrom(doc, undefined, undefined, layout)!;
    expect(src.surveyNotes).toContain('SINGLE ACCESS: THE SITE HAS ONE CONFIRMED ACCESS POINT.');
  });

  it('snaps to the boundary, and the solver gets snapped points', () => {
    const ring = [pt(0, 0), pt(100, 0), pt(100, 50), pt(0, 50)];
    expect(snapToBoundary(pt(40, -3), ring).at).toEqual(pt(40, 0));
    expect(solverAccess([{ id: 'x', at: pt(103, 20), externalClass: 'local', movement: 'right-in-right-out' }], ring)[0]).toMatchObject({ at: pt(100, 20), movement: 'right-in-right-out' });
  });

  it('suggests one point per abutting reference street, less those confirmed', () => {
    const ring = [pt(0, 0), pt(100, 0), pt(100, 50), pt(0, 50)];
    const reference = [{ name: 'ROAD', role: 'road' as const, polygons: [], lines: [[pt(-10, -0.5), pt(110, -0.5)], [pt(200, 200), pt(300, 200)]], points: [] }];
    const s = suggestAccess(ring, reference, null, []);
    expect(s).toHaveLength(1);
    expect(s[0]!.at.y).toBeCloseTo(0, 6);
    expect(suggestAccess(ring, reference, null, [{ id: 'a', at: s[0]!.at, externalClass: 'local', movement: 'full' }])).toEqual([]);
  });

  it('saves and reopens with the project', () => {
    const doc = migrateDoc({ ...freshDoc(), accessPoints: [{ id: 'a', at: pt(1, 2), externalClass: 'collector', movement: 'right-in-right-out' }, { bad: true } as unknown as SiteAccess] });
    expect(doc.accessPoints).toEqual([{ id: 'a', at: pt(1, 2), externalClass: 'collector', movement: 'right-in-right-out' }]);
    expect(sanitiseAccessPoints(null)).toEqual([]);
    expect(migrateDoc({ lotLineRoles: [{ lot: 'L1', at: pt(1, 1), role: 'exteriorSide' }, { lot: 'L2', at: pt(0, 0), role: 'sideways' }] as never }).lotLineRoles).toEqual([{ lot: 'L1', at: pt(1, 1), role: 'exteriorSide' }]);
  });
});

describe('survey regions reach the app generators (SPEC 21.13)', () => {
  const easement: SurveyConstraint = {
    id: 'c1', kind: 'easement', label: 'Easement', confidence: 'high', defaultStatus: 'respect',
    source: { layer: 'EASEMENT', texts: ['SERVICING EASEMENT'], text: 'SERVICING EASEMENT' },
    geometry: { type: 'polygon', polygon: polygon([pt(0, 62), pt(191, 62), pt(191, 65), pt(0, 65)]) },
  } as SurveyConstraint;
  const widening: SurveyConstraint = {
    id: 'c2', kind: 'road-widening', label: 'Widening', confidence: 'high', defaultStatus: 'respect',
    source: { layer: 'WIDENING', texts: ['WIDENING'], text: 'WIDENING' },
    geometry: { type: 'polygon', polygon: polygon([pt(0, 49), pt(191, 49), pt(191, 50), pt(0, 50)]) },
  } as SurveyConstraint;
  const survey = newSurveyState('synthetic.dxf', 'dxf', [easement, widening]);

  it('splits respected regions into exclusions, building keep-clear and parking exclusions', () => {
    const g = surveyGeneratorInputs(survey, 'local');
    expect(g.exclusions).toHaveLength(1);
    expect(g.buildingKeepClear).toHaveLength(1);
    expect(g.parkingExclusions.length).toBeGreaterThanOrEqual(1);
    expect(surveyGeneratorInputs(null, 'local')).toEqual({ exclusions: [], buildingKeepClear: [], parkingExclusions: [], fixedStreets: [] });
  });

  it('a park block with no public access is flagged in the fabric with its geometry', () => {
    const binding = { presetIds: defaultPresetIds(freshDoc()), settings: {}, overrides: [], mode: 'as-of-right' as const };
    const park = polygon([pt(0, 100), pt(50, 100), pt(50, 150), pt(0, 150)]);
    const street = polygon([pt(0, 0), pt(200, 0), pt(200, 18), pt(0, 18)]);
    const res = computeFabric({
      blocks: [{ id: 'B9', name: 'Block 9', polygon: park, program: 'open_space', binding }],
      row: [street], typologies: [], mixBasis: 'units', parkingParams: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other', parkingZone: 'none', maxOptions: 1 },
    });
    const v = res.violations.find((x) => x.geometryRef === 'B9');
    expect(v?.ruleId).toBe('design.park.publicAccess');
    expect(v?.citation.clause).toBe('22.1');
    expect(totalArea(intersection([park], [street]))).toBe(0);
  });
});

describe('About credits from NOTICE (SPEC 17)', () => {
  const notice = readFileSync(root + 'NOTICE', 'utf8');
  const c = parseNotice(notice);
  it('carries the creator credit, licence and disclaimer', () => {
    expect(c.creator).toMatch(/^Created and designed by /);
    expect(c.licence).toMatch(/Apache License, Version 2.0/);
    expect(c.disclaimer).toMatch(/not legal surveys/);
  });
  it('lists every runtime package with its licence, plus fonts and data', () => {
    const pkg = JSON.parse(readFileSync(root + 'package.json', 'utf8')) as { dependencies: Record<string, string> };
    const names = c.groups.flatMap((g) => g.items.map((i) => i.name)).join(' | ');
    for (const dep of Object.keys(pkg.dependencies)) if (!dep.startsWith('@fontsource/')) expect(names).toContain(dep);
    const fb = c.groups[0]!.items.find((i) => i.name === 'flatbush')!;
    expect(fb.licence).toBe('ISC');
    expect(c.fonts.join(' ')).toMatch(/SIL Open Font License/);
    expect(c.data.join(' ')).toMatch(/OpenStreetMap/);
  });
  it('parses one credit line', () => {
    expect(parseCreditLine('- pkg, MIT, Copyright (c) 2020 Someone: a use.')).toEqual({ name: 'pkg', licence: 'MIT', holder: 'Copyright (c) 2020 Someone', use: 'a use' });
  });
});

describe('About: version and ruleset editions', async () => {
  const { BUILD_INFO } = await import('../../src/app/buildInfo.ts');
  const { rulesetEditions } = await import('../../src/app/aboutInfo.ts');
  it('has version fields, with fallbacks outside a build', () => {
    expect(BUILD_INFO.version.length).toBeGreaterThan(0);
    expect(BUILD_INFO.commit.length).toBeGreaterThan(0);
  });
  it('lists every bundled ruleset with an edition and a review count', () => {
    const e = rulesetEditions().filter((p) => !p.custom);
    expect(e.length).toBeGreaterThan(0);
    for (const p of e) for (const f of p.files) {
      expect(f.edition.length).toBeGreaterThan(0);
      expect(f.verified).toBeLessThanOrEqual(f.total);
    }
  });
});
