/**
 * A layout may leave a fault it found, and never makes one (SPEC 26.14): when it is taken up, when it is put back, and in the
 * finished plan that is worked out from it. Every shape here is invented.
 */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { intersection, pointInPolygon, polygonArea, polygon, pt, rect, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { isLine } from '../../src/geometry/width.ts';
import { gapsFilled, landCheck, worsened, wrongsOf, type LandPiece } from '../../src/geometry/landCheck.ts';
import { blocksWithProgram, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { compose, holdDesigns } from '../../src/app/heldDesigns.ts';
import { faultsOnPlan } from '../../src/app/landAccount.ts';
import { acceptLocal, localTries, tryLocal, type LocalOption } from '../../src/app/localRedesign.ts';
import { computeFabric, layoutOf, layoutRequest } from '../../src/app/subdivide.ts';
import { editLots } from '../../src/app/lotEdits.ts';
import { layoutStreets } from '../fabricChecks.ts';

const lot = (n: number, p: Polygon) => ({ id: `L${n}`, number: n, polygon: p, area: polygonArea(p), violations: [] }), piece = (use: string, p: Polygon, planned?: string) => ({ polygon: p, use, reason: '', ...(planned ? { planned } : {}) });
const plan = (lots: Polygon[], remnants: object[] = []) => ({ lots: lots.map((p, i) => lot(i + 1, p)), remnants, lanes: [], walkways: [], openSpace: [] }), on = (...ps: Polygon[]) => ({ blocks: ps.map((p, i) => ({ id: `b${i}`, name: 'B', polygon: p, program: 'lot_fabric' })) });
const join = (site: Polygon, base: object, laid: object, land = [site], back = false, was?: object) => compose(on(site) as never, base as never, { land, laid: laid as never }, back, (was as { blocks: never } | undefined)?.blocks);

describe('a layout joined to the plan', () => {
  const site = rect(0, 0, 100, 10), over = plan([rect(0, 0, 60, 10), rect(40, 0, 100, 10)]), gap = plan([rect(0, 0, 40, 10), rect(60, 0, 100, 10)]), sound = plan([rect(0, 0, 50, 10), rect(50, 0, 100, 10)]);
  it('is refused where a gap would take the place of an overlap, or an overlap that of a gap', () => {
    expect(join(site, over, gap)).toBeNull(); expect(join(site, gap, over)).toBeNull(); expect(join(site, over, sound)!.lots).toHaveLength(2);
    // The same when it is put back: only faults of its own are its own.
    expect(join(site, over, gap, [site], true)!.lots).toHaveLength(2); expect(join(site, gap, over, [site], true)!.lots).toHaveLength(2);
  });
  it('is refused where a third lot goes where two already overlap', () => {
    const three = plan([rect(0, 0, 60, 10), rect(40, 0, 100, 10), rect(42, 0, 58, 10)]);
    expect(join(site, over, over)).not.toBeNull(); expect(join(site, over, three)).toBeNull();
  });
  it('is refused where the overlap is of another sort, wider, or beside the old one', () => {
    const [a, b] = [rect(0, 0, 60, 10), rect(40, 0, 100, 10)], parks = plan([], [piece('park', a, 'p1'), piece('school', b, 'p2')]);
    // Two blocks the person fixed over each other stay as they are; one of them and a lot is a new thing.
    expect(join(site, parks, parks)).not.toBeNull(); expect(join(site, parks, plan([b], [piece('park', a, 'p1')]))).toBeNull();
    expect(join(site, over, plan([rect(0, 0, 61, 10), rect(40, 0, 100, 10)]))).toBeNull(); expect(join(site, over, plan([rect(0, 0, 30, 10), rect(20, 0, 100, 10)]))).toBeNull();
    expect(join(site, over, plan([rect(0, 0, 55, 10), rect(45, 0, 100, 10)]))).not.toBeNull();
  });
  it('has to fill its own land, though there was a gap in it, and answers for no gap elsewhere', () => {
    const left = rect(0, 0, 50, 10), base = plan([rect(0, 0, 49, 10), rect(50, 0, 98, 10)]);
    expect(join(site, base, plan([rect(0, 0, 49, 10)]), [left])).toBeNull(); expect(join(site, base, plan([left]), [left])!.lots).toHaveLength(2);
  });
  it('is refused where its new street runs over a lot it leaves in place', () => {
    // The street takes the strip from 50 to 56; the lot beyond it was laid out before there was one.
    const left = rect(0, 0, 50, 10), base = plan([left, rect(50, 0, 100, 10)]), next = on(left, rect(56, 0, 100, 10));
    expect(compose(next as never, base as never, { land: [left], laid: plan([left]) as never }, false, on(site).blocks as never)).toBeNull();
  });
});

describe('the rule for new faults', () => {
  const at = fc.tuple(fc.integer({ min: -3, max: 14 }), fc.integer({ min: -3, max: 8 }), fc.integer({ min: 1, max: 14 }), fc.integer({ min: 1, max: 9 }), fc.constantFrom('lots', 'park', 'lanes')), pieces = (raw: [number, number, number, number, string][]): LandPiece[] => raw.map(([x, y, w, h, sort]) => ({ name: '', polygon: rect(x, y, x + w, y + h), sort }));
  it('agrees with a count of points on random plans, before and after', async () => {
    const site = rect(0, 0, 12, 7); let worse = 0, fine = 0;
    await fc.assert(fc.property(fc.array(at, { maxLength: 5 }), fc.array(at, { maxLength: 5 }), fc.boolean(), (a, b, grown) => {
      // Half the time the later plan is the earlier one with a piece taken out or put in, so that both answers come up.
      const was = pieces(a), now = grown ? [...was.slice(b.length % 2), ...pieces(b).slice(0, b.length % 3 ? 0 : 1)] : pieces(b);
      let bad = false; const met = (ps: LandPiece[]) => new Set(ps.flatMap((p, i) => ps.slice(i + 1).map((q) => [p.sort, q.sort].sort().join())));
      for (let x = -4; x < 30; x++) for (let y = -4; y < 20; y++) { const p = pt(x + 0.5, y + 0.5), n0 = was.filter((q) => pointInPolygon(p, q.polygon)), n1 = now.filter((q) => pointInPolygon(p, q.polygon)), inSite = pointInPolygon(p, site); if (inSite ? !n1.length && n0.length : n1.length && !n0.length) bad = true; if (n1.length > 2 && n1.length > n0.length) bad = true; const known = met(n0); for (const k of met(n1)) if (!known.has(k)) bad = true; }
      if (bad) worse++; else fine++;
      expect(worsened(wrongsOf([site], now), wrongsOf([site], was)).length > 0).toBe(bad);
    }), { numRuns: 300, seed: 21 });
    expect(Math.min(worse, fine)).toBeGreaterThan(40);
  });
  it('knows an outline that was not a shape before, and one that has become so', () => {
    const site = rect(0, 0, 10, 10), odd = { name: '', polygon: { outer: [pt(1, 1), pt(2, 2)], holes: [] }, sort: 'lots' }, whole = { name: '', polygon: site, sort: 'lots' };
    expect(worsened(wrongsOf([site], [whole, odd]), wrongsOf([site], [whole, odd]))).toEqual([]); expect(worsened(wrongsOf([site], [whole, odd]), wrongsOf([site], [whole])).map((f) => f.kind)).toEqual(['broken']);
    expect(gapsFilled(wrongsOf([site], []), [rect(0, 0, 10, 4)]).gap.map(polygonArea)).toEqual([60]);
  });
});

describe('the finished plan', () => {
  const box = (w: number, h: number): Pt[] => [pt(0, 0), pt(w, 0), pt(w, h), pt(0, h)], S = (id: string, a: Pt, b: Pt) => ({ id, points: [a, b], roadClass: 'minor-local' });
  const made = (() => { let v: { d: Doc; sub: ReturnType<typeof layoutOf>; o: LocalOption; a: NonNullable<ReturnType<typeof acceptLocal>> } | null = null; return () => (v ??= (() => {
    const d0 = migrateDoc({ ...layoutStreets(box(300, 300), [], 'curvilinear', 'grid').doc, mode: 'subdivision', maxLotDepth: 45, accessPoints: [], planned: [], brief: [], openSpace: [], boundary: box(180, 207.5), streets: [S('s', pt(0, 0), pt(180, 0)), S('m', pt(0, 118), pt(180, 118)), S('n', pt(0, 207.5), pt(180, 207.5))] } as never), d = { ...d0, zones: blocksWithProgram(d0.zones, d0.boundary, layoutRequest(d0).roads.blocks) }, sub = layoutOf(d);
    let k = 0; const deep = [...sub.fabric.lots].sort((x, y) => y.depth - x.depth)[0]!.id, o = tryLocal(d, sub, deep, localTries(d, sub, deep, () => `n${++k}`).tries.find((t) => /^Four rows/.test(t.title))!) as LocalOption; return { d, sub, o, a: acceptLocal(d, sub, o, { id: 'd1', date: '' })! }; })()); })();
  it('has no fault once a layout is taken up, and none is taken up that would leave one', () => {
    const { d, sub, o, a } = made(), next = { ...d, ...a.patch } as Doc; expect(faultsOnPlan(next, a.roads, a.fabric).faults).toEqual([]);
    // The same layout with the depth of one lot cut by a millimetre, by a metre, or with a lot twice.
    const with1 = (f: (p: Polygon) => Polygon[]) => ({ ...o, laid: { ...o.laid, lots: o.laid.lots.flatMap((l, i) => (i === 3 ? f(l.polygon).map((polygon) => ({ ...l, polygon })) : [l])) } }), cut = (by: number) => (p: Polygon) => { const y = Math.max(...p.outer.map((q) => q.y)); return [polygon(p.outer.map((q) => (q.y === y ? pt(q.x, y - by) : q)))]; };
    for (const bad of [with1(cut(0.001)), with1(cut(1)), with1((p) => [p, p]), with1(() => [])]) expect(acceptLocal(d, sub, bad)).toBeNull();
    expect(acceptLocal(d, sub, with1(cut(1e-6)))).not.toBeNull();
  }, 60_000);
  it('keeps lots shaped by hand when a layout chosen earlier no longer holds', () => {
    const { d, a } = made(), next = { ...d, ...a.patch } as Doc, far = a.fabric.lots.filter((l) => l.polygon.outer.every((p) => p.y > 118)); let hand: Doc['handLots'] | null = null, k = 0;
    for (const l of far) { const r = editLots(a.fabric, next.handLots, { kind: 'remove', of: { lot: l.id } } as never, () => `h${++k}`); if (!('refused' in r)) { hand = r.hand; break; } }
    const { request } = layoutRequest({ ...next, handLots: hand! }), { hand: _, ...plain } = request, base = computeFabric(plain), kept = a.fabric.designs!;
    const f = holdDesigns({ ...request, designs: kept }, base); expect(f.designs).toHaveLength(1); expect(f.lots).toHaveLength(a.fabric.lots.length - 1);
    // One lot of the chosen layout is gone from the record, so its land is not what it was, and it is left out. The edit elsewhere is not its business.
    const g = holdDesigns({ ...request, designs: kept.map((x) => ({ ...x, laid: { ...x.laid, lots: x.laid.lots.slice(1) } })) }, base); expect(g.designs).toBeUndefined(); expect(g.lots).toHaveLength(base.lots.length - 1);
    for (const x of [f, g]) expect(landCheck(request.blocks.filter((b) => b.program === 'lot_fabric').map((b) => b.polygon), [...x.lots, ...x.remnants].map((l) => ({ name: '', polygon: l.polygon }))).faults).toEqual([]);
  }, 60_000);
  it('keeps a chosen layout where a fault comes from lots shaped by hand elsewhere, and counts it', () => {
    // Lots shaped by hand may be a few square centimetres off the land they were drawn on (hand.ts). One here is half a millimetre short along one side.
    const { d, a } = made(), next = { ...d, ...a.patch } as Doc, far = a.fabric.lots.filter((l) => l.polygon.outer.every((p) => p.y > 118)); let hand: Doc['handLots'] | null = null, k = 0;
    for (const l of far) { const r = editLots(a.fabric, next.handLots, { kind: 'remove', of: { lot: l.id } } as never, () => `h${++k}`); if (!('refused' in r)) { hand = r.hand; break; } }
    const cells = hand!.cells.map((c) => ({ ...c })), first = cells[0]!, x = Math.max(...first.ring.map((p) => p.x)), ys = first.ring.map((p) => p.y), tall = Math.max(...ys) - Math.min(...ys), by = 0.015 / tall; cells[0] = { ...first, ring: first.ring.map((p) => (Math.abs(p.x - x) < 1e-6 ? pt(p.x - by, p.y) : p)) };
    const doc = { ...next, handLots: { ...hand!, cells } }, { request, roads } = layoutRequest(doc), { hand: _, ...plain } = request, f = holdDesigns({ ...request, designs: a.fabric.designs! }, computeFabric(plain));
    expect(f.designs).toHaveLength(1); const { thin, faults } = faultsOnPlan(doc, roads, f); expect(faults).toEqual([]); expect(thin.count).toBeGreaterThan(0); expect(Math.abs(thin.area - 0.015)).toBeLessThan(0.002);
  }, 60_000);
  it('offers no layout that cannot be taken up: a street gives way to a block that stays, or is not offered and says why', () => {
    // A park with slanted sides in a block between streets: the curve of a street round it, and the corner of one that ends beside it, come close.
    const at = (...ps: Pt[]) => ps.map((p) => pt(p.x * Math.cos(0.2) - p.y * Math.sin(0.2), p.x * Math.sin(0.2) + p.y * Math.cos(0.2))), street = (id: string, p: Pt, q: Pt) => ({ id, points: at(p, q), roadClass: 'local', keep: true }), park = at(pt(48, 45), pt(118, 52), pt(108, 119), pt(48, 119));
    const d0 = migrateDoc({ ...layoutStreets([pt(0, 0), pt(300, 0), pt(300, 300), pt(0, 300)], [], 'curvilinear', 'grid').doc, engineeringId: 'street-standards/vaughan', mode: 'subdivision', accessPoints: [], openSpace: [], boundary: at(pt(0, 0), pt(200, 0), pt(200, 142), pt(0, 142)), streets: [street('n', pt(0, 129), pt(200, 129)), street('w', pt(39, 129), pt(39, 6)), street('e', pt(180, 129), pt(180, 0))], planned: [{ id: 'p', item: 'k', use: 'park', ring: park, keep: true }], brief: [{ id: 'k', use: 'park', count: 1, area: polygonArea(polygon(park)) }] } as never);
    const d = { ...d0, zones: blocksWithProgram(d0.zones, d0.boundary, layoutRequest(d0).roads.blocks) }, sub = layoutOf(d), seen: string[] = []; let k = 0;
    for (const piece of sub.fabric.remnants.flatMap((r, i) => (!r.use && polygonArea(r.polygon) > 1000 ? [i] : []))) for (const t of localTries(d, sub, piece, () => `n${++k}`).tries.filter((x) => x.patch.streets && !/through/.test(x.title))) {
      const o = tryLocal(d, sub, piece, t); if ('why' in o) { if (/^A street, or its corner/.test(o.why)) seen.push('said'); continue; }
      const got = acceptLocal(d, sub, o); expect(got, t.title).not.toBeNull(); seen.push(/round/.test(t.title) ? 'round' : 'beside');
      expect(faultsOnPlan({ ...d, ...got!.patch } as Doc, got!.roads, got!.fabric).faults).toEqual([]);
      // No street on the block, to the width of rounding.
      expect(intersection(got!.roads.row, [polygon(park)]).filter((p) => !isLine(p))).toEqual([]);
    }
    // All three happened, so none of the above held for want of a case.
    expect(new Set(seen)).toEqual(new Set(['round', 'beside', 'said']));
  }, 60_000);
  it('does not hold a crumb of a square millimetre against a layout, but counts it, and passes over nothing larger', () => {
    const site = rect(0, 0, 100, 10), corner = (d: number): Polygon => polygon([pt(0, 0), pt(100, 0), pt(100, 10 - d), pt(100 - d, 10), pt(0, 10)]);
    const of = (p: Polygon): LandPiece[] => [{ name: '', polygon: p, sort: 'lots' }], sound = wrongsOf([site], of(site)), now = (d: number) => worsened(wrongsOf([site], of(corner(d))), sound);
    expect(landCheck([site], of(corner(0.0005))).faults.map((f) => f.kind)).toEqual(['gap']);
    expect(now(0.0005)).toEqual([]); expect(now(0.002).map((f) => f.kind)).toEqual(['gap']);
    // Only what is dropped is passed over. Land in two pieces, or beyond the site, was never dropped by anyone.
    const crumb = polygon([pt(100, 10 - 0.0005), pt(100, 10), pt(100 - 0.0005, 10)]), out = polygon([pt(100, 0), pt(100.0005, 0), pt(100, 0.0005)]);
    expect(worsened(wrongsOf([site], [...of(site), ...of(crumb)]), sound).map((f) => f.kind)).toEqual(['overlap']);
    expect(worsened(wrongsOf([site], [...of(site), ...of(out)]), sound).map((f) => f.kind)).toEqual(['outside']);
  });
});
