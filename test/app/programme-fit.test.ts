/** What the plan is for guides a redesign (SPEC 26.8), and a chosen layout lasts (26.9). Every site here is invented. */
import { describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt, type Pt } from '../../src/geometry/index.ts';
import { rulesMark, sanitiseDesigns, toLookAt, unkept } from '../../src/app/acceptedDesigns.ts';
import { holdDesigns } from '../../src/app/heldDesigns.ts';
import { acceptLocal, inOrder, localTries, setsAside, shiftTries, tryLocal, type LocalOption } from '../../src/app/localRedesign.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { computeFabric, layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (w: number, h: number, x = 0, y = 0): Pt[] => [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)], base = layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc;
const site = (boundary: Pt[], streets: object[], extra: object = {}, planned: { id: string; item: string; use: string; ring: Pt[]; keep: boolean }[] = []): Doc => {
  const d = migrateDoc({ ...base, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned, brief: planned.map((p) => ({ id: p.item, use: p.use, count: 1, area: polygonArea(polygon(p.ring)) })), openSpace: [], boundary, streets, ...extra } as never);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) };
};
const S = (id: string, a: Pt, b: Pt, roadClass = 'minor-local', extra: object = {}) => ({ id, points: [a, b], roadClass, ...extra });
/** Rear lanes on, and how firm they and the main street are. */
const lanes = (need?: string, mainDrives?: string) => ({ engineeringId: 'street-standards/vaughan', principles: { ...base.principles, lanes: { ...base.principles.lanes, on: true, ...(need ? { need } : {}), ...(mainDrives ? { mainDrives } : {}) } } });
const beside = (need?: string, mainDrives?: string) => site(box(160, 137), [S('s', pt(0, 0), pt(160, 0), 'collector'), S('w', pt(0, 0), pt(0, 137), 'local'), S('e', pt(160, 0), pt(160, 137), 'local')], lanes(need, mainDrives), [{ id: 'p1', item: 'i1', use: 'park', ring: box(70, 60, 45, 77), keep: true }]);
type Sub = ReturnType<typeof layoutOf>;
const deepest = (s: Sub) => [...s.fabric.lots].sort((a, b) => b.depth - a.depth)[0]!.id;
const tryAll = (d: Doc, sub: Sub, only: RegExp) => { let k = 0; const at = deepest(sub); return localTries(d, sub, at, () => `n${++k}`).tries.filter((t) => only.test(t.title)).map((t) => tryLocal(d, sub, at, t)).filter((x): x is LocalOption => !('why' in x)); };

describe('rear lanes as a requirement, a preference and an open question', () => {
  // A street beside the park uses the land best on these figures alone, and takes every home off its lane.
  const read = (need?: string, main?: string) => { const d = beside(need, main), o = tryAll(d, layoutOf(d), /^Street beside/); expect(o.length).toBe(1); return o[0]!; };
  it('is not recommended where lanes are required, and says what it costs in figures', () => {
    const o = read('must', 'open'), f = o.fit.find((x) => x.id === 'lanes')!; expect(o.now.laneHomes).toBeGreaterThan(0); expect(o.then.laneHomes).toBeLessThan(o.now.laneHomes); expect(o.then.lots).toBeGreaterThanOrEqual(o.now.lots);
    expect(f).toMatchObject({ firm: 'must', away: true }); expect(f.said).toMatch(/not met/); expect(setsAside(o)).toBe(true); expect(o.fit.find((x) => x.id === 'drives')).toMatchObject({ firm: 'open' });
  }, 60_000);
  it('is offered, and named as a departure, where lanes are preferred', () => { const o = read(); expect(o.fit.find((x) => x.id === 'lanes')).toMatchObject({ firm: 'prefer', away: true }); expect(setsAside(o)).toBe(false); }, 60_000);
  it('comes last, even against a layout that uses less land', () => {
    const o = read('must', 'must'), kept = { ...o, title: 'kept', fit: [], then: { ...o.then, undecided: 5000 } }; expect(inOrder([o, kept]).map((x) => x.title)).toEqual(['kept', o.title]);
  }, 60_000);
  it('keeps the settings with the project, and drops ones it does not know', () => {
    const d = migrateDoc({ ...base, ...lanes('must', 'nonsense') } as never); expect(d.principles.lanes.need).toBe('must'); expect(d.principles.lanes.mainDrives).toBeUndefined(); expect('need' in migrateDoc({ ...base } as never).principles.lanes).toBe(false);
  });
});

describe('a street moved in place of one added', () => {
  const two = (extra: object = {}) => site(box(200, 201.5), [S('w', pt(0, 0), pt(0, 201.5)), S('e', pt(200, 0), pt(200, 201.5)), S('s', pt(0, 0), pt(200, 0)), S('m', pt(0, 124.5), pt(200, 124.5), 'minor-local', extra), S('n', pt(0, 201.5), pt(200, 201.5))]);
  const run = (d: Doc) => { const sub = layoutOf(d), at = deepest(sub), p = shiftTries(d, sub, at); return { d, sub, p, got: p.tries.map((t) => tryLocal(d, sub, at, t)).filter((x): x is LocalOption => !('why' in x)) }; };
  it('settles both blocks with no more street, and is taken up as it was looked at', () => {
    const { d, sub, got } = run(two()), o = got[0]!; expect(o.kind).toBe('shift'); expect(o.then.street).toBeLessThan(o.now.street + 5); expect(o.then.undecided + o.then.deep).toBeLessThan((o.now.undecided + o.now.deep) / 4); 
    // The land is put to use; the number of lots is not the aim and moves by a few with the housing mix.
    expect(o.then.lots).toBeGreaterThan(o.now.lots * 0.95); expect(o.then.poor + o.then.relief).toBeLessThanOrEqual(o.now.poor + o.now.relief); expect(setsAside(o)).toBe(false);
    const a = acceptLocal(d, sub, o)!; expect(a).not.toBeNull(); expect(a.fabric.lots.length).toBe(o.then.lots);
  }, 60_000);
  it('is a decision to set aside where the person fixed the street', () => { const o = run(two({ keep: true })).got[0]!; expect(o.fit.find((f) => f.id === 'street:m')).toMatchObject({ firm: 'decided', away: true }); expect(setsAside(o)).toBe(true); }, 60_000);
});

describe('a layout the person chose', () => {
  // Two blocks with a street between them; the deep one is laid out again and taken up.
  const d = site(box(180, 207.5), [S('s', pt(0, 0), pt(180, 0)), S('m', pt(0, 118), pt(180, 118)), S('n', pt(0, 207.5), pt(180, 207.5))]), sub = layoutOf(d), o = tryAll(d, sub, /^Four rows/)[0]!, a = acceptLocal(d, sub, o, { id: 'd1', date: '2026-01-02' })!, next = { ...d, ...a.patch } as Doc;
  const inBlock = (f: Sub['fabric']) => f.lots.filter((l) => l.polygon.outer.every((p) => p.y < 118)).map((l) => ({ n: l.number, p: l.polygon.outer }));
  const again = (x: Doc) => { const q = { ...layoutRequest(x).request, designs: a.fabric.designs! }, { designs: _, ...plain } = q; return holdDesigns(q, computeFabric(plain)); };
  it('is kept with the project: what, when, on which land and under which rules', () => {
    expect(next.designs).toHaveLength(1); expect(next.designs[0]).toMatchObject({ id: 'd1', date: '2026-01-02', title: o.title, lots: o.then.lots, rules: rulesMark(next) }); expect(sanitiseDesigns(JSON.parse(JSON.stringify(next.designs)))).toEqual(next.designs); expect(unkept(next, a.fabric)).toEqual([]);
  });
  it('stays lot for lot, with its numbers, when the housing mix changes elsewhere', () => {
    const other = { ...next, lotMix: { ...next.lotMix, typologies: next.lotMix.typologies.map((t, i) => ({ ...t, share: i ? 0 : 1 })) } }, f = again(other); expect(f.designs).toHaveLength(1); expect(inBlock(f)).toEqual(inBlock(a.fabric)); expect(unkept(other, f)).toEqual([]); expect(f.lots.some((l) => l.polygon.outer.every((p) => p.y > 118))).toBe(true);
    const land = [...f.lots.map((l) => l.polygon), ...f.remnants.map((r) => r.polygon)].reduce((n, p) => n + polygonArea(p), 0), was = [...a.fabric.lots.map((l) => l.polygon), ...a.fabric.remnants.map((r) => r.polygon)].reduce((n, p) => n + polygonArea(p), 0); expect(land).toBeCloseTo(was, 0);
  }, 60_000);
  it('is named, not dropped, when a street of its own is moved or a rule changes', () => {
    const moved = { ...next, streets: next.streets.map((s) => (s.id === 'm' ? { ...s, points: s.points.map((p) => pt(p.x, p.y - 6)) } : s)) }, f = again({ ...moved, zones: blocksWithProgram(moved.zones, moved.boundary, layoutRequest(moved, true).roads.blocks) }); expect(f.designs).toBeUndefined(); expect(unkept(moved, f).map((u) => u.design.id)).toEqual(['d1']); expect(unkept(moved, f)[0]!.why).toMatch(/street or a block/);
    // Since 2026-12-30 a changed rule does not lay it out again (SPEC 26.9): the plan keeps it and lists it to look at. A project with no lots of its own for it still cannot.
    const other = { ...next, maxLotDepth: 40 }; expect(toLookAt(other, layoutOf(other).fabric).map((u) => u.design.id)).toEqual(['d1']);
    expect(unkept({ ...other, designs: other.designs.map(({ record: _, ...q }) => q) }, { designs: [] })[0]!.why).toMatch(/rules/);
  }, 60_000);
  it('is a decision a later redesign of the same block has to set aside', () => {
    const at = a.fabric.lots.find((l) => l.polygon.outer.every((p) => p.y < 118))!.id, s2 = { roads: a.roads, fabric: a.fabric }, t = localTries(next, s2, at).tries.find((x) => /^Back-to-back/.test(x.title))!, r = tryLocal(next, s2, at, t);
    if (!('why' in r)) { expect(r.fit.some((f) => f.id === 'design:d1' && f.firm === 'decided')).toBe(true); expect(setsAside(r)).toBe(true); }
  }, 60_000);
});
