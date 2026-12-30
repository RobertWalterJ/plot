/** Decisions carried from the neighbourhood down to its streets, blocks and lots, and back (SPEC 6.8, 6.10, 6.12). Every site is invented. */
import { describe, expect, it } from 'vitest';
import { centroid, closestOnSegment, difference, intersection, polygon, polygonArea, pointInPolygon, pt, rect, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import type { PlannedBlock } from '../../src/app/brief.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeFabric, computeRoads, noCornerLand } from '../../src/app/subdivide.ts';
import { findPattern } from '../../src/principles/presets.ts';
import type { Hold } from '../../src/app/decisionMarks.ts';
import { useStore } from '../../src/app/store.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

/** Leaning land with two kept collectors on its west and south sides and a kept local street up its middle. */
const lean = (x: number, y: number) => pt(x + 0.16 * y, y - 0.05 * x), quad = (x0: number, y0: number, x1: number, y1: number): Pt[] => [lean(x0, y0), lean(x1, y0), lean(x1, y1), lean(x0, y1)];
const SITE = quad(-13, -13, 300, 400), PARK = quad(75, 215, 130, 285), HOMES = quad(160, 200, 225, 320);
const STREETS = [{ id: 'west', points: [lean(0, -13), lean(0, 400)], roadClass: 'major-local', keep: true }, { id: 'south', points: [lean(-13, 0), lean(300, 0)], roadClass: 'major-local', keep: true }, { id: 'main', points: [lean(145, 0), lean(145, 400)], roadClass: 'intermediate-local', keep: true }];
const base = (more: object = {}): Doc => ({
  ...layoutStreets(SITE, [], 'curvilinear', 'grid').doc, accessPoints: [{ id: 'a', at: lean(0, 400), externalClass: 'collector', movement: 'full' }], streets: STREETS,
  brief: [{ id: 'bp', use: 'park', count: 1, area: 3800 }, { id: 'bh', use: 'apartment', count: 1, area: 7800 }],
  planned: [{ id: 'p', item: 'bp', use: 'park', ring: PARK, keep: true, ...more }, { id: 'h', item: 'bh', use: 'apartment', ring: HOMES, keep: true }],
}) as unknown as Doc;
const propose = (doc: Doc, only?: Pt) => { const ids = defaultPresetIds(doc); return curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids), undefined, only); };
const drawn = (doc: Doc, r = propose(doc)): Doc => ({ ...doc, streets: r.streets, planned: r.planned, openSpace: r.openSpace, brief: r.brief, frames: r.frames ?? [] });
const apart = (a: Polygon, b: Polygon) => totalArea(difference([a], [b])) + totalArea(difference([b], [a]));
const lotsOf = (doc: Doc) => { const roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: doc.lotMix.regular }); return { roads, fab: computeFabric(fabricRequest(doc, roads)) }; };

it('a street corner is not rounded into a block fixed in its exact shape', () => {
  // Two streets cross. The block stands on both street lines, with a corner sharper than the street's.
  const site = rect(0, 0, 200, 200).outer, street = (id: string, a: Pt, b: Pt) => ({ id, points: [a, b], roadClass: 'minor-local', keep: true });
  const bare = { ...layoutStreets(site, [], 'curvilinear', 'grid').doc, streets: [street('a', pt(0, 100), pt(200, 100)), street('b', pt(100, 0), pt(100, 200))], planned: [] } as unknown as Doc;
  const row = (d: Doc) => computeRoads({ site: polygon([...d.boundary]), streets: centrelinesOf(d.streets), binding: bindingFor(d, d.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: d.lotMix.regular, keepOut: noCornerLand(d) });
  const w = 100 + row(bare).roads[0]!.width / 2, ring = [pt(w, w), pt(w + 60, w), pt(w + 60, w + 60), pt(w, w + 60)];
  const into = (hold?: Hold[]) => totalArea(intersection(row({ ...bare, planned: [{ id: 'k', item: 'i', use: 'park', ring, keep: true, ...(hold ? { hold } : {}) }] } as unknown as Doc).row, [polygon(ring)]));
  expect(into()).toBeLessThan(1e-6);
  expect(into(['place'])).toBeGreaterThan(1);
});

describe('a neighbourhood keeps what was decided for it', () => {
  const first = propose(base()), doc = drawn(base(), first);
  it('lays both sides of its main street on one grid and records it', () => {
    expect(first.frames).toHaveLength(1);
    expect(first.frames![0]!.spine).toBe('main');
    expect(first.frames![0]!.crossings.length).toBeGreaterThan(1);
    expect(migrateDoc(JSON.parse(JSON.stringify(doc))).frames).toEqual(doc.frames);
  });
  it('leaves fixed streets and blocks to the point as they were drawn', () => {
    expect(first.streets.slice(0, 3)).toEqual(STREETS);
    expect(first.planned.map((b) => b.ring)).toEqual([PARK, HOMES]);
  });
  it('draws the same plan again from its own record', () => {
    const again = propose(doc);
    expect(again.frames![0]!.crossings.map((c) => c.sides)).toEqual(first.frames![0]!.crossings.map((c) => c.sides));
    again.frames![0]!.crossings.forEach((c, i) => { const was = first.frames![0]!.crossings[i]!.at; expect(Math.hypot(c.at.x - was.x, c.at.y - was.y)).toBeLessThan(0.01); });
  });
  it('after the park moves, redraws its side only: the rest stays to the point', () => {
    const PARK2 = quad(75, 195, 130, 265), moved: Doc = { ...doc, planned: doc.planned.map((b) => (b.id === 'p' ? { ...b, ring: PARK2 } : b)) }, at = lean(40, 230), r = propose(moved, at);
    const mainLine = STREETS[2]!.points, east = (q: Pt) => (mainLine[1]!.x - mainLine[0]!.x) * (q.y - mainLine[0]!.y) - (mainLine[1]!.y - mainLine[0]!.y) * (q.x - mainLine[0]!.x) < -1;
    const side = (s: Doc['streets']) => s.filter((x) => !x.keep && x.points.some(east)).map((x) => x.points);
    expect(side(r.streets)).toEqual(side(doc.streets));
    expect(side(doc.streets).length).toBeGreaterThan(1);
    expect(r.planned.find((b) => b.id === 'p')!.ring).toEqual(PARK2);
    // Streets on the redrawn side still meet the main street in line with the other side, or clear of it.
    const on = (s: Doc['streets'], is: boolean) => s.filter((x) => !x.keep && x.points.some(east) === is).flatMap((x) => [x.points[0]!, x.points[x.points.length - 1]!]).filter((q) => Math.abs((q.x - mainLine[0]!.x) * (mainLine[1]!.y - mainLine[0]!.y) - (q.y - mainLine[0]!.y) * (mainLine[1]!.x - mainLine[0]!.x)) / 400 < 0.1);
    for (const a of on(r.streets, false)) for (const b of on(r.streets, true)) { const d = Math.hypot(a.x - b.x, a.y - b.y); expect(d < 0.1 || d > 55).toBe(true); }
  }, 60_000);
  it('keeps the exact outline through to the lots, and offers what is left beside it', () => {
    const { fab, roads } = lotsOf(doc);
    for (const b of doc.planned) {
      const got = fab.remnants.filter((x) => x.planned === b.id);
      expect(got).toHaveLength(1);
      expect(apart(got[0]!.polygon, polygon([...b.ring]))).toBeLessThan(0.05);
    }
    for (const t of fab.takeIn ?? []) { const was = polygon([...doc.planned.find((b) => b.id === t.planned)!.ring]); expect(totalArea(difference([was], [polygon(t.ring)]))).toBeLessThan(0.05); expect(polygonArea(polygon(t.ring)) - polygonArea(was)).toBeCloseTo(t.area, 0); }
    const all = [...fab.lots.map((l) => l.polygon), ...fab.remnants.map((x) => x.polygon), ...fab.walkways.flatMap((w) => w.polygon)];
    expect(Math.abs(totalArea(all) - totalArea(roads.blocks))).toBeLessThan(0.05);
  }, 120_000);
});

describe('a fixed block out of step with what is across the main street', () => {
  const first = propose(base()), park = first.planned[0]!;
  // Since 2026-12-28 a fixed block may also be offered the thin land beside it (SPEC 6.23): a suggestion of another kind,
  // which only adds to the block. These tests are about the move along the main street, so they ask for that one.
  const move = (b: PlannedBlock) => (/main street/.test(b.offer?.why ?? '') ? b.offer : undefined);
  const addsOnly = (b: PlannedBlock) => { if (b.offer && !move(b)) { expect(totalArea(difference([polygon([...b.ring])], [polygon([...b.offer.ring])]))).toBeLessThan(0.1); expect(b.offer.ring.length).toBeLessThanOrEqual(b.ring.length + 6); } };
  it('is left where it is, and a better place is offered in the same shape', () => {
    expect(park.ring).toEqual(PARK);
    expect(first.notes.join(' ')).toMatch(/Needs a decision: Plot suggests a change to .*fixed blocks? \(Park[,)]/);
    expect(move(park)).toBeDefined();
    first.planned.forEach(addsOnly);
    const to = park.offer!.ring, by = pt(to[0]!.x - PARK[0]!.x, to[0]!.y - PARK[0]!.y);
    // To the grid places are held to, a millionth of a metre. It was half of that, which two rounded places cannot promise.
    to.forEach((q, i) => { expect(Math.abs(q.x - PARK[i]!.x - by.x)).toBeLessThan(3e-6); expect(Math.abs(q.y - PARK[i]!.y - by.y)).toBeLessThan(3e-6); });
    expect(Math.hypot(by.x, by.y)).toBeLessThanOrEqual(36);
    // Along the main street, and clear of the other fixed block and the streets.
    expect(Math.abs(by.x * (STREETS[2]!.points[1]!.y - STREETS[2]!.points[0]!.y) - by.y * (STREETS[2]!.points[1]!.x - STREETS[2]!.points[0]!.x)) / 400).toBeLessThan(0.05);
    expect(totalArea(intersection([polygon(to)], [polygon(HOMES)]))).toBe(0);
  });
  it('is not offered the move again once it is there', () => {
    const r = propose(base({ ring: park.offer!.ring }));
    expect(r.planned[0]!.ring).toEqual(park.offer!.ring);
    expect(move(r.planned[0]!)).toBeUndefined();
    r.planned.forEach(addsOnly);
  }, 60_000);
  it('says what the move would cost where a rear lane would go', () => {
    const d = base({ ring: quad(75, 215, 130, 285) }), laned: Doc = { ...d, principles: { ...d.principles, lanes: { ...d.principles.lanes, on: true } } }, offer = propose(laned).planned[0]!.offer!;
    expect(offer.cost).toMatch(/no rear lane would run beside it/);
    // It is saved with the project, and a plan with no lanes has nothing to lose.
    expect(migrateDoc(JSON.parse(JSON.stringify({ ...laned, planned: [{ ...laned.planned[0]!, offer }] }))).planned[0]!.offer!.cost).toBe(offer.cost);
    expect(park.offer!.cost).toBeUndefined();
  }, 60_000);
  it('is not offered one where the person has not fixed its shape', () => {
    const r = propose(base({ hold: [] })).planned;
    expect(r.find((b) => b.id === 'p')!.offer).toBeUndefined();
    expect(r.some(move)).toBe(false);
    r.forEach(addsOnly);
  }, 60_000);
});

describe('rear lanes planned with the streets', () => {
  it('reach the fixed park, open at both ends, and leave the plan whole', () => {
    const on = base(), laned: Doc = { ...on, principles: { ...on.principles, lanes: { ...on.principles.lanes, on: true } } }, doc = drawn(laned), { fab, roads } = lotsOf(doc);
    expect(fab.lanes.length).toBeGreaterThan(2);
    const strips = fab.lanes.flatMap((l) => l.polygon), park = polygon([...PARK]), kept = [park, polygon([...HOMES])];
    expect(Math.min(...strips.flatMap((l) => l.outer).map((q) => Math.min(...park.outer.map((a, i) => closestOnSegment(q, a, park.outer[(i + 1) % park.outer.length]!).dist))))).toBeLessThan(0.1);
    expect(totalArea(intersection(strips, kept))).toBeLessThan(0.05);
    for (const l of fab.lanes) for (const q of [l.centreline[0]!, l.centreline[l.centreline.length - 1]!]) expect(totalArea(intersection([rect(q.x - 0.2, q.y - 0.2, q.x + 0.2, q.y + 0.2)], [...roads.row, ...fab.lanes.filter((m) => m !== l).flatMap((m) => m.polygon)]))).toBeGreaterThan(0);
    for (const b of doc.planned) expect(apart(fab.remnants.find((x) => x.planned === b.id)!.polygon, polygon([...b.ring]))).toBeLessThan(0.05);
    const all = [...fab.lots.map((l) => l.polygon), ...fab.remnants.map((x) => x.polygon), ...fab.walkways.flatMap((w) => w.polygon), ...strips];
    expect(Math.abs(totalArea(all) - totalArea(roads.blocks))).toBeLessThan(0.05);
  }, 120_000);
});

describe('where one grid does not suit', () => {
  it('a winding main street through narrow land is laid out piece by piece as before', () => {
    const mid = [pt(0, 0), pt(90, 110), pt(60, 230), pt(170, 330), pt(150, 460)], side = (d: number) => mid.map((p) => pt(p.x + d, p.y - d * 0.2));
    const site = [...side(-130), ...side(130).reverse()], doc = { ...base(), boundary: site, accessPoints: [{ id: 'a', at: mid[0]!, externalClass: 'local', movement: 'full' }], brief: [], planned: [], streets: [{ id: 'wind', points: mid, roadClass: 'intermediate-local', keep: true }] } as unknown as Doc, r = propose(doc);
    expect(r.frames).toBeUndefined();
    expect(r.streets[0]).toMatchObject({ id: 'wind', points: mid });
  }, 60_000);
  it('a hill sends a steep fixed street back to the person, by name', () => {
    const n = 60, step = 10, grid = { x0: -40, y0: -60, cell: step, nx: n, ny: n, z: Float64Array.from({ length: n * n }, (_, i) => Math.floor(i / n) * step * 0.12) };
    const r = propose({ ...base(), levels: { grid, maxGrade: { 'major-local': 0.08, 'intermediate-local': 0.08 } } } as unknown as Doc);
    expect(r.notes.join(' ')).toMatch(/Needs a decision: on the ground as it is, streets you fixed are steeper than the grade limit in use: Street A \(\d+ m over 8%, up to \d/);
  }, 60_000);
});

describe('what is fixed about a block', () => {
  const only = (hold: Hold[], more: object = {}) => propose(base({ hold, ...more }));
  it('without its place, a block goes where the plan suits it, with its name, use and choices', () => {
    const r = only(['size', 'use', 'program']), p = r.planned.find((b) => b.item === 'bp')!;
    expect(p).toMatchObject({ id: 'p', use: 'park', keep: true, hold: ['size', 'use', 'program'] });
    const area = polygonArea(polygon([...p.ring])), was = polygonArea(polygon(PARK));
    expect(Math.abs(area - was) <= 0.01 * was || r.notes.some((n) => n.includes('its area is fixed at'))).toBe(true);
  }, 60_000);
  it('with its place, it still covers its middle', () => {
    const p = only(['place']).planned.find((b) => b.id === 'p')!;
    expect(pointInPolygon(centroid(PARK), polygon([...p.ring]))).toBe(true);
  }, 60_000);
  it('says when a block could not stay beside what it belongs with', () => {
    const near = only(['use'], { beside: 'h' }), p = near.planned.find((b) => b.id === 'p')!, gap = Math.min(...p.ring.map((a) => Math.min(...HOMES.map((b) => Math.hypot(a.x - b.x, a.y - b.y)))));
    expect(gap < 60 || near.notes.some((n) => n.includes('which it should be beside'))).toBe(true);
    const far = only(['place', 'use'], { beside: 'h', ring: quad(20, 330, 60, 380) });
    expect(far.notes.join(' ')).toMatch(/Needs a decision, Park: it is \d+ m from Apartments, which it should be beside/);
  }, 60_000);
  it('a block drawn askew keeps its shape when that is fixed, and Plot only suggests another', () => {
    const askew = [lean(60, 215), lean(115, 180), lean(145 - 25, 260), lean(70, 290)], r = propose(base({ ring: askew })), p = r.planned.find((b) => b.id === 'p')!;
    expect(p.ring).toEqual(askew);
    if (p.offer) expect(r.notes.some((n) => n.startsWith('Needs a decision: Plot suggests'))).toBe(true);
  }, 60_000);
});

describe('the block card', () => {
  const st = useStore.getState;
  it('goes between an exact shape and chosen parts, one step to undo, and takes or leaves a suggestion', () => {
    st().reset(); const d = base({ offer: { ring: quad(70, 210, 130, 280), why: 'Test.' } });
    st().run('Site', { boundary: SITE, planned: d.planned, brief: d.brief });
    st().holdBlock('p', { hold: ['use', 'size'] });
    expect(st().doc.planned[0]).toMatchObject({ hold: ['size', 'use'], keep: true });
    expect(st().doc.brief.find((b) => b.id === st().doc.planned[0]!.item)!.area).toBe(Math.round(polygonArea(polygon(PARK))));
    st().holdBlock('p', { beside: 'h' }); expect(st().doc.planned[0]!.beside).toBe('h');
    expect(migrateDoc(JSON.parse(JSON.stringify(st().doc))).planned[0]).toEqual(st().doc.planned[0]);
    st().holdBlock('p', { hold: null });
    expect(st().doc.planned[0]).not.toHaveProperty('hold'); expect(st().doc.planned[0]).not.toHaveProperty('beside');
    st().answerOffer('p', false);
    expect(st().doc.planned[0]!.ring).toEqual(PARK); expect(st().doc.planned[0]).not.toHaveProperty('offer');
    st().undo(); expect(st().doc.planned[0]).toHaveProperty('offer');
  });
});
