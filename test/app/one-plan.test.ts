/** Every drawing, table and file of a plan says the same as the plan (SPEC 26). The site is invented. */
import { beforeAll, describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { exportSourceFrom } from '../../src/app/exportAction.ts';
import { blockUnitsOf, buildExport, type ExportSettings, type ExportSource } from '../../src/app/exportPlan.ts';
import { gisLayerSet } from '../../src/app/exportGis.ts';
import { formalSheet, type FormalSheet, type FormalSheetError } from '../../src/app/sheetViews.ts';
import { defaultSheetOptions } from '../../src/app/sheetOptions.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { homesLedger, homesOf } from '../../src/app/yieldRun.ts';
import { useStore } from '../../src/app/store.ts';
import { planBlocks, streetNames } from '../../src/principles/planNames.ts';
import { undecided } from '../../src/generators/lots/hand.ts';
import { itemsToFix, landToSettle } from '../../src/app/panels/ToFixPanel.tsx';
import { layoutStreets } from '../fabricChecks.ts';

const ring = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
const SITE = ring(0, 0, 420, 300);
const STREETS = [
  { id: 'a', points: [pt(0, 150), pt(420, 150)], roadClass: 'major-local' }, { id: 'b', points: [pt(140, 0), pt(140, 300)], roadClass: 'minor-local' },
  { id: 'c', points: [pt(280, 0), pt(280, 300)], roadClass: 'minor-local' },
];
/** A park, a mixed-use block and a block nobody has decided, on a plain grid. */
const doc = (homes?: number, open = false): Doc => migrateDoc({
  ...layoutStreets(SITE, [], 'curvilinear', 'grid').doc, mode: 'subdivision', streets: STREETS, accessPoints: [{ id: 'g', at: pt(0, 150), externalClass: 'collector', movement: 'full' }],
  brief: [{ id: 'k', use: 'park', count: 1, area: 5000 }, { id: 'm', use: 'mixed_use', count: 1, area: 6000, ...(homes === undefined ? {} : { homes }), ...(open ? { homesOpen: true } : {}) }, { id: 'u', use: 'undecided', count: 1, area: 4000 }],
  planned: [{ id: 'pk', item: 'k', use: 'park', ring: ring(152, 12, 210, 138) }, { id: 'mu', item: 'm', use: 'mixed_use', ring: ring(152, 162, 268, 220) }, { id: 'ud', item: 'u', use: 'undecided', ring: ring(300, 20, 400, 60) }],
} as never);
const PAPER: ExportSettings = { sheet: 'A1', orientation: 'landscape', scale: null, title: { project: '', drawnBy: '', date: '', sheet: '' } };
const words = (e: readonly object[]): string[] => e.flatMap((p) => ('text' in p && typeof p.text === 'string' ? [p.text] : []));
const sheet = (v: 'draft-plan' | 'registered-plan' | 'block-plan', src: ExportSource) => { const f = formalSheet(v, src, PAPER, defaultSheetOptions()) as FormalSheet | FormalSheetError; if (!('drawing' in f)) throw new Error(JSON.stringify(f)); return f; };
const make = (d: Doc) => { const { roads, fabric } = layoutOf(d, true); return { doc: d, roads, fabric, src: exportSourceFrom(d, roads, fabric, null)! }; };

describe('one plan, every document', () => {
  let p: ReturnType<typeof make>;
  beforeAll(() => { p = make(doc()); }, 60_000);

  it('counts undecided land alike in the schedule and on the Check step, a piece that runs all the way round another included', () => {
    const piece = p.fabric.remnants.findIndex((r) => undecided(r)), r = p.fabric.remnants[piece]!, at = r.polygon.outer[0]!;
    const holed = { ...p.fabric, remnants: p.fabric.remnants.map((x, i) => (i === piece ? { ...x, polygon: { outer: x.polygon.outer, holes: [ring(at.x, at.y, at.x + 1, at.y + 1)] } } : x)) };
    const listed = landToSettle(itemsToFix(holed)).flatMap((g) => g.pieces).map((x) => x.piece), all = holed.remnants.flatMap((x, i) => (undecided(x) && polygonArea(x.polygon) >= 0.1 ? [i] : []));
    expect(listed).toContain(piece); expect([...listed].sort((a, b) => a! - b!)).toEqual(all);
  });
  it('leaves homes blank where nobody has said, and for a park', () => {
    const units = blockUnitsOf(p.fabric); expect(units.ud).toBeNull(); expect('pk' in units).toBe(false);
  });
  it('gives every street and block one name on every sheet and in the files', () => {
    const blocks = planBlocks({ ...p.fabric }, p.roads.remnants), names = [...streetNames(p.doc.streets).values()];
    expect(blocks.length).toBeGreaterThan(2);
    const drawn: [string, string[]][] = [['concept', words(buildExport(p.src, PAPER).drawing.entities)], ...(['draft-plan', 'registered-plan', 'block-plan'] as const).map((v): [string, string[]] => [v, words(sheet(v, p.src).drawing.entities)])];
    for (const [sheetName, t] of drawn) {
      for (const n of names) expect(t.some((x) => x.toUpperCase().includes(n.toUpperCase())), `${n} on ${sheetName}`).toBe(true);
      const all = t.join('\n');
      for (const b of blocks.filter((x) => polygonArea(x.polygon) > 1500)) expect(new RegExp(`\\b${b.number}\\b`).test(all), `block ${b.number} on ${sheetName}`).toBe(true);
    }
    const gis = gisLayerSet(p.doc, p.src), of = (id: string) => gis.layers.find((l) => l.id === id)?.features ?? [];
    expect(of('centrelines').map((f) => f.attrs.name)).toEqual(p.roads.roads.map((r) => streetNames(p.doc.streets).get(r.id)));
    const numbers = ['remnants', 'open_space', 'walkways'].flatMap((l) => of(l).map((f) => f.attrs.block_no)).filter((n) => n !== null);
    expect(new Set(numbers)).toEqual(new Set(blocks.map((b) => b.number)));
    expect(of('lots').map((f) => f.attrs.number)).toEqual(p.fabric.lots.map((l) => l.number));
  });

  it('accounts for the whole site in the schedules, with the homes of the plan', () => {
    const rows = buildExport(p.src, PAPER).schedule!;
    const homes = homesOf(p.fabric, null), block = homesLedger(p.fabric);
    expect(block.reduce((n, b) => n + (b.homes ?? 0), 0)).toBe(homes.units);
    expect(block.reduce((n, b) => n + (b.homes === null ? 0 : b.areaM2), 0) / 10000).toBeCloseTo(homes.netHa, 6);
    expect(rows.total.area).toBeCloseTo(polygonArea(polygon(SITE)), 0);
    expect(rows.total.units).toBe(homes.units);
  });

  it('keeps a mixed-use block as land for homes whether or not a building is drawn on it', () => {
    const land = (f: typeof p.fabric) => { const h = homesOf(f, null); return h.netHa + h.openHa; }, whole = land(p.fabric);
    const given = make(doc(10)).fabric, none = make(doc(0)).fabric, open = make(doc(undefined, true)).fabric;
    for (const f of [given, none, open]) expect(land(f)).toBeCloseTo(whole, 6);
    expect(homesOf(none, null).openHa).toBe(0); // None is a number the person gave: its land counts, and its homes are none.
    expect(homesLedger(none).find((b) => b.id === 'mu')).toMatchObject({ homes: 0 });
    expect(homesOf(open, null).openHa).toBeCloseTo(polygonArea(open.placed!.find((b) => b.id === 'mu')!.polygon) / 10000, 6);
    expect(homesLedger(open).find((b) => b.id === 'mu')).toMatchObject({ homes: null, from: 'not set' });
  }, 60_000);

  it('keeps the letters of the other streets when one is added, removed or named, through undo and reload', () => {
    const st = useStore.getState;
    useStore.setState({ doc: doc(), undoStack: [], redoStack: [] });
    const name = (id: string) => streetNames(st().doc.streets).get(id);
    st().run('Delete street', { streets: st().doc.streets.filter((s) => s.id !== 'a') });
    expect([name('b'), name('c')]).toEqual(['Street B', 'Street C']);
    st().run('Add street', { streets: [...st().doc.streets, { id: 'd', points: [pt(0, 80), pt(140, 80)], roadClass: 'minor-local' }] });
    expect(name('d')).toBe('Street A');
    st().nameStreet('b', 'Mill Lane');
    expect(name('b')).toBe('Mill Lane');
    const again = migrateDoc(JSON.parse(JSON.stringify(st().doc)));
    expect([...streetNames(again.streets)]).toEqual([...streetNames(st().doc.streets)]);
    st().nameStreet('b', ' ');
    expect(name('b')).toBe('Street B');
    st().undo(); st().undo(); st().undo(); st().undo();
    expect([name('a'), name('b'), name('c')]).toEqual(['Street A', 'Street B', 'Street C']);
  });
});
