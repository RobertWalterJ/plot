/** Lots cut to the edge of a fixed block (SPEC 25.4). The site and block are invented. */
import { describe, expect, it } from 'vitest';
import { edgeFindings } from '../../src/app/blockEdge.ts';
import { blocksWithProgram, freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { suggestionsFor } from '../../src/app/suggestions.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { intersection, polygon, polygonArea, pt, rect, totalArea } from '../../src/geometry/index.ts';

/** Four streets round a block 180 m by 100 m, with a fixed apartment block inside. */
const make = (x0: number, y0: number, x1: number, y1: number, use: 'apartment' | 'stormwater' = 'apartment'): Doc => {
  const d = migrateDoc({
    ...freshDoc(), mode: 'subdivision', boundary: rect(0, 0, 220, 240).outer,
    streets: [...[10, 210].map((x, i) => ({ id: `m${i}`, points: [pt(x, 0), pt(x, 240)], roadClass: 'local' })), ...[60, 180].map((y, i) => ({ id: `s${i}`, points: [pt(10, y), pt(210, y)], roadClass: 'local' }))],
    planned: [{ id: 'p', item: 'i', use, keep: true, ring: rect(x0, y0, x1, y1).outer }], brief: [{ id: 'i', use, count: 1, area: (x1 - x0) * (y1 - y0) }],
  } as Doc);
  return { ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutOf(d, true).roads.blocks) };
};
const read = (doc: Doc) => { const s = layoutOf(doc), edges = edgeFindings(doc, s); return { ...s, edges, list: suggestionsFor({ doc, ...s, gradeStandard: false, edges }).open.filter((x) => x.kind === 'block-edge') }; };

describe('undecided land beside a fixed block', () => {
  it('is cut into lots that meet every rule, at the depths and widths the plan has, and moves nothing else', () => {
    const doc = make(40, 100, 100, 150, 'stormwater'), r = read(doc), e = r.edges.find((x) => x.row)!, s = r.list.find((x) => x.patch)!;
    expect(e).toBeDefined(); expect(e.row!.now).toBeGreaterThan(e.row!.was);
    const next = { ...doc, ...s.patch }, now = layoutOf(next), hand = now.fabric.lots.filter((l) => l.hand), block = polygon([...doc.planned[0]!.ring]);
    expect(hand.length).toBe(e.row!.now);
    for (const l of hand) { expect(l.status).toBe('pass'); expect(l.area / l.frontage).toBeGreaterThanOrEqual(e.least! - 1e-6); expect(totalArea(intersection([l.polygon], [block, ...now.roads.row]))).toBeLessThan(0.1); }
    const undecided = (f: typeof r.fabric) => f.remnants.filter((x) => !x.use && !x.kept && !x.planned).reduce((t, x) => t + polygonArea(x.polygon), 0);
    expect(undecided(now.fabric)).toBeLessThan(undecided(r.fabric) - 100);
    expect(next.planned).toBe(doc.planned); expect(next.streets).toBe(doc.streets);
  }, 60000);
  it('is left undecided where no sound lot fits, with the sizes that show it, and enlarging the block is only a choice', () => {
    const doc = make(60, 80, 150, 130), r = read(doc), s = r.list[0]!;
    // An apartment block set back from every street comes first of all as a block nothing can enter.
    expect(s.title).toMatch(/meets no street/); expect(r.list.every((x) => !x.patch)).toBe(true);
    // A strip 11 m deep takes six townhouse lots that pass every rule and are not worth having.
    expect(r.edges.every((e) => !e.row)).toBe(true);
    expect(s.patch).toBeNull(); expect(s.change).toMatch(/^Leave it undecided/); expect(s.evidence.join(' ')).toMatch(/11\.0 m across/);
    const join = suggestionsFor({ doc, roads: r.roads, fabric: r.fabric, gradeStandard: false, edges: r.edges, picks: { [s.key]: 'join' } }).open.find((x) => x.key === s.key)!;
    expect(polygonArea(polygon([...join.patch!.planned![0]!.ring]))).toBeCloseTo(polygonArea(polygon([...doc.planned[0]!.ring])) + r.edges[0]!.area, -1);
    expect(join.affects[0]).toMatch(/The block is fixed/);
  }, 60000);
});
