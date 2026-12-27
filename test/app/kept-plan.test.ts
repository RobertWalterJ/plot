/**
 * Streets and blocks the person keeps, blocks they draw, and starred points (SPEC 6.8): what stays, what is drawn round
 * it, and where a star sends its block. The site is invented.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { bufferLine, centroid, difference, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { defaultPresetIds, freshDoc, migrateDoc, moveStreetNode, type Doc } from '../../src/app/docmodel.ts';
import { drawnBlock, straightRing } from '../../src/app/drawnBlocks.ts';
import { openPoints, pointResults, pointsWithoutBlocks, sanitisePoints, toPoints } from '../../src/app/planPoints.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { distToLine } from '../../src/principles/curvilinear.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { useStore } from '../../src/app/store.ts';
import { layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)];
const MAIN = { id: 'k1', points: [pt(250, 0), pt(250, 130), pt(300, 300), pt(300, 430)], roadClass: 'major-local', corner: 90, keep: true };
const PARK: Pt[] = [pt(380, 120), pt(470, 110), pt(490, 190), pt(430, 240), pt(385, 200)];
const ACCESS = [{ id: 'a', at: pt(250, 0), externalClass: 'collector', movement: 'full' }, { id: 'b', at: pt(560, 300), externalClass: 'local', movement: 'full' }] as Doc['accessPoints'];
const drawn = { planned: [{ id: 'p', item: 'b', use: 'park' as const, ring: PARK, keep: true }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 9000 }] };

const base = (style: 'grid' | 'hierarchy') => ({ ...layoutStreets(SITE, [], 'curvilinear', style).doc, accessPoints: ACCESS, streets: [] }) as Doc;
const propose = (doc: Doc, only?: Pt) => { const ids = defaultPresetIds(doc); return curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids), undefined, only); };
const shape = (s: { points: readonly Pt[]; corner?: number }) => filletPolyline([...s.points], s.corner ?? 30);
const area = (ring: readonly Pt[]) => polygonArea(polygon([...ring]));

for (const style of ['grid', 'hierarchy'] as const) {
  describe(`a kept street and a drawn park, ${style}`, () => {
    let doc: Doc, r: ReturnType<typeof propose>;
    beforeAll(() => { doc = { ...base(style), streets: [MAIN], ...drawn }; r = propose(doc); }, 60_000);
    const fresh = () => r.streets.filter((s) => s.id !== MAIN.id);

    it('leaves the street exactly as it was, and the park in its place at about its size', () => {
      expect(r.streets.find((s) => s.id === MAIN.id)).toEqual(MAIN);
      // A suggestion kept beside it changes nothing until it is accepted.
      const { ring, offer: _, ...rest } = r.planned.find((p) => p.id === 'p')!, { ring: _was, ...own } = drawn.planned[0]!;
      expect(rest).toEqual(own);
      expect(Math.abs(area(ring) / area(PARK) - 1)).toBeLessThan(0.35);
      expect(Math.hypot(centroid(ring).x - centroid(PARK).x, centroid(ring).y - centroid(PARK).y)).toBeLessThan(25);
      expect(r.planned.filter((p) => p.use === 'park')).toHaveLength(1);
      // Where its shape gave a little so the streets meet properly, the notes say so.
      const said = r.notes.join(' '), same = JSON.stringify(ring) === JSON.stringify(PARK);
      expect(said).toContain('Kept 1 street and 1 block');
      expect(/shape was adjusted/.test(said)).toBe(!same);
    });
    it('does not go on changing the park each time the streets are drawn', () => {
      const at = r.planned.find((p) => p.id === 'p')!.ring, again = propose({ ...doc, planned: r.planned.filter((p) => p.id === 'p') } as Doc).planned.find((p) => p.id === 'p')!.ring;
      expect(Math.abs(area(again) / area(at) - 1)).toBeLessThan(0.02);
      expect(totalArea(difference([polygon([...again])], [polygon([...at])]))).toBeLessThan(0.02 * area(at));
    }, 60_000);
    it('puts no street through the park, and one beside it', () => {
      const park = polygon([...r.planned.find((p) => p.id === 'p')!.ring]);
      for (const s of r.streets) expect(totalArea(intersection(bufferLine(shape(s), 0.5), [park]))).toBeLessThan(1);
      expect(Math.min(...r.streets.map((s) => distToLine(centroid(PARK), shape(s))))).toBeLessThan(110);
    });
    it('joins every new street to the network', () => {
      // Everything within a metre of itself in one piece, the kept street in it.
      const lines = r.streets.map(shape), seen = new Set([r.streets.findIndex((s) => s.id === MAIN.id)]);
      const meet = (a: Pt[], b: Pt[]) => [a[0]!, a[a.length - 1]!].some((q) => distToLine(q, b) < 2) || [b[0]!, b[b.length - 1]!].some((q) => distToLine(q, a) < 2) || totalArea(intersection(bufferLine(a, 0.2), bufferLine(b, 0.2))) > 0;
      for (let more = true; more;) { more = false; lines.forEach((l, i) => { if (!seen.has(i) && [...seen].some((k) => meet(l, lines[k]!))) { seen.add(i); more = true; } }); }
      expect(seen.size).toBe(lines.length);
      expect(fresh().length).toBeGreaterThan(5);
    });
    it('gives the same plan again', () => expect(propose(doc).streets.map((s) => s.points)).toEqual(r.streets.map((s) => s.points)), 60_000);
  });
}

it('takes a street drawn past the edge of the site', () => {
  for (const points of [[pt(250, -40), pt(260, 470)], [pt(250, -40), pt(260, 200)]]) {
    const r = propose({ ...base('grid'), streets: [{ ...MAIN, points }] });
    expect(r.streets.length).toBeGreaterThan(5);
    expect(r.streets.flatMap((s) => s.points).every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
  }
}, 60_000);

describe('one area redrawn', () => {
  it('leaves the streets and blocks outside it alone', () => {
    const doc = { ...base('grid'), streets: [MAIN] }, all = propose(doc), full = { ...doc, streets: all.streets, planned: all.planned, brief: all.brief, openSpace: all.openSpace } as Doc;
    const one = propose(full, pt(100, 200)), west = (q: Pt) => q.x < 250, east = (l: typeof all.streets) => l.filter((s) => !s.keep && s.points.every((q) => !west(q)));
    expect(east(all.streets).length).toBeGreaterThan(3);
    for (const s of east(all.streets)) expect(one.streets).toContainEqual(s);
    for (const p of all.planned.filter((b) => !west(centroid(b.ring)))) expect(one.planned).toContainEqual(p);
    expect(one.streets).toContainEqual(MAIN);
    expect(one.notes.join(' ')).toContain('The rest of the plan stays as it was');
  }, 60_000);
});

describe('starred points', () => {
  it('bring a block of their use near them, and one more where the list has none', () => {
    const at = pt(120, 330), doc = { ...base('grid'), points: [{ id: 's1', use: 'school' as const, at, name: 'Elementary school' }] } as Doc, r = propose(doc);
    const school = r.planned.find((p) => p.use === 'school')!;
    expect(r.brief.find((b) => b.id === school.item)).toMatchObject({ use: 'school', count: 1, auto: true, starred: true });
    // Within one school site of the star.
    expect(Math.hypot(centroid(school.ring).x - at.x, centroid(school.ring).y - at.y)).toBeLessThan(Math.sqrt(area(school.ring)));
    expect(propose({ ...doc, brief: r.brief, points: [] }).brief.some((b) => b.use === 'school')).toBe(false);
  }, 60_000);
  it('keep their block in the area that holds the star, on each side of a kept street', () => {
    // Four areas round a crossing, a small park starred in each: none goes to the first area drawn.
    const site = [pt(0, 0), pt(640, 0), pt(640, 560), pt(0, 560)], stars = [pt(150, 140), pt(490, 140), pt(150, 420), pt(490, 420)];
    const kept = [{ ...MAIN, points: [pt(320, 0), pt(320, 560)] }, { ...MAIN, id: 'k2', points: [pt(0, 280), pt(640, 280)] }];
    const access = [{ id: 'a', at: pt(320, 0), externalClass: 'collector', movement: 'full' }, { id: 'b', at: pt(640, 280), externalClass: 'local', movement: 'full' }] as Doc['accessPoints'];
    const r = propose({ ...base('grid'), boundary: site, accessPoints: access, streets: kept, brief: [{ id: 'b', use: 'park' as const, count: 4, area: 2000 }], points: stars.map((at, i) => ({ id: `s${i}`, use: 'park' as const, at })) } as Doc);
    const parks = r.planned.filter((p) => p.use === 'park').map((p) => centroid(p.ring));
    for (const q of stars) expect(parks.some((c) => c.x > 320 === q.x > 320 && c.y > 280 === q.y > 280), JSON.stringify({ q, parks })).toBe(true);
  }, 60_000);
  it('move the main park and the centre', () => {
    const star = (x: number, y: number, use: 'park' | 'mixed_use') => ({ id: use, use, at: pt(x, y) });
    const far = (p: Pt, use: 'park' | 'mixed_use', points: Doc['points']) => { const b = propose({ ...base('grid'), points } as Doc).planned.filter((x) => x.use === use).map((x) => centroid(x.ring)); return Math.min(...b.map((c) => Math.hypot(c.x - p.x, c.y - p.y))); };
    const points = [star(110, 110, 'park'), star(430, 300, 'mixed_use')];
    expect(far(points[0]!.at, 'park', points)).toBeLessThan(90);
    expect(far(points[1]!.at, 'mixed_use', points)).toBeLessThan(90);
  }, 60_000);
  it('are answered by a kept block they stand in, and by one block each', () => {
    const planned = [{ item: 'b', use: 'park' as const, ring: PARK, keep: true }], inside = { id: '1', use: 'park' as const, at: centroid(PARK) }, away = { id: '2', use: 'park' as const, at: pt(50, 50) };
    expect(openPoints([inside, away], planned)).toEqual([away]);
    expect(pointsWithoutBlocks([inside], drawn.brief, planned)).toEqual([]);
    expect(pointsWithoutBlocks([inside, away], drawn.brief, planned)).toEqual(['park']);
    const r = pointResults([inside, away], planned);
    expect([r.get('1'), r.get('2')]).toEqual([0, null]);
  });
  it('take the blocks of their use in order, a centre together, and leave places the person gave', () => {
    const ask = (item: string, use: 'park' | 'commercial' | 'school', at?: Pt) => ({ item, use, area: 5000, ...(at ? { at } : {}) });
    const out = toPoints([ask('a', 'park'), ask('a', 'park'), ask('c', 'commercial'), ask('c', 'commercial'), ask('s', 'school', pt(9, 9))], [{ id: '1', use: 'park', at: pt(1, 1) }, { id: '2', use: 'mixed_use', at: pt(2, 2) }, { id: '3', use: 'school', at: pt(3, 3) }], []);
    expect(out.map((a) => a.at)).toEqual([pt(1, 1), undefined, pt(2, 2), pt(2, 2), pt(9, 9)]);
  });
});

describe('saved projects', () => {
  it('keep the settings, and drop what is not a star', () => {
    const doc = { ...freshDoc(), boundary: SITE, streets: [MAIN, { ...MAIN, id: 'k2', keep: undefined }], ...drawn, points: [{ id: 's', use: 'park' as const, at: pt(5, 6), name: 'Big park' }] } as Doc;
    const back = migrateDoc(JSON.parse(JSON.stringify(doc)));
    expect(back.streets.map((s) => !!s.keep)).toEqual([true, false]);
    expect(back.planned[0]!.keep).toBe(true);
    expect(back.points).toEqual(doc.points);
    expect(sanitisePoints([{ id: 1, use: 'future', at: pt(0, 0) }, { id: 2, use: 'park', at: { x: 'a', y: 0 } }, null])).toEqual([]);
    expect(migrateDoc({ ...JSON.parse(JSON.stringify(doc)), points: undefined }).points).toEqual([]);
  });
  it('a street that is moved is kept', () => expect(moveStreetNode([{ ...MAIN, keep: undefined }], 'k1', 1, pt(1, 1))[0]!.keep).toBe(true));
});

describe('drawing and reshaping a block', () => {
  const at = { boundary: SITE, streets: [MAIN], planned: [] as Doc['planned'] }, wide = () => 20;
  it('cuts it back to the site and off kept streets', () => {
    const b = drawnBlock(at, [pt(150, -50), pt(400, -50), pt(400, 100), pt(150, 100)], wide);
    if (typeof b === 'string') throw new Error(b);
    expect(b.cut).toBe(true);
    expect(totalArea(difference([polygon(b.ring)], [polygon(SITE)]))).toBeLessThan(1e-6);
    expect(totalArea(intersection([polygon(b.ring)], bufferLine(shape(MAIN), 10)))).toBeLessThan(1e-6);
    expect(area(b.ring)).toBeCloseTo(140 * 100, 0);
  });
  it('says why there is no block', () => {
    expect(drawnBlock(at, [pt(600, 0), pt(700, 0), pt(700, 90)], wide)).toContain('outside the site');
    expect(drawnBlock(at, [pt(1, 1), pt(2, 2)], wide)).toContain('three corners');
  });
  it('drops corners on a straight side', () => expect(straightRing([pt(0, 0), pt(5, 0), pt(10, 0), pt(10, 10), pt(0, 10)])).toHaveLength(4));
  it('is one step to undo, and reshaping gives the block a line of its own', () => {
    const st = useStore.getState;
    st().reset();
    st().run('Site', { boundary: SITE });
    st().startBlock('park');
    for (const p of PARK) st().addBlockPoint(p);
    st().finishBlock();
    const { doc } = st(), b = doc.planned[0]!;
    expect(doc.planned).toHaveLength(1);
    expect(b).toMatchObject({ use: 'park', keep: true });
    expect(doc.brief[0]!.area).toBe(Math.round(area(b.ring)));
    st().reshapeBlock(b.id, [...PARK.slice(0, 2), pt(520, 200), ...PARK.slice(3)]);
    expect(area(st().doc.planned[0]!.ring)).toBeGreaterThan(area(b.ring));
    st().undo(); st().undo();
    expect([st().doc.planned.length, st().doc.brief.length]).toEqual([0, 0]);
    st().decide('block', 'none', { state: 'fixed' });
    expect(st().doc.planned).toHaveLength(0);
  });
  it('a star is stored, renamed and removed without streets', () => {
    const st = useStore.getState;
    st().reset();
    st().run('Site', { boundary: SITE });
    st().startPlacingBlock({ star: 'school' });
    st().placeBlockAt(pt(100, 100));
    const id = st().doc.points[0]!.id;
    st().updatePoint(id, { name: 'North school' });
    expect(st().doc.points).toEqual([{ id, use: 'school', at: pt(100, 100), name: 'North school' }]);
    st().removePoint(id);
    expect(st().doc.points).toEqual([]);
  });
});
