/** What homes do along each side of the site (SPEC 6.13). Every site is invented. */
import { describe, expect, it } from 'vitest';
import { closestOnSegment, difference, intersection, offset, polygon, pt, rect, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { chooseEdge, edgeOpenings, edgeUses, joinedSides, outsideLand, sanitiseEdges, sideMiddle, sideOfEdge, siteSides } from '../../src/principles/siteEdges.ts';
import { laneNetwork } from '../../src/principles/laneNetwork.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeFabric, computeRoads, noCornerLand } from '../../src/app/subdivide.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

describe('sides of a site', () => {
  // A five-node site: the top bends a little, so it is still one side.
  const ring = [pt(0, 0), pt(300, 0), pt(300, 200), pt(150, 210), pt(0, 200)];
  it('run corner to corner', () => {
    expect(siteSides(ring)).toHaveLength(4);
    expect(sideOfEdge(ring, 2)).toBe(sideOfEdge(ring, 3));
    expect(new Set([0, 1, 2, 4].map((i) => sideOfEdge(ring, i))).size).toBe(4);
  });
  it('keep their choice as nodes move, and go back to no choice', () => {
    const one = chooseEdge(ring, [], 1, 'face');
    expect(edgeUses(ring, one).map((x) => x.use)).toEqual(['back', 'face', 'back', 'back']);
    expect(edgeUses(ring.map((p) => pt(p.x, p.y * 1.01)), one)[1]!.use).toBe('face');
    expect(chooseEdge(ring, one, 1, 'back')).toEqual([]);
    expect(sanitiseEdges([{ at: { x: 1, y: 2 }, use: 'face' }, { at: { x: 1, y: 2 }, use: 'back' }, null, { use: 'street' }])).toEqual([{ at: { x: 1, y: 2 }, use: 'face' }]);
  });
  it('put the road outside, clear of the site, whichever way the boundary runs', () => {
    for (const r of [ring, [...ring].reverse()]) {
      const side = siteSides(r).findIndex((s) => sideMiddle(s).x === 300), land = outsideLand(r, chooseEdge(r, [], side, 'face'));
      expect(totalArea(land)).toBeGreaterThan(200 * 15);
      expect(totalArea(intersection(land, [polygon(r)]))).toBeLessThan(1e-3);
      expect(Math.min(...land.flatMap((p) => p.outer.map((q) => q.x)))).toBeGreaterThan(299.9);
    }
  });
  it('join up where the same choice turns a corner', () => {
    const s = siteSides(ring);
    expect(joinedSides([s[1]!, s[2]!])).toHaveLength(1);
    expect(joinedSides([s[0]!, s[2]!])).toHaveLength(2);
    expect(joinedSides([s[0]!, s[3]!])).toHaveLength(1);
  });
  it('list each street that meets the road outside with no access point there', () => {
    const face = chooseEdge(ring, [], 1, 'face'), streets = [{ id: 'a', points: [pt(0, 50), pt(300, 50)] }, { id: 'b', points: [pt(300, 120), pt(100, 120)] }, { id: 'c', points: [pt(0, 160), pt(280, 160)] }];
    expect(edgeOpenings(ring, face, streets, [{ at: pt(300, 50) }]).map((o) => o.street)).toEqual(['b']);
  });
});

describe('rear lanes behind homes that face a road outside', () => {
  const depth = { least: 31, target: 33, most: 45, street: 27 }, base = { width: 6, fixed: [], depth, length: 40, skew: 25 };
  const clear = (lanes: { strip: Polygon }[], out: Polygon) => expect(totalArea(intersection(offset(lanes.map((l) => l.strip), 0.1), [out]))).toBeLessThan(1e-6);
  it('run behind them, and none opens onto that road', () => {
    // Streets on three sides, the road outside on the east.
    const block = rect(0, 0, 200, 72), out = rect(200, -20, 220, 92), lanes = laneNetwork({ ...base, block, row: [rect(-20, -20, 200, 0), rect(-20, 72, 200, 92), rect(-20, 0, 0, 72)], outside: [out] });
    expect(lanes.length).toBeGreaterThan(1);
    clear(lanes, out);
    expect(lanes.some((l) => Math.abs(l.centreline[0].x - l.centreline[1].x) < 1)).toBe(true);
  });
  it('turn the corner where two sides face roads outside', () => {
    const block = rect(0, 0, 200, 120), out = [rect(200, -20, 220, 140), rect(-20, 120, 200, 140)];
    const lanes = laneNetwork({ ...base, block, row: [rect(-20, -20, 200, 0), rect(-20, 0, 0, 120)], outside: out });
    expect(lanes.length).toBeGreaterThanOrEqual(2);
    for (const o of out) clear(lanes, o);
    // They make one network, and overlap nowhere.
    expect(offset(lanes.map((l) => l.strip), 0.05)).toHaveLength(1);
    expect(lanes.reduce((s, l) => s + totalArea([l.strip]), 0)).toBeCloseTo(totalArea(offset(offset(lanes.map((l) => l.strip), 0.001), -0.001)), 1);
  });
});

/** Leaning land with kept collectors on its west and south sides, a kept local street up its middle, and roads outside on the north and east. */
const lean = (x: number, y: number) => pt(x + 0.16 * y, y - 0.05 * x), quad = (x0: number, y0: number, x1: number, y1: number): Pt[] => [lean(x0, y0), lean(x1, y0), lean(x1, y1), lean(x0, y1)];
const SITE = quad(-13, -13, 300, 400), PARK = quad(75, 215, 130, 285);
const STREETS = [{ id: 'west', points: [lean(0, -13), lean(0, 400)], roadClass: 'major-local', keep: true }, { id: 'south', points: [lean(-13, 0), lean(300, 0)], roadClass: 'major-local', keep: true }, { id: 'main', points: [lean(145, 0), lean(145, 400)], roadClass: 'minor-local', keep: true }];
const start = (use: 'back' | 'face' | 'street', lanes = true): Doc => {
  const d = layoutStreets(SITE, [], 'curvilinear', 'grid').doc;
  return { ...d, principles: { ...d.principles, lanes: { ...d.principles.lanes, on: lanes } }, accessPoints: [{ id: 'a', at: lean(0, 400), externalClass: 'collector', movement: 'full' }], streets: STREETS, brief: [{ id: 'bp', use: 'park', count: 1, area: 3800 }], planned: [{ id: 'p', item: 'bp', use: 'park', ring: PARK, keep: true }], edges: [1, 2].reduce((e, i) => chooseEdge(SITE, e, i, use), [] as Doc['edges']) } as unknown as Doc;
};
const propose = (doc: Doc) => { const ids = defaultPresetIds(doc); return curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)); };
const laid = (doc: Doc) => {
  const r = propose(doc), d: Doc = { ...doc, streets: r.streets, planned: r.planned, openSpace: r.openSpace, brief: r.brief, frames: r.frames ?? [] };
  const roads = computeRoads({ site: polygon([...d.boundary]), streets: centrelinesOf(d.streets), binding: bindingFor(d, d.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: d.lotMix.regular, keepOut: noCornerLand(d) });
  return { r, d, roads, f: computeFabric(fabricRequest(d, roads)) };
};
const outer = [[SITE[1]!, SITE[2]!], [SITE[2]!, SITE[3]!]] as const, onOuter = (p: Pt) => Math.min(...outer.map(([a, b]) => closestOnSegment(p, a, b).dist)) < 0.05;

describe('the same land with each choice', () => {
  const back = laid(start('back')), face = laid(start('face')), street = laid(start('street'));
  it('keeps every fixed street and block to the point, and accounts for all the land', () => {
    for (const x of [back, face, street]) {
      expect(x.r.streets.slice(0, 3)).toEqual(STREETS);
      expect(x.r.planned[0]!.ring).toEqual(PARK);
      const parts = [...x.f.lots.map((l) => l.polygon), ...x.f.remnants.map((q) => q.polygon), ...x.f.lanes.flatMap((l) => l.polygon), ...x.f.walkways.flatMap((w) => w.polygon)];
      expect(Math.abs(totalArea(parts) - totalArea(x.roads.blocks))).toBeLessThan(1e-3 * parts.length);
      expect(totalArea(difference(x.roads.blocks, parts))).toBeLessThan(0.01);
    }
  });
  it('faces homes to the road outside only from a rear lane, and opens no lane there', () => {
    const fronting = face.f.lots.filter((l) => l.lines.some((s) => s.role === 'front' && onOuter(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2))));
    expect(fronting.length).toBeGreaterThan(10);
    for (const l of fronting) expect(l.lane, String(l.number)).toBeTruthy();
    for (const l of face.f.lanes) for (const p of [l.centreline[0]!, l.centreline[l.centreline.length - 1]!]) expect(onOuter(p)).toBe(false);
    for (const x of [back, street]) expect(x.f.lots.some((l) => l.lines.some((s) => s.role === 'front' && onOuter(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2))))).toBe(false);
  });
  // Without the rule 5 homes here front the road outside with nowhere to keep a car.
  it('leaves the land undecided, with the reason, where such a home has no lane', () => {
    const given = face.f.remnants.filter((q) => /^Fronts only the road outside, with no rear lane/.test(q.reason));
    expect(given.length).toBeGreaterThan(0);
    for (const q of given) expect(q.use).toBeUndefined();
    for (const x of [back, street]) expect(x.f.remnants.some((q) => /no rear lane behind it/.test(q.reason))).toBe(false);
    // Lots keep one run of numbers, and their findings point at them.
    expect(face.f.lots.map((l) => l.number)).toEqual(face.f.lots.map((_, i) => i + 1));
    for (const l of face.f.lots) for (const v of l.violations) expect(v.geometryRef).toContain(l.id);
  });
  it('lists the new openings on the road outside, and has none in the other two', () => {
    expect(face.r.notes.join(' ')).toMatch(/streets? meets? the road outside.*road authority/);
    for (const x of [back, street]) expect(x.r.notes.join(' ')).not.toMatch(/road authority/);
  });
  it('gives less land to streets where homes face the road, and more homes a lane', () => {
    expect(face.roads.metrics.roadArea).toBeLessThan(back.roads.metrics.roadArea);
    expect(face.f.lots.filter((l) => l.lane).length).toBeGreaterThan(back.f.lots.filter((l) => l.lane).length);
  });
  it('runs a street right along the side where that is the choice', () => {
    const lots = street.f.lots.filter((l) => l.polygon.outer.some(onOuter));
    expect(lots).toEqual([]);
  });
  it('says so where rear lanes are off, and lays the side out as if no choice were made', () => {
    const off = propose(start('face', false)), plain = propose(start('back', false));
    expect(off.streets.map((s) => s.points)).toEqual(plain.streets.map((s) => s.points));
    expect(off.notes.join(' ')).toMatch(/Rear lanes are off/);
  });
  it('is saved with the project', () => {
    expect(migrateDoc(JSON.parse(JSON.stringify(start('face')))).edges).toEqual(start('face').edges);
  });
});
