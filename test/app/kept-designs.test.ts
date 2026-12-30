/** A layout the person chose is in the project, and can be put back with no stored calculation (SPEC 26.9). The site is invented. */
import { beforeAll, describe, expect, it } from 'vitest';
import { textHash } from '../../src/core/textHash.ts';
import { polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { keptNow, toLookAt, unkept, withRecords, type AcceptedDesign } from '../../src/app/acceptedDesigns.ts';
import { acceptLocal, localTries, tryLocal, type LocalOption } from '../../src/app/localRedesign.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { zoningChange } from '../../src/app/rulesets.ts';
import { layoutOf, layoutRequest, scenarioOf } from '../../src/app/subdivide.ts';
import { useStore } from '../../src/app/store.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number): Pt[] => [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)], base = layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc, S = (id: string, a: Pt, b: Pt) => ({ id, points: [a, b], roadClass: 'minor-local' });
type Sub = ReturnType<typeof layoutOf>;
/** The deep block is south of the street at 118 m, and is laid out again and taken up. */
const south = (f: Sub['fabric']) => f.lots.filter((l) => l.polygon.outer.every((p) => p.y < 118)).map((l) => ({ n: l.number, type: l.typology, ring: l.polygon.outer }));
let d: Doc, sub: Sub, o: LocalOption, next: Doc, shown: Sub;
beforeAll(() => {
  const made = migrateDoc({ ...base, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned: [], brief: [], openSpace: [], boundary: box(180, 207.5), streets: [S('s', pt(0, 0), pt(180, 0)), S('m', pt(0, 118), pt(180, 118)), S('n', pt(0, 207.5), pt(180, 207.5))] } as never);
  d = { ...made, zones: blocksWithProgram(made.zones, made.boundary, layoutRequest(made).roads.blocks) }; sub = layoutOf(d);
  const at = [...sub.fabric.lots].sort((a, b) => b.depth - a.depth)[0]!.id, t = localTries(d, sub, at, () => 'n1').tries.find((x) => /^Four rows/.test(x.title))!;
  o = tryLocal(d, sub, at, t) as LocalOption; const a = acceptLocal(d, sub, o, { id: 'd1', date: '2026-01-02' })!;
  next = { ...d, ...a.patch } as Doc; shown = { roads: a.roads, fabric: a.fabric };
}, 60_000);
const reopened = (x: Doc): Doc => migrateDoc(JSON.parse(JSON.stringify(x)));
const without = (x: Doc): Doc => ({ ...x, designs: x.designs.map(({ record: _, ...r }): AcceptedDesign => r) });
/** Everything on the land, by what it is. */
const land = (f: Sub['fabric']) => [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)].reduce((n, p) => n + polygonArea(p), 0);

describe('a layout the person chose, from the project alone', () => {
  it('differs from what would be laid out there', () => { expect(south(sub.fabric)).not.toEqual(south(shown.fabric)); expect(south(shown.fabric).length).toBeGreaterThan(10); });
  it('comes back lot for lot when the project is saved and opened with no finished plan', () => {
    const f = layoutOf(reopened(next)).fabric; expect(south(f)).toEqual(south(shown.fabric)); expect(f.designs?.map((x) => x.id)).toEqual(['d1']); expect(unkept(next, f)).toEqual([]); expect(toLookAt(next, f)).toEqual([]);
  }, 60_000);
  it('is on the plan a version, a comparison and an export measure', () => { const m = scenarioOf(reopened(next)).measures; expect(m.lots).toBe(shown.fabric.lots.length); expect(m.lots).not.toBe(scenarioOf(d).measures.lots); }, 60_000);
  it('stays when something else is edited after it is opened', () => {
    const f = layoutOf(reopened({ ...next, lotMix: { ...next.lotMix, typologies: next.lotMix.typologies.map((t, i) => ({ ...t, share: i ? 0 : 1 })) } })).fabric; expect(south(f)).toEqual(south(shown.fabric)); expect(f.lots.some((l) => l.polygon.outer.every((p) => p.y > 118))).toBe(true);
  }, 60_000);
  it('is undone and redone with the project, whatever results are kept', () => {
    const st = useStore.getState; useStore.setState({ doc: d }); st().takeUp('Four rows', { patch: { designs: next.designs, zones: next.zones, ...o.patch }, roads: shown.roads, fabric: shown.fabric });
    expect(st().doc.designs).toHaveLength(1); st().undo(); expect(st().doc.designs).toHaveLength(0); expect(south(layoutOf(st().doc).fabric)).toEqual(south(sub.fabric)); st().redo(); expect(south(layoutOf(st().doc).fabric)).toEqual(south(shown.fabric));
  }, 60_000);
});

describe('a project from before its chosen layouts were kept in it', () => {
  it('says which cannot be put back, and why', () => { const x = reopened(without(next)), f = layoutOf(x).fabric; expect(f.unheld).toEqual(['d1']); expect(unkept(x, f)[0]!.why).toMatch(/lots are not in this project/); expect(unkept(x, f)[0]!.back).toBeUndefined(); expect(f.notes.join(' ')).toMatch(/laid out again/); }, 60_000);
  it('takes the lots in from the finished plan it was saved with, and has them from then on', () => {
    const x = withRecords(reopened(without(next)), shown.fabric.designs); expect(south(layoutOf(reopened(x)).fabric)).toEqual(south(shown.fabric)); expect(withRecords(x, shown.fabric.designs)).toBe(x);
  }, 60_000);
  it('takes nothing from a plan made under other rules', () => { const x = without({ ...next, maxLotDepth: 40 }); expect(withRecords(x, shown.fabric.designs)).toBe(x); });
  it('reads a choice whose mark was made before the by-law was in it', () => {
    // As written before 2026-12-30: everything but the by-law.
    const old = textHash(JSON.stringify([next.lotMix.typologies.map(({ share: _, ...t }) => t), next.maxLotDepth, next.principles.lanes.on, next.principles.lanes.width, !!next.principles.lanes.streetsOnly, next.principles.midblock, next.settings, [next.zones.rules ?? null]]));
    const x = withRecords({ ...without(next), designs: without(next).designs.map((q) => ({ ...q, rules: old })) }, shown.fabric.designs); expect(x.designs[0]!.record).toBeDefined(); expect(toLookAt(x, layoutOf(x).fabric)).toEqual([]);
  }, 60_000);
  it('is small enough to save with a project', () => { const n = JSON.stringify(next.designs[0]!.record).length; expect(n / next.designs[0]!.record!.laid.lots.length).toBeLessThan(2500); });
  it('reads a record whole or not at all', () => {
    const r = next.designs[0]!.record!, bad = [{ ...r, laid: { ...r.laid, lots: [...r.laid.lots, null] } }, { ...r, land: [] }, { ...r, laid: { ...r.laid, lots: r.laid.lots.map((l, i) => (i ? l : { ...l, polygon: { outer: [pt(0, 0), pt(1, 0), { x: 1, y: null }], holes: [] } })) } }, 'x', { ...r, laid: undefined }];
    for (const record of bad) { const x = migrateDoc(JSON.parse(JSON.stringify({ ...next, designs: [{ ...next.designs[0], record }] }))); expect(x.designs).toHaveLength(1); expect(x.designs[0]!.record).toBeUndefined(); }
  });
});

describe('a requirement that changes after the choice', () => {
  /** The by-law alone: a town's street standards change the land as well, and that is another case. */
  const under = (x: Doc, id: string): Doc => ({ ...x, zoningId: id });
  it.each(['vaughan-001-2021', 'hamilton-05-200', 'clarington-84-63', 'richmond-hill-93-25', 'kitchener-2019-051'])('keeps every lot where it was under another by-law, and names what is no longer met: %s', (id) => {
    const x = under(reopened(next), id), f = layoutOf(x).fabric, own = f.lots.filter((l) => south(f).some((s) => s.n === l.number)); expect(south(f)).toEqual(south(shown.fabric)); expect(land(f)).toBeCloseTo(land(shown.fabric), 0); expect(unkept(x, f)).toEqual([]);
    const [look] = toLookAt(x, f); expect(look!.design.id).toBe('d1');
    // Every lot is measured by the by-law in force, and each rule named is one its lots are short of.
    expect(own.every((l) => Object.values(l.requirements).every((q) => !/569-2013/.test(q.citation.document)))).toBe(true); expect(own.some((l) => l.violations.some((v) => !v.unconfirmed))).toBe(look!.missed.length > 0);
    for (const m of look!.missed) if (m.ruleId !== 'type') expect(own.filter((l) => l.violations.some((v) => v.ruleId === m.ruleId)).length).toBeGreaterThanOrEqual(m.lots);
    const k = { ...x, designs: keptNow(x, 'd1', f.designs) }, g = layoutOf(reopened(k)).fabric; expect(toLookAt(k, g)).toEqual([]); expect(south(g)).toEqual(south(shown.fabric)); expect(g.lots.map((l) => l.violations.length)).toEqual(f.lots.map((l) => l.violations.length));
  }, 60_000);
  it('names the choice where the town brings its own streets, which take some of the land', () => { const x = { ...next, ...zoningChange(next, 'vaughan-001-2021') } as Doc, f = layoutOf(x).fabric; expect([...(f.designs ?? []).map((q) => q.id), ...unkept(x, f).map((u) => u.design.id)]).toEqual(['d1']); }, 60_000);
  it('names what a wider least frontage on the zoning map makes of them, lot by lot', () => {
    const x = { ...next, lotMix: { ...next.lotMix, typologies: next.lotMix.typologies.map((t) => (t.kind === 'detached' ? { ...t, labelFrontage: 18 } : t)) } }, f = layoutOf(reopened(x)).fabric, short = f.lots.filter((l) => south(f).some((s) => s.n === l.number) && l.violations.some((v) => v.ruleId === 'lot.frontage.min' && v.required === 18));
    expect(south(f)).toEqual(south(shown.fabric)); expect(short.length).toBeGreaterThan(0); expect(toLookAt(x, f)[0]!.missed.find((m) => m.ruleId === 'lot.frontage.min')).toMatchObject({ lots: short.length }); expect(short.every((l) => l.status === 'relief')).toBe(true);
  }, 60_000);
  it('says so when everything is still met', () => { const x = { ...next, maxLotDepth: 44 }, f = layoutOf(x).fabric; expect(south(f)).toEqual(south(shown.fabric)); expect(toLookAt(x, f)[0]!.missed).toEqual([]); }, 60_000);
  it('keeps a type of home that has left the housing mix', () => {
    const used = new Set(south(shown.fabric).map((l) => l.type)), x = { ...next, lotMix: { ...next.lotMix, typologies: next.lotMix.typologies.filter((t) => !used.has(t.id) || used.size === next.lotMix.typologies.length && t !== next.lotMix.typologies[0]) } };
    if (!x.lotMix.typologies.length) return; const f = layoutOf(reopened(x)).fabric; expect(south(f)).toEqual(south(shown.fabric)); expect(toLookAt(x, f)).toHaveLength(1);
  }, 60_000);
});

describe('a change to the land itself', () => {
  it('lays it out again when something else is asked of it, names it, and can put it back', () => {
    const at = pt(90, 59), x = migrateDoc({ ...next, areaMixes: [{ id: 'am', at, mix: { parts: { [next.lotMix.typologies[0]!.id]: 1 }, basis: 'units' } }] } as never), f = layoutOf(x).fabric, [u] = unkept(x, f);
    expect(f.designs).toBeUndefined(); expect(u!.why).toMatch(/asked for on this land/); expect(u!.back).toBe(true); const back = { ...x, designs: keptNow(x, 'd1', f.designs) }; expect(south(layoutOf(reopened(back)).fabric)).toEqual(south(shown.fabric));
  }, 60_000);
  it('names it when a street moves, and has it again when the street goes back', () => {
    const moved = { ...next, streets: next.streets.map((s) => (s.id === 'm' ? { ...s, points: s.points.map((p) => pt(p.x, p.y - 6)) } : s)) }, f = layoutOf(moved, true).fabric; expect(f.designs).toBeUndefined(); expect(unkept(moved, f)[0]!.why).toMatch(/street or a block/); expect(unkept(moved, f)[0]!.back).toBeUndefined();
    expect(south(layoutOf({ ...moved, streets: next.streets }, true).fabric)).toEqual(south(shown.fabric));
  }, 60_000);
});
