/** Land kept open (SPEC 6.16): off limits to streets and lots in every style, counted by who says so. Every shape is invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { intersection, polygon, pt, rect, rotatePolygon, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { freshDoc, migrateDoc, type ReservedOpenSpace, type Standing } from '../../src/app/docmodel.ts';
import { keptNote, keptReport } from '../../src/app/kept.ts';
import { curvedStreets, noStreetLand } from '../../src/app/pattern.ts';
import { bindingFor, centrelinesOf, defaultPresetIds } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeFabric, computeRoads, noCornerLand } from '../../src/app/subdivide.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { useStore } from '../../src/app/store.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import type { LayoutStyle } from '../../src/principles/hierarchy.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

const st = useStore.getState, site = rect(0, 0, 300, 200).outer;
const piece = (id: string, p: Polygon, more: Partial<ReservedOpenSpace> = {}): ReservedOpenSpace => ({ id, ring: p.outer, use: 'conservation', source: 'user', ...more });
const draw = (p: readonly { x: number; y: number }[]) => { st().startKept(); useStore.setState({ blockDraft: { ...st().blockDraft!, points: [...p] } }); st().finishBlock(); };
beforeEach(() => { useStore.setState({ doc: { ...freshDoc(), boundary: site }, undoStack: [], redoStack: [], blockDraft: null }); });

describe('land kept open, by who says so', () => {
  const doc = (openSpace: ReservedOpenSpace[]) => ({ ...freshDoc(), boundary: site, openSpace });
  it('counts land once, a rule before a choice', () => {
    const r = keptReport(doc([piece('a', rect(0, 0, 100, 100), { standing: 'chosen' }), piece('b', rect(50, 0, 150, 100), { hazard: true }), piece('c', rect(200, 0, 250, 100), { standing: 'study' })]), null)!;
    const of = (s: Standing) => r.shares.find((x) => x.standing === s)?.area;
    expect(of('required')).toBeCloseTo(10_000, 6);
    expect(of('chosen')).toBeCloseTo(5_000, 6);
    expect(of('study')).toBeCloseTo(5_000, 6);
    expect(of('approved')).toBeUndefined();
    expect(r.total).toBeCloseTo(20_000, 6);
    expect(r.chosenShare).toBeCloseTo(5_000 / 45_000, 9);
    expect(keptNote(r)[0]).toBe('Land kept open: must be kept 1.00 ha; needs study 0.50 ha; kept by choice 0.50 ha.');
  });
  it('never takes a choice for a rule, and says nothing where no land is kept', () => {
    expect(keptReport(doc([piece('a', rect(0, 0, 50, 50))]), null)!.shares.map((s) => s.standing)).toEqual(['chosen']);
    expect(keptReport(doc([]), null)).toBeNull();
    expect(keptReport(doc([piece('p', rect(0, 0, 50, 50), { use: 'park' })]), null)).toBeNull();
    expect(keptNote(null)).toEqual([]);
  });
  it('asks for the study or the document only while it is missing', () => {
    const ids = (s: Standing, why?: string) => keptReport(doc([piece('a', rect(0, 0, 50, 50), { standing: s, ...(why ? { why } : {}) })]), null)!.notes.map((n) => n.id);
    expect(ids('chosen')).toEqual([]);
    expect(ids('required')).toEqual(['why-a']);
    expect(ids('approved', 'Easement 1')).toEqual([]);
    expect(ids('study', 'Tree inventory')).toEqual(['study-a']);
  });
});

describe('keeping land by hand', () => {
  it('draws it inside the site, clear of land already reserved, and undoes in one step', () => {
    draw([pt(-20, 0), pt(100, 0), pt(100, 100), pt(-20, 100)]);
    draw([pt(50, 0), pt(150, 0), pt(150, 100), pt(50, 100)]);
    const land = st().doc.openSpace;
    expect(land.map((o) => [o.use, o.source, o.standing])).toEqual([['conservation', 'user', 'chosen'], ['conservation', 'user', 'chosen']]);
    expect(land.map((o) => totalArea([polygon([...o.ring])]))).toEqual([expect.closeTo(10_000, 3), expect.closeTo(5_000, 3)]);
    st().undo();
    expect(st().doc.openSpace).toHaveLength(1);
    draw([pt(400, 400), pt(500, 400), pt(500, 500)]);
    expect(st().doc.openSpace).toHaveLength(1);
  });
  it('is saved with its reason, and released', () => {
    draw([pt(0, 0), pt(60, 0), pt(60, 60)]);
    const id = st().doc.openSpace[0]!.id;
    st().setKept(id, { standing: 'approved' }); st().setKept(id, { why: 'Agreement' });
    const back = migrateDoc(JSON.parse(JSON.stringify(st().doc)));
    expect(back.openSpace[0]).toMatchObject({ standing: 'approved', why: 'Agreement' });
    expect(migrateDoc(JSON.parse(JSON.stringify({ ...st().doc, openSpace: [{ ...st().doc.openSpace[0], standing: 'other' }] }))).openSpace[0]!.standing).toBeUndefined();
    st().removeKept(id);
    expect(st().doc.openSpace).toEqual([]);
  });
});

describe('streets and lots beside kept land', () => {
  // A wood in the middle, a hedgerow by an access point, and a corner a straight street would clip.
  const lands: [string, LayoutStyle, Polygon][] = [
    ['a wood in the middle', 'grid', rotatePolygon(rect(155, 95, 245, 155), 20, pt(200, 125))],
    ['a narrow strip near an access point', 'hierarchy', rect(40, 135, 340, 147)],
    ['an area whose corner the main street would clip', 'cluster', polygon([pt(351, 83), pt(267, 119), pt(254, 88), pt(339, 53)])],
  ];
  for (const [name, style, land] of lands) it(`keeps ${name} whole in the ${style} style`, () => {
    const bare = layoutStreets([...SAMPLE_SUBDIVISION_SITE], [], 'curvilinear', style, SAMPLE_SUBDIVISION_ACCESS).doc, own = { ...bare, openSpace: [piece('k', land)] };
    const s = curvedStreets(own, findPattern('curvilinear')!, loadCombined(defaultPresetIds(own)), roadClasses(defaultPresetIds(own))), doc = { ...own, streets: s.streets, openSpace: s.openSpace };
    const roads = computeRoads({ site: polygon([...doc.boundary]), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, keepOut: noCornerLand(doc), stopAt: noStreetLand(doc) });
    const fabric = computeFabric(fabricRequest(doc, roads, { leftovers: 'defer' }));
    expect(doc.streets.length).toBeGreaterThan(1);
    expect(noStreetLand(doc)).toHaveLength(1);
    expect(totalArea(intersection(roads.row, [land]))).toBeLessThan(0.5);
    expect(totalArea(intersection(fabric.lots.map((x) => x.polygon), [land]))).toBeLessThan(0.5);
    expect(totalArea(fabric.remnants.filter((x) => x.kept).map((x) => x.polygon))).toBeGreaterThan(totalArea([land]) - 1);
    // And no more than it: developable land left without lots beside it is not counted as land kept open.
    expect(totalArea(fabric.remnants.filter((x) => x.kept).map((x) => x.polygon))).toBeLessThan(totalArea([land]) + 1);
    // Kept land need not be open to the public, so no check fails for want of a path to it.
    expect(fabric.violations.filter((v) => v.ruleId === 'design.conservation.access' && style !== 'cluster')).toEqual([]);
  }, 60_000);
  it('says which street takes some of it, and how much', () => {
    const doc = { ...freshDoc(), boundary: site, openSpace: [piece('k', rect(100, 0, 120, 200))], streets: [{ id: 's', points: [pt(0, 100), pt(300, 100)], roadClass: 'local' }] };
    const row = [rect(0, 90, 300, 110)];
    const r = keptReport(doc as never, { roads: [{ id: 's', row }], row } as never)!;
    expect(r.notes).toEqual([expect.objectContaining({ level: 'warn', street: 's', text: expect.stringContaining('Street 1 takes 400 m\u00b2 of kept land 1') })]);
  });
});

describe('a block all round land kept open', () => {
  // How finely the wide corners are drawn used to decide whether it had two street fronts or one that closed on itself, which
  // held no lot at all (2026-12-28).
  it.each([20, 30, 36, 40, 44])('holds lots on every side with corners of %d m', (corner) => {
    const land = rect(0, 0, 300, 320), kept = rect(94, 95, 206, 224), x0 = 53.75, x1 = 246.25, y0 = 54.75, y1 = 264.25;
    const base = layoutStreets(land.outer, [], 'curvilinear', 'grid').doc, local = (id: string, points: ReturnType<typeof pt>[], c = 0) => ({ id, points, roadClass: 'minor-local', corner: c });
    const doc = { ...base, openSpace: [piece('k', kept)], accessPoints: [], planned: [], streets: [
      local('w', [pt(150, y1), pt(x0, y1), pt(x0, y0), pt(150, y0)], corner), local('e', [pt(150, y0), pt(x1, y0), pt(x1, y1), pt(150, y1)], corner), local('in', [pt(150, 0), pt(150, y0)])] } as never as ReturnType<typeof freshDoc>;
    const roads = computeRoads({ site: land, streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: doc.lotMix.regular, keepOut: noCornerLand(doc), stopAt: noStreetLand(doc) } as never);
    const f = computeFabric(fabricRequest(doc, roads)), inner = rect(x0, y0, x1, y1), lots = f.lots.filter((l) => l.polygon.outer.every((q) => q.x > x0 && q.x < x1 && q.y > y0 && q.y < y1));
    for (const side of [rect(x0, 95, 94, 224), rect(206, 95, x1, 224), rect(94, y0, 206, 95), rect(94, 224, 206, y1)]) expect(totalArea(intersection(lots.map((l) => l.polygon), [side]))).toBeGreaterThan(0.5 * totalArea(intersection([side], roads.blocks.map((b) => ('polygon' in b ? b.polygon : b) as Polygon))));
    expect(totalArea(intersection(lots.map((l) => l.polygon), [kept]))).toBeLessThan(0.01);
    // Lots and what is left make up the whole block.
    const all = [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)], row = totalArea(intersection(roads.row, [inner]));
    expect(Math.abs(totalArea(intersection(all, [inner])) + row - totalArea([inner]))).toBeLessThan(1);
  }, 60_000);
});

