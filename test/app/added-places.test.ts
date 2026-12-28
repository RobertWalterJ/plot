/** Where Plot puts what it adds, and what it says about streets and access points it cannot join (SPEC 6.8, 6.13). Every site is invented. */
import { describe, expect, it } from 'vitest';
import { centroid, polygon, pt, rect, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { blocksBetween } from '../../src/principles/hierarchy.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { layoutStreets } from '../fabricChecks.ts';

const site = rect(0, 0, 900, 400), line = (x: number, main = false) => ({ points: [pt(x, 0), pt(x, 400)], corner: 0, width: 20, main, court: false });
const across = (y: number, main = false) => ({ points: [pt(0, y), pt(900, y)], corner: 0, width: 20, main, court: false });
const streets = [10, 160, 310, 460, 610, 760, 890].map((x) => line(x, x === 460)).concat([10, 140, 270, 390].map((y) => across(y)));
const lay = (asks: Parameters<typeof blocksBetween>[1], more: object = {}) => blocksBetween({ site, streets, bulbRadius: 0, lotDepth: 32, taken: [], parks: [], ...more }, asks).placed;
const edge = (p: Polygon) => [...p.outer, p.outer[0]!], gap = (p: Polygon, to: Polygon) => distToLine(centroid(p.outer), edge(to));

describe('a stormwater pond Plot adds', () => {
  const low = [pt(200, 60)], pond = [{ item: 'w', use: 'stormwater' as const, area: 6000, core: 'spread' as const }];
  it('goes to the low ground, and steps away from a block the person fixed there', () => {
    const free = lay(pond, { low })[0]!.polygon, fixed = rect(170, 20, 230, 70), clear = lay(pond, { low, fixed: [fixed], taken: [fixed] })[0]!.polygon;
    const to = (p: Polygon) => Math.hypot(centroid(p.outer).x - low[0]!.x, centroid(p.outer).y - low[0]!.y);
    expect(to(free)).toBeLessThan(80);
    expect(gap(clear, fixed)).toBeGreaterThan(gap(free, fixed));
    expect(to(clear)).toBeLessThan(300);
  });
});

it('shops Plot adds stand apart from shops the person fixed', () => {
  const shops = rect(470, 20, 530, 100), ask = [{ item: 'm', use: 'mixed_use' as const, area: 4000, core: 'centre' as const }];
  const near = lay(ask, { taken: [shops] })[0]!.polygon, apart = lay(ask, { taken: [shops], shops: [shops], fixed: [shops] })[0]!.polygon;
  expect(gap(apart, shops)).toBeGreaterThan(gap(near, shops));
  expect(gap(apart, shops)).toBeGreaterThan(200);
});

describe('streets and access points the person placed', () => {
  const SITE = rect(0, 0, 420, 420).outer, st = (id: string, points: Pt[], roadClass = 'minor-local') => ({ id, points, roadClass, keep: true }), door = (id: string, at: Pt) => ({ id, at, externalClass: 'local', movement: 'full' });
  const doc = { ...layoutStreets(SITE, [], 'curvilinear', 'grid').doc, planned: [], brief: [],
    streets: [st('main', [pt(210, 0), pt(210, 420)], 'major-local'), st('side', [pt(210, 210), pt(413, 210)])],
    accessPoints: [door('a', pt(215, 420)), door('b', pt(0, 100))],
    openSpace: [{ id: 'k', ring: rect(0, 0, 60, 200).outer, use: 'conservation', source: 'user' }] } as unknown as Doc;
  const ids = defaultPresetIds(doc), r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)), said = r.notes.join('\n');
  it('lists a street that stops short of the edge, and leaves it as drawn', () => {
    expect(said).toMatch(/a street you fixed stops short of the site edge: Street 2 \(7\.0 m\)/);
    expect(r.streets[1]!.points).toEqual(doc.streets[1]!.points);
  });
  it('says nothing of an access point a fixed street already reaches', () => { expect(said).not.toMatch(/Access point 1/); });
  it('says why no street joins one on land to keep clear', () => { expect(said).toMatch(/Access point 2 opens onto land to keep clear/); });
  it('says where a fixed block and a fixed street overlap, and changes neither', () => {
    const ring = rect(215, 300, 300, 380).outer, over = { ...doc, planned: [{ id: 'p', item: 'i', use: 'park', ring, keep: true }], brief: [{ id: 'i', use: 'park', count: 1, area: 6800 }] } as unknown as Doc;
    const x = curvedStreets(over, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
    expect(x.notes.join(' ')).toMatch(/Park: \d+ m² of it is in the right-of-way of Street 1/);
    expect(x.planned[0]!.ring).toEqual(ring);
    expect(x.streets[0]!.points).toEqual(doc.streets[0]!.points);
    expect(said).not.toMatch(/overlap/);
  }, 30_000);
});
