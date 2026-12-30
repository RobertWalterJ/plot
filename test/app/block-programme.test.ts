/**
 * The housing programme of each block (SPEC 26.17): an edit to one block, or a layout chosen for it, leaves the lots of the
 * others as they are, from the project alone. The sites are invented; the first is from the review of 2026-12-30.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { intersection, labelPoint, pointInPolygon, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { cleanProgramme, keepShares, programmeAsked, sharedOutAgain, withProgramme } from '../../src/app/blockProgramme.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { acceptLocal, localTries, tryLocal } from '../../src/app/localRedesign.ts';
import { layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { layoutStreets } from '../fabricChecks.ts';

const turn = (p: Pt) => pt(p.x * Math.cos(0.15) - p.y * Math.sin(0.15), p.x * Math.sin(0.15) + p.y * Math.cos(0.15)), at = (...ps: Pt[]) => ps.map(turn);
const S = (id: string, a: Pt, b: Pt) => ({ id, points: at(a, b), roadClass: 'minor-local', keep: true }), box = (x: number, y: number, X: number, Y: number) => at(pt(x, y), pt(X, y), pt(X, Y), pt(x, Y));
const base = layoutStreets([pt(0, 0), pt(300, 0), pt(300, 300), pt(0, 300)], [], 'curvilinear', 'grid').doc;
const made = (more: Partial<Record<keyof Doc, unknown>>): Doc => { const d = migrateDoc({ ...base, mode: 'subdivision', accessPoints: [], openSpace: [], planned: [], brief: [], ...more } as never); return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutRequest(d).roads.blocks) }; };
type Sub = ReturnType<typeof layoutOf>;
const site = () => made({ blockShares: true, boundary: box(0, 0, 300, 220), streets: [S('n', pt(0, 120), pt(300, 120)), S('w', pt(140, 0), pt(140, 220))],
  planned: [{ id: 'p', item: 'k', use: 'park', ring: box(60, 50, 120, 100), keep: true }, { id: 's', item: 'j', use: 'school', ring: box(160, 140, 250, 200), keep: true }], brief: [{ id: 'k', use: 'park', count: 1, area: null }, { id: 'j', use: 'school', count: 1, area: null }] });
const out = (f: Sub['fabric'], land: readonly Polygon[] = []) => f.lots.filter((l) => totalArea(intersection([l.polygon], [...land])) <= l.area / 2).map((l) => `${l.typology} ${JSON.stringify(l.polygon.outer)}`).sort();

describe('blocks laid out each to its own programme', () => {
  let d: Doc, sub: Sub, held: Doc; beforeAll(() => { d = site(); sub = layoutOf(d); held = withProgramme(d, sub.fabric); }, 240_000);
  it('says what each block was cut to, and gives the same plan by it', () => {
    expect(sub.fabric.shares!.length).toBeGreaterThan(2); expect(programmeAsked(held)).toEqual(sub.fabric.shares);
    const again = layoutOf(migrateDoc(JSON.parse(JSON.stringify(held)))); expect(out(again.fabric)).toEqual(out(sub.fabric)); expect(withProgramme(held, again.fabric)).toBe(held);
  }, 240_000);
  it('leaves every other lot as it was when a redesigned block is taken up and the project is laid out afresh', () => {
    const piece = sub.fabric.remnants.findIndex((r) => !r.use && polygonArea(r.polygon) > 1000); let k = 0, taken = 0;
    for (const t of localTries(d, sub, piece, () => `n${++k}`).tries) {
      if (taken === 3) break;
      const o = tryLocal(d, sub, piece, t); if ('why' in o) continue; const a = acceptLocal(d, sub, o, { id: 'c', date: '' }); if (!a) continue;
      const land = o.land, afresh = layoutOf(migrateDoc(JSON.parse(JSON.stringify({ ...d, ...a.patch })))); taken++;
      expect(out(a.fabric, land), t.title).toEqual(out(sub.fabric, land)); expect(out(afresh.fabric), t.title).toEqual(out(a.fabric));
    }
    expect(taken).toBe(3);
  }, 300_000);
  it('leaves the other blocks as they are when one is given a mix of its own', () => {
    const own = held.zones.children.filter((z) => z.kind === 'block'), one = [...own].sort((a, b) => sub.fabric.lots.filter((l) => l.blockId === b.id).length - sub.fabric.lots.filter((l) => l.blockId === a.id).length)[0]!, land = [one.geometry];
    const next = layoutOf({ ...held, areaMixes: [{ id: 'm', at: labelPoint(one.geometry), mix: { basis: 'units', parts: { [held.lotMix.typologies[1]!.id]: 1 } }, street: 'n' }] } as never);
    expect(out(next.fabric, land)).toEqual(out(sub.fabric, land)); expect(out(next.fabric)).not.toEqual(out(sub.fabric));
  }, 240_000);
  it('is shared out again when the mix asked for changes, or the person asks', () => {
    const other = { ...held, lotMix: { ...held.lotMix, typologies: held.lotMix.typologies.map((t, i) => ({ ...t, share: i ? 0 : 1 })) } }; expect(programmeAsked(other)).toEqual([]);
    expect(new Set(layoutOf(other).fabric.lots.map((l) => l.typology)).size).toBe(1);
    const again = { ...held, ...sharedOutAgain(held) }; expect(programmeAsked(again)).toEqual([]); expect(again.programme!.again).toBe(1); expect(out(layoutOf(again).fabric)).toEqual(out(sub.fabric));
  }, 240_000);
  it('is read from the lots of a plan that says none, and from a file with parts missing', () => {
    const { shares: _, ...old } = sub.fabric, taken = withProgramme(d, old); expect(taken.programme!.blocks.length).toBe(new Set(sub.fabric.lots.map((l) => l.blockId)).size);
    for (const b of taken.programme!.blocks) { expect(Object.values(b.parts).reduce((n, v) => n + v, 0)).toBeCloseTo(1, 1); expect(held.zones.children.some((z) => pointInPolygon(b.at, polygon([...z.geometry.outer])))).toBe(true); }
    expect(cleanProgramme({ mix: 'x', blocks: [null, { at: { x: 1, y: null }, parts: { a: 1 } }, { at: { x: 1, y: 2 }, parts: { a: -1 } }, { at: { x: 1, y: 2 }, parts: { a: 1 } }] })).toEqual({ mix: 'x', again: 0, blocks: [{ at: { x: 1, y: 2 }, parts: { a: 1 } }] });
    expect(cleanProgramme('x')).toBeUndefined();
  });
  it('is a choice of the project: off, nothing is kept; turned on, blocks start from the lots they have', () => {
    const { blockShares: _, ...rest } = d, off = migrateDoc(JSON.parse(JSON.stringify({ ...rest, programme: held.programme }))), plan = layoutOf(off); expect(off.blockShares).toBeUndefined(); expect(off.programme).toBeUndefined();
    expect(plan.fabric.shares).toBeUndefined(); expect(withProgramme(off, plan.fabric)).toBe(off); expect(keepShares(held, false, sub.fabric)).toEqual({ blockShares: undefined, programme: undefined });
    const on = { ...off, ...keepShares(off, true, plan.fabric) } as Doc; expect(programmeAsked(on).length).toBe(new Set(plan.fabric.lots.map((l) => l.blockId)).size); const first = layoutOf(on);
    // The layout says a share for each part of a block it cuts: each block's own is among them, and the next layout changes nothing.
    for (const b of programmeAsked(on)) expect(first.fabric.shares!.map((x) => x.parts)).toContainEqual(b.parts);
    expect(out(layoutOf(withProgramme(on, first.fabric)).fabric)).toEqual(out(first.fabric));
  }, 240_000);
});
