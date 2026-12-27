/** Places for a stormwater pond side by side, and what each rests on (SPEC 6.18). Invented sites and ground only. */
import { describe, expect, it } from 'vitest';
import { centroid, difference, intersection, polygon, polygonArea, rect, totalArea, type Pt } from '../../src/geometry/index.ts';
import { makeGrid } from '../../src/terrain/grid.ts';
import { estimatePond } from '../../src/stormwater/pondSize.ts';
import { groundAt, placeNear, pondGround, streetBeside } from '../../src/stormwater/pondPlaces.ts';
import { pondStanding, studyFor } from '../../src/app/pondStanding.ts';
import { pondStudy } from '../../src/app/pondStudy.ts';
import { freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { assumptionsOf } from '../../src/app/assumptions.ts';
import { useStore } from '../../src/app/store.ts';
import { withDecision } from '../../src/app/decisionMarks.ts';

const SITE = rect(0, 0, 400, 300).outer, pt = (x: number, y: number): Pt => ({ x, y });
/** Ground given by a formula, past the site on every side. */
const ground = (z: (x: number, y: number) => number, cell = 5) => { const g = makeGrid({ minX: -50, minY: -50, maxX: 450, maxY: 350 }, cell); for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) g.z[j * g.nx + i] = z(g.x0 + i * cell, g.y0 + j * cell); return g; };
/** Falls to the middle of the south side. */
const valley = ground((x, y) => 100 + 0.02 * y + 0.01 * Math.abs(x - 200));
const base = (more: Partial<Doc> = {}): Doc => ({ ...freshDoc(), boundary: SITE, brief: [{ id: 'w', use: 'stormwater', count: 1, area: null, drainage: 12 }], ...more });
const none = { terrain: null, row: null, fabric: null }, withLevels = { ...none, terrain: { grid: valley } };
const kept = (r: ReturnType<typeof rect>) => ({ id: 'k', ring: r.outer, use: 'conservation' as const, source: 'user' as const });

describe('where a pond of a size has room', () => {
  it('stands wholly on the open land, as near the point as it can, the same each time', () => {
    const open = difference([polygon(SITE)], [rect(100, 0, 300, 60)]), r = placeNear(pt(200, 0), { width: 50, length: 100 }, open, SITE)!;
    expect(totalArea(difference([polygon(r)], open))).toBeLessThanOrEqual(1);
    expect(polygonArea(polygon(r))).toBeCloseTo(5000, 6);
    expect(centroid(r).y).toBeLessThan(100);
    expect(placeNear(pt(200, 0), { width: 50, length: 100 }, open, SITE)).toEqual(r);
  });
  it('finds none where there is no room', () => {
    expect(placeNear(pt(0, 0), { width: 350, length: 500 }, [polygon(SITE)], SITE)).toBeNull();
  });
  it('gives the sides that make the area', () => {
    const p = estimatePond(12);
    expect(p.sides.width * p.sides.length).toBeCloseTo(p.area, 6);
  });
});

describe('what the ground says at a place', () => {
  const g = pondGround(valley, polygon(SITE));
  it('counts the land that drains to it now', () => {
    const low = groundAt(g, rect(150, 0, 250, 50).outer)!, high = groundAt(g, rect(0, 250, 100, 300).outer)!;
    expect(low.drains).toBeGreaterThan(0.8 * 120_000);
    expect(high.drains).toBeLessThan(0.2 * 120_000);
    expect(low.level).toBeLessThan(high.level);
  });
  it('says nothing where there are no levels', () => {
    const part = ground((x, y) => (x < 200 ? 100 + y : NaN));
    expect(groundAt(pondGround(part, polygon(SITE)), rect(180, 0, 300, 50).outer)).toBeNull();
  });
  it('measures the street beside it', () => {
    expect(streetBeside(rect(0, 0, 100, 50).outer, [rect(-20, 50, 120, 70)])).toBeCloseTo(100, -1);
    expect(streetBeside(rect(0, 0, 100, 50).outer, [rect(-20, 60, 120, 80)])).toBe(0);
  });
});

describe('the comparison', () => {
  it('offers the low ground where levels are loaded, clear of land kept open and fixed blocks', () => {
    const land = rect(150, 0, 250, 40), school = rect(260, 0, 400, 100), doc = base({ openSpace: [kept(land)], planned: [{ id: 's', item: 'x', use: 'school', ring: school.outer, keep: true }] }), r = pondStudy(doc, withLevels);
    expect(r.evidence).toBe('levels');
    const a = r.places[0]!;
    expect(totalArea(intersection([polygon(a.ring)], [land, school]))).toBeLessThan(1);
    expect(a.block).toBeUndefined();
    expect(a.ground!.drains).toBeGreaterThan(0);
    expect(a.outlet!.above!).toBeGreaterThan(0);
    // Not laid out yet: unknown, not none.
    expect([a.takes, a.run, a.street, a.phases]).toEqual([null, null, null, null]);
  });
  it('offers nothing with neither levels nor a mapped stream, and says why', () => {
    const r = pondStudy(base(), none);
    expect([r.evidence, r.places.length]).toEqual(['none', 0]);
    expect(r.notes.join()).toMatch(/no ground levels and no mapped stream/);
  });
  it('does not read low ground from levels over part of the site', () => {
    const part = ground((x, y) => (x < 200 ? 100 + 0.02 * y : NaN)), r = pondStudy(base(), { ...none, terrain: { grid: part } });
    expect([r.evidence, r.places.length]).toEqual(['none', 0]);
    expect(r.notes[0]).toMatch(/cover 5\d% of the site/);
  });
  it('takes a mapped stream as a guide only', () => {
    const doc = base({ surroundings: { read: '2026-01-01', buildings: [], streets: [], areas: [], places: [], streams: [{ points: [pt(-20, 100), pt(-20, 200)] }] } }), r = pondStudy(doc, none);
    expect(r.evidence).toBe('map');
    expect(r.places[0]!.outlet).toMatchObject({ above: null, from: 'map' });
    expect(r.places[0]!.ground).toBeNull();
    expect(r.places[0]!.why).toMatch(/does not show which way the land falls/);
    expect(r.water).toEqual(['Watercourse, 20 m away']);
  });
  it('keeps the pond on the plan first and does not offer its own place again', () => {
    const first = pondStudy(base(), withLevels).places[0]!, r = pondStudy(base({ planned: [{ id: 'p', item: 'w', use: 'stormwater', ring: first.ring }] }), withLevels);
    expect(r.places[0]).toMatchObject({ block: 'p', standing: 'reserved' });
    expect(r.places.slice(1).every((p) => totalArea(intersection([polygon(p.ring)], [polygon(first.ring)])) < 0.4 * p.area)).toBe(true);
  });
  it('says where one pond is sized for land that drains several ways', () => {
    const ridge = ground((x) => 100 - 0.02 * Math.abs(x - 200)), say = (d: Doc) => pondStudy(d, { ...none, terrain: { grid: ridge } }).notes.join(), item = { id: 'w', use: 'stormwater' as const, count: 1, area: null };
    expect(say(base({ brief: [item] }))).toMatch(/assumes 12\.0 ha drains to one pond.*leaves the site at \d main places/);
    expect(say(base())).not.toMatch(/drains to one pond/);
  });
  it('lists the phases a place is in', () => {
    const doc = base({ phases: [{ id: 'a', name: 'Phase 1', ring: rect(0, 0, 400, 300).outer }] });
    expect(pondStudy(doc, withLevels).places[0]!.phases).toEqual(['Phase 1']);
  });
});

describe('how settled a pond is', () => {
  const ring = rect(0, 0, 100, 50).outer, plain = { ring };
  it('is land set aside until someone chooses the place, and proposed until a study is recorded', () => {
    expect(pondStanding(plain, { auto: true })).toBe('reserved');
    expect(pondStanding(plain)).toBe('reserved');
    expect(pondStanding(plain, { at: pt(1, 1) })).toBe('proposed');
    expect(pondStanding({ ring, keep: true })).toBe('proposed');
    expect(pondStanding({ ring, keep: true, mark: 'unknown' })).toBe('reserved');
    expect(pondStanding({ ring, keep: true, study: studyFor(ring, 'Drainage study') })).toBe('supported');
  });
  it('loses the study when it moves or changes size', () => {
    const study = studyFor(ring, 'Drainage study');
    expect(pondStanding({ ring: rect(5, 0, 105, 50).outer, keep: true, study })).toBe('proposed');
    expect(pondStanding({ ring: rect(-5, -5, 105, 55).outer, keep: true, study })).toBe('proposed');
  });
  it('records a study on the pond, holds it there, and saves it', () => {
    const doc = base({ planned: [{ id: 'p', item: 'w', use: 'stormwater', ring }] });
    useStore.setState({ doc });
    useStore.getState().setPondStudy('p', ' Drainage study, 2026 ');
    const got = useStore.getState().doc;
    expect(got.planned[0]).toMatchObject({ keep: true, study: { by: 'Drainage study, 2026' } });
    expect(migrateDoc(JSON.parse(JSON.stringify(got))).planned[0]!.study).toEqual(got.planned[0]!.study);
    // Opened up again, it is no longer held where the study put it.
    expect(migrateDoc({ ...got, planned: [withDecision(got.planned[0]!, 'open')] }).planned[0]!.study).toBeUndefined();
    useStore.getState().setPondStudy('p', '');
    expect(useStore.getState().doc.planned[0]!.study).toBeUndefined();
  });
  it('is on the list of assumptions until then', () => {
    const doc = base({ planned: [{ id: 'p', item: 'w', use: 'stormwater', ring }] }), ids = (d: Doc) => assumptionsOf(d, null as never).filter((a) => a.kind === 'pond').map((a) => a.id);
    expect(ids(doc)).toEqual(['pond:p', 'pond-place:p']);
    expect(ids({ ...doc, planned: [{ ...doc.planned[0]!, keep: true, study: studyFor(ring, 'x') }] })).toEqual(['pond:p']);
  });
});
