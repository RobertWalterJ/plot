import { describe, expect, it } from 'vitest';
import { intersection, polygon, polygonArea, pt, rect, totalArea } from '../../src/geometry/index.ts';
import { freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { LOCAL_VOLUME_RULE } from '../../src/app/access.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { easierLines, suggestionsFor, withLine, type SuggestionInput } from '../../src/app/suggestions.ts';
import { cellX, cellY, makeGrid, type Grid } from '../../src/terrain/index.ts';

/** An invented site 320 by 240 m with a steep knoll on the street through its middle. */
const site = rect(0, 0, 320, 240).outer;
const grid = (height: number): Grid => { const g = makeGrid({ minX: -10, minY: -10, maxX: 330, maxY: 250 }, 5); g.z.forEach((_, k) => { const x = cellX(g, k % g.nx), y = cellY(g, Math.floor(k / g.nx)); g.z[k] = 100 + height * Math.exp(-(((x - 160) / 45) ** 2) - ((y - 118) / 28) ** 2); }); return g; };
const doc = (more: Partial<Doc> = {}): Doc => migrateDoc({ ...freshDoc(), mode: 'subdivision', boundary: site, streets: [{ id: 'a', points: [pt(0, 118), pt(320, 118)], roadClass: 'local', keep: true }, { id: 'b', points: [pt(30, 0), pt(30, 118)], roadClass: 'local' }], ...more } as Doc);
const ground = { grid: grid(9), maxGrade: { local: 0.08 } };
const laid = (d: Doc) => { const { roads, fabric } = layoutOf(d); return { doc: d, roads, fabric, gradeStandard: false }; };
const storage = (volume: number) => ({ roads: [], stormwater: { storage: { volume, releaseRate: 120, postReturnPeriod: 100 } } }) as unknown as SuggestionInput['grading'];

describe('late findings come back as changes to the plan (SPEC 24.4)', () => {
  it('a steep street gets a line that is less steep, keeps its ends and brings the streets that join it', () => {
    const d = doc(), s = suggestionsFor({ ...laid(d), ground }).open.find((x) => x.kind === 'street-line')!, next = s.patch!.streets!;
    expect(s.gauge.value).toBeGreaterThan(20);
    const a = next.find((x) => x.id === 'a')!, b = next.find((x) => x.id === 'b')!, end = b.points.at(-1)!;
    expect([a.points[0], a.points.at(-1)]).toEqual([pt(0, 118), pt(320, 118)]);
    const left = suggestionsFor({ ...laid({ ...d, streets: next }), ground }).open.find((x) => x.key === s.key)?.gauge.value ?? 0;
    expect(left).toBeLessThan(s.gauge.value * 0.7);
    expect(Math.min(...a.points.slice(1).map((q, i) => { const p = a.points[i]!, l = Math.hypot(q.x - p.x, q.y - p.y), t = Math.max(0, Math.min(1, ((end.x - p.x) * (q.x - p.x) + (end.y - p.y) * (q.y - p.y)) / l ** 2)); return Math.hypot(end.x - p.x - t * (q.x - p.x), end.y - p.y - t * (q.y - p.y)); }))).toBeLessThan(1e-6);
    expect(s.affects.join(' ')).toMatch(/is fixed/); expect(d.streets[0]!.points).toHaveLength(2);
  });
  it('no line is offered over a fixed block, and flat ground raises nothing', () => {
    const shut = ([pt(60, 60), pt(260, 60), pt(260, 105), pt(60, 105)]), up = shut.map((p) => pt(p.x, p.y + 71)), planned = [shut, up].map((ring, i) => ({ id: `p${i}`, item: 'i', use: 'park' as const, ring, keep: true as const }));
    const blocked = doc({ streets: doc().streets.slice(0, 1), planned, brief: [{ id: 'i', use: 'park', count: 2, area: null }] });
    for (const l of easierLines({ doc: blocked, ground }, 'a')) expect(totalArea(intersection([polygon([...l.points, ...[...l.points].reverse().map((p) => pt(p.x, p.y + 0.01))])], planned.map((p) => polygon(p.ring))))).toBeLessThan(0.01);
    expect(suggestionsFor({ ...laid(doc()), ground: { ...ground, grid: grid(0) } }).open).toEqual([]);
  });
  it('a street that cannot be joined any more rules a line out', () => {
    expect(withLine(doc().streets, 'a', [pt(0, 118), pt(30, 10), pt(320, 118)])).toBeNull();
  });
  const pond: Partial<Doc> = { planned: [{ id: 'w', item: 'i', use: 'stormwater', ring: rect(200, 150, 240, 200).outer, keep: true }], brief: [{ id: 'i', use: 'stormwater', count: 1, area: 2000 }] };
  it('says so where a pond has the land the storage needs, and says nothing where no storage was worked out', () => {
    const d = laid(doc({ ...pond, planned: [{ ...pond.planned![0]!, ring: rect(180, 130, 280, 200).outer }] })), got = suggestionsFor({ ...d, grading: storage(100) });
    expect(got.open.filter((x) => x.kind === 'pond-size')).toHaveLength(0); expect(got.enough).toHaveLength(1);
    expect(suggestionsFor(d).enough).toHaveLength(0); expect(suggestionsFor({ ...laid(doc(pond)), grading: storage(1800) }).enough).toHaveLength(0);
  });
  it('a pond too small for the storage is enlarged clear of the streets, by the storage the person gives', () => {
    const base = { ...laid(doc(pond)), grading: storage(1800) }, s = suggestionsFor(base).open.find((x) => x.kind === 'pond-size')!, ring = s.patch!.planned![0]!.ring;
    expect(polygonArea(polygon(ring))).toBeGreaterThan(2000); expect(totalArea(intersection([polygon(ring)], base.roads.row))).toBeLessThan(0.5);
    expect(totalArea(intersection([polygon(ring)], [polygon(site)]))).toBeCloseTo(polygonArea(polygon(ring)), 1);
    expect(s.patch!.brief![0]!.flood).toBe(1800); expect(s.affects.join(' ')).toMatch(/shape you fixed/);
    const less = suggestionsFor({ ...base, picks: { [s.key]: 200 } }).open.find((x) => x.key === s.key)!;
    expect(polygonArea(polygon(less.patch!.planned![0]!.ring))).toBeLessThan(polygonArea(polygon(ring)));
    expect(suggestionsFor({ ...base, grading: undefined }).open).toEqual([]);
  });
  it('an answer stands until the finding is clearly worse', () => {
    const d = doc(pond), base = { ...laid(d), grading: storage(1800) }, s = suggestionsFor(base).open[0]!, no = { key: s.key, said: 'refused' as const, on: '2026-12-28', what: s.title, was: s.gauge };
    expect(suggestionsFor({ ...base, doc: { ...d, answers: [no] } })).toMatchObject({ open: [], refused: [{ key: s.key }] });
    expect(suggestionsFor({ ...base, doc: { ...d, answers: [no] }, grading: storage(4000) }).open).toHaveLength(1);
    expect(suggestionsFor({ ...base, doc: { ...d, answers: [{ ...no, said: 'taken' }] }, grading: undefined }).results).toMatchObject([{ now: 0 }]);
  });
  it('a local street with too much traffic is offered the next class up', () => {
    const base = laid(doc()), v = { ruleId: LOCAL_VOLUME_RULE, geometryRef: 'b', required: 2500, provided: 3100, citation: { document: 'D', clause: '1' } } as never;
    const s = suggestionsFor({ ...base, fabric: { ...base.fabric, violations: [v] } }).open.find((x) => x.kind === 'street-class')!;
    expect(s.gauge.value).toBe(600); expect(s.patch!.streets!.find((x) => x.id === 'b')!.roadClass).not.toBe('local');
    expect(s.patch!.streets!.find((x) => x.id === 'a')).toEqual(base.doc.streets[0]);
  });
});
