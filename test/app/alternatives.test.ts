import { describe, expect, it } from 'vitest';
import { pt, rect } from '../../src/geometry/index.ts';
import { AIMS, alternative, outcomeOf, waitingOn, whyAlike } from '../../src/app/alternatives.ts';
import { blockMixOf, blocksWithProgram, freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { DRIVEWAYS, measuresOf, NEAR_HOMES, WAYS } from '../../src/app/measures.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { readProject, writeProject } from '../../src/app/projectFile.ts';

/** An invented site with a main street across it, three streets beside that, and three up it. */
const start: Doc = migrateDoc({ ...freshDoc(), mode: 'subdivision', boundary: rect(0, 0, 300, 390).outer, streets: [
  ...[10, 150, 290].map((x, i) => ({ id: `m${i}`, points: [pt(x, 0), pt(x, 390)], roadClass: 'local' })), ...[50, 145, 240, 335].map((y, i) => ({ id: `s${i}`, points: [pt(10, y), pt(290, y)], roadClass: i === 0 ? 'collector' : 'local', keep: i === 0 })),
] } as Doc);
const first = layoutOf(start, true), doc: Doc = { ...start, zones: blocksWithProgram(start.zones, start.boundary, first.roads.blocks) };
const figures = (d: Doc) => { const { roads, fabric } = layoutOf(d); return measuresOf(d, roads, fabric); };
const made = (id: string) => { const a = alternative(doc, id); if ('not' in a) throw new Error(a.not); return a; };
const base = figures(doc);

describe('alternatives that differ on purpose (SPEC 24.6)', () => {
  it('each keeps the streets, the blocks and everything fixed, and says what it changes', () => {
    for (const a of AIMS) { const r = alternative(doc, a.id); if ('not' in r) { expect(r.not).not.toBe(''); continue; } expect(r.doc.streets).toBe(doc.streets); expect(r.doc.planned).toBe(doc.planned); expect(r.doc.openSpace).toBe(doc.openSpace); expect(r.doc.handLots).toBe(doc.handLots); expect(r.changes[0]).toMatch(/\d|quarter/); }
  });
  it('each says whether it did what it set out to do, and says so when it did not', () => {
    for (const id of ['near', 'more']) expect(outcomeOf(id, base, figures(made(id).doc)), id).toMatchObject({ met: true });
    for (const a of AIMS) expect(outcomeOf(a.id, base, base), a.id).toMatchObject({ met: false });
    expect(outcomeOf('near', { [NEAR_HOMES]: 52 }, { [NEAR_HOMES]: 56 })).toEqual({ met: false, said: 'Not achieved, and it went the other way. Attached homes are, on average, this far from a park, shops or main street: 52 m before, 56 m here.' });
    expect(outcomeOf('lanes', { units: 4 }, { [DRIVEWAYS]: 3 })!.met).toBeNull();
  }, 60000);
  it('attached homes stand nearer to parks and shops, with about the same mix', () => {
    const m = figures(made('near').doc);
    expect(m[NEAR_HOMES]!).toBeLessThan(base[NEAR_HOMES]! * 0.9);
    expect(Math.abs(m['homes in total']! / base['homes in total']! - 1)).toBeLessThan(0.12);
  }, 60000);
  it('more homes gives more homes, and rear lanes take driveways off the main street', () => {
    expect(figures(made('more').doc)['homes in total']!).toBeGreaterThan(base['homes in total']!);
    const lanes = figures(made('lanes').doc); expect(lanes[WAYS]!).toBeGreaterThan(base[WAYS]! + 100); expect(lanes[DRIVEWAYS]!).toBeLessThanOrEqual(base[DRIVEWAYS]!);
  }, 60000);
  it('leaves a mix the person gave a block, and says so', () => {
    const id = doc.zones.children[0]!.id, own = { ...doc, zones: { ...doc.zones, children: doc.zones.children.map((c) => (c.id === id ? { ...c, program: { ...c.program!, params: { mix: { basis: 'homes', parts: { semi: 100 } } } } } : c)) } } as Doc, r = alternative(own, 'mixed');
    if ('not' in r) throw new Error(r.not);
    expect(blockMixOf(r.doc.zones.children[0]!)).toEqual({ basis: 'homes', parts: { semi: 100 } }); expect(r.changes.join(' ')).toMatch(/1 block keeps the mix you gave it/);
  });
  it('says plainly that two plans are nearly the same, and what holds them', () => {
    const a = { doc, m: base, name: 'A' }, t = whyAlike(a, { ...a, name: 'B', changes: ['Blocks longer than 120 m get a walkway.'] });
    expect(t).toMatch(/B is nearly the same plan as A/); expect(t).toMatch(/7 of 7 streets/); expect(t).toMatch(/That changed little/);
    expect(whyAlike(a, { doc: made('more').doc, m: figures(made('more').doc), name: 'C' })).toBeNull();
  }, 60000);
  it('counts what others must confirm apart, and a walking-only access as no permission to cross', () => {
    const access = [{ id: 'a', at: pt(300, 100), externalClass: 'local', movement: 'pedestrian' as const, approval: 'approved' as const }, { id: 'b', at: pt(150, 0), externalClass: 'collector', movement: 'full' as const }];
    const w = waitingOn({ ...doc, accessPoints: access, openSpace: [{ id: 'k', ring: rect(295, 70, 300, 130).outer, use: 'conservation', source: 'user', standing: 'study' }] });
    expect(w).toHaveLength(3); expect(w[0]).toMatch(/^1 access point without permission/); expect(w[1]).toMatch(/walking only does not give permission/); expect(w[2]).toMatch(/still to be studied/);
    expect(waitingOn(doc)).toEqual([]);
  });
  it('a project file keeps the goals and the figures of a scenario, but not figures for one changed outside Plot', () => {
    const s = { id: 's1', name: 'A', savedAt: '2026-12-28T00:00:00.000Z', snapshot: doc, measures: base, aim: 'near', changes: ['x'] }, text = writeProject(doc, [s], [], new Date(0), null, [], { lots: 'more' }), back = readProject(text);
    expect(back.goals).toEqual({ lots: 'more' }); expect(back.scenarios[0]).toMatchObject({ measures: base, aim: 'near', changes: ['x'] });
    const raw = JSON.parse(text) as { scenarios: { name: string }[] }; raw.scenarios[0]!.name = 'B'; expect(readProject(JSON.stringify(raw)).scenarios[0]!.measures).toBeUndefined();
  });
});
