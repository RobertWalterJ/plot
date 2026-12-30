/** A site that is not one piece of land is refused or named wherever it comes in, and nothing is laid out, measured or exported on it (SPEC 26.14). Every site here is invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { pt, polygon, type Pt } from '../../src/geometry/index.ts';
import { exportNow, exportSourceFrom } from '../../src/app/exportAction.ts';
import { faultsOnPlan } from '../../src/app/landAccount.ts';
import { curvedStreets, gridStreets } from '../../src/app/pattern.ts';
import { unkept } from '../../src/app/acceptedDesigns.ts';
import { readProject, writeProject } from '../../src/app/projectFile.ts';
import { addScenario } from '../../src/app/scenarios.ts';
import { useStore } from '../../src/app/store.ts';
import { computeScenario, layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { useUi } from '../../src/app/uiStore.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { blocksWithProgram, type Doc } from '../../src/app/docmodel.ts';
import { layoutStreets } from '../fabricChecks.ts';

const SIX = [pt(0, 0), pt(110, 7), pt(120, 70), pt(83, 100), pt(20, 93), pt(-7, 47)], CROSSED = [SIX[0], SIX[3], SIX[2], SIX[1], SIX[4], SIX[5]] as Pt[];
const laid: Doc = { ...layoutStreets(SIX, [{ id: 's', points: [pt(55, 3.5), pt(52, 96.7)], roadClass: 'minor-local' }] as never, 'curvilinear', 'grid').doc, mode: 'subdivision' }, sound: Doc = { ...laid, zones: blocksWithProgram(laid.zones, laid.boundary, layoutRequest(laid).roads.blocks) };
const st = useStore.getState, toast = () => useUi.getState().toast;
const file = (change: (d: Record<string, unknown>) => unknown) => { const raw = JSON.parse(writeProject(sound, addScenario([], 'First', sound), [])); return JSON.stringify({ ...raw, doc: change(raw.doc) }); };

describe('where an outline is drawn, moved, typed or opened', () => {
  beforeEach(() => { st().reset(); });
  it('refuses one that crosses itself when it is drawn, and keeps the points so the last can be taken back', () => {
    st().startDrawing(); CROSSED.forEach((p) => st().addDrawingPoint(p)); st().closeDrawing();
    expect(st().doc.boundary).toEqual([]); expect(st().drawing).toHaveLength(6); expect(JSON.stringify(toast())).toContain('crosses itself');
  });
  it('refuses a corner dragged across another side, and leaves the site as it was', () => {
    st().loadBoundary(SIX); st().commitBoundary('Move node', SIX.map((p, i) => (i === 1 ? pt(7, 133) : p)));
    expect(st().doc.boundary).toEqual(SIX); expect(JSON.stringify(toast())).toContain('crosses itself');
    st().commitBoundary('Move node', SIX.map((p, i) => (i === 1 ? pt(113, 3) : p))); expect(st().doc.boundary[1]).toEqual(pt(113, 3));
    st().loadBoundary(SIX.map((p) => pt(p.x * 3000, p.y * 3000))); expect(st().doc.boundary[1]).toEqual(pt(113, 3));
  });
  it('opens an earlier project that crosses itself, says so, and lets it be mended a corner at a time', () => {
    expect(st().openProject(file((d) => ({ ...d, boundary: CROSSED })), {})).toBe(true);
    expect(st().doc.boundary).toEqual(CROSSED); expect(JSON.stringify(toast())).toContain('crosses itself');
    const next = CROSSED.map((p, i) => (i === 1 ? SIX[1]! : p)); st().commitBoundary('Move node', next); expect(st().doc.boundary).toEqual(next);
    st().commitBoundary('Move node', SIX); expect(st().doc.boundary).toEqual(SIX);
    st().commitBoundary('Move node', CROSSED); expect(st().doc.boundary).toEqual(SIX);
  });
});

describe('nothing is made from such a site', () => {
  const bad = { ...sound, boundary: CROSSED };
  it('no streets, lots, parking or figures, each with the reason', () => {
    expect(() => layoutOf(bad)).toThrow('crosses itself'); expect(() => computeScenario(bad)).toThrow('crosses itself');
    expect(() => gridStreets(CROSSED, bad.principles.grid, 'minor-local')).toThrow('crosses itself');
    expect(() => curvedStreets(bad as never, {} as never, {} as never, [])).toThrow('crosses itself');
    expect(() => generateParking({ boundary: polygon(CROSSED) } as never)).toThrow('crosses itself');
  });
  it('no export, even with a plan laid out before, and the plan is named as wrong', async () => {
    const { roads, fabric } = layoutOf(sound);
    expect(exportSourceFrom(sound, roads, fabric, null)).not.toBeNull(); expect(exportSourceFrom(bad, roads, fabric, null)).toBeNull();
    expect(faultsOnPlan(sound, roads, fabric).faults).toEqual([]); expect(faultsOnPlan(bad, roads, fabric).faults.map((f) => f.title)).toContain('The site: its outline crosses itself');
    useStore.setState({ doc: bad, sub: { status: 'done', fabricStatus: 'done', roads, fabric } }); expect(await exportNow('geojson')).toContain('crosses itself');
  }, 60_000);
});

describe('a damaged project file', () => {
  it('is refused with the reason where a position is missing or no plan can lie there', () => {
    const at = (i: number, x: unknown) => (d: Record<string, unknown>) => ({ ...d, boundary: (d.boundary as Pt[]).map((p, k) => (k === i ? { ...p, x } : p)) }), far = (k: number) => (d: Record<string, unknown>) => ({ ...d, boundary: (d.boundary as Pt[]).map((p) => pt(p.x * k, p.y * k)) });
    expect(() => readProject(file(at(1, null)))).toThrow('no position for corner 2'); expect(() => readProject(file(at(0, 'ten')))).toThrow('no position for corner 1');
    expect(() => readProject(file(far(1e6)))).toThrow('coordinate system'); expect(() => readProject(file(far(3000)))).toThrow('Check its units');
    expect(() => readProject(file((d) => ({ ...d, streets: [{ id: 's', points: [{ x: 'ten', y: 0 }, { x: 5, y: 100 }], roadClass: 'minor-local' }] })))).toThrow('Street 1 has no position for point 1');
  });
  it('opens as before where nothing is lost: a corner twice, wound the other way, a street with one point', () => {
    for (const change of [(d: Record<string, unknown>) => ({ ...d, boundary: [SIX[0], ...SIX] }), (d: Record<string, unknown>) => ({ ...d, boundary: [...SIX].reverse() }), (d: Record<string, unknown>) => ({ ...d, streets: [{ id: 'z', points: [pt(5, 5)], roadClass: 'minor-local' }, ...(d.streets as object[])] })]) {
      const f = readProject(file(change)); expect(f.notes).toEqual([]); expect(f.scenarios).toHaveLength(1);
    }
  });
  it('leaves out a version that cannot be read, and says so', () => {
    const raw = JSON.parse(writeProject(sound, addScenario([], 'First', sound), [])); raw.scenarios[0].snapshot.boundary[0].x = null;
    const f = readProject(JSON.stringify(raw)); expect(f.scenarios).toEqual([]); expect(f.notes).toContain('1 version in the file could not be read.');
  });
  it('names a street of a type the road standards do not have, with what to do', () => {
    const d = readProject(file((x) => ({ ...x, streets: (x.streets as object[]).map((s) => ({ ...s, roadClass: 'motorway' })) }))).doc;
    expect(() => layoutOf(d)).toThrow(/street s is of the type "motorway"\. Choose another type/);
  });
});

describe('a chosen block layout whose lots are not to hand', () => {
  it('is said in the notes and listed with the true reason', async () => {
    const { rulesMark, askedMark } = await import('../../src/app/acceptedDesigns.ts'), land = [layoutOf(sound).roads.blocks[0]!.outer];
    const d = { ...sound, designs: [{ id: 'd1', title: 'Rows', date: '2026-01-02', land, rules: rulesMark(sound), asked: askedMark(sound, land), lots: 9, homes: 9 }] }, { fabric } = layoutOf(d);
    expect(fabric.unheld).toEqual(['d1']); expect(fabric.notes.join(' ')).toContain('not in this project'); expect(unkept(d, fabric)[0]!.why).toContain('not in this project');
    expect(layoutOf(sound).fabric.unheld).toBeUndefined();
    expect(unkept({ ...d, maxLotDepth: 31 }, layoutOf({ ...d, maxLotDepth: 31 }).fabric)[0]!.why).toMatch(/rules/);
  }, 60_000);
});
