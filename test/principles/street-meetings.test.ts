import { describe, expect, it } from 'vitest';
import { curvedStreets, junctionAngle, rowWidth, type ProposeDoc } from '../../src/app/pattern.ts';
import { defaultPresetIds } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE } from '../../src/app/sample.ts';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { bufferLine, centroid, intersection, polygon, polygonArea, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { squared } from '../../src/principles/fitBlocks.ts';
import { distToLine, servedShare } from '../../src/principles/curvilinear.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { badMeetings, type MeetingLine } from '../../src/principles/streetMeetings.ts';
import { layoutStreets } from '../fabricChecks.ts';

const line = (id: string, ...shape: Pt[]): MeetingLine => ({ id, shape, width: 20 });

describe('where streets meet badly (SPEC 6.4)', () => {
  it('passes a square T junction, a crossing and streets a row of lots apart', () => {
    const main = line('a', pt(0, 0), pt(300, 0));
    expect(badMeetings([main, line('b', pt(100, 0), pt(100, 90)), line('c', pt(220, -80), pt(220, 80))], 70)).toEqual([]);
  });

  it('finds streets that run into each other away from an intersection', () => {
    const bad = badMeetings([line('a', pt(0, 0), pt(300, 0)), line('b', pt(100, 12), pt(100, 90))], 70);
    expect(bad.map((b) => b.kind)).toEqual(['overlap']);
  });

  it('finds an intersection sharper than the limit, and one street that turns back on itself', () => {
    const slant = badMeetings([line('a', pt(0, 0), pt(300, 0)), line('b', pt(100, 0), pt(150, 86.6))], 70);
    expect(slant.some((b) => b.kind === 'slant')).toBe(true);
    expect(badMeetings([line('a', pt(0, 0), pt(100, 0), pt(20, 60))]).map((b) => b.kind)).toEqual(['corner']);
  });

  it('counts each slanted end of a street that meets another twice', () => {
    const ring = line('r', pt(0, 0), pt(200, 0), pt(200, 100), pt(0, 100)), c = line('c', pt(40, 0), pt(100, 100));
    expect(badMeetings([ring, c], 70).filter((b) => b.kind === 'slant')).toHaveLength(2);
  });

  it('finds two streets across from each other that are out of line by less than a street', () => {
    const main = line('a', pt(0, 0), pt(300, 0)), up = line('b', pt(100, 0), pt(100, 90));
    expect(badMeetings([main, up, line('c', pt(110, 0), pt(110, -90))], 70)).toHaveLength(1);
    expect(badMeetings([main, up, line('c', pt(100, 0), pt(100, -90))], 70)).toEqual([]);
    expect(badMeetings([main, up, line('c', pt(170, 0), pt(170, -90))], 70)).toEqual([]);
  });

  it('does not count two pieces of one street, end to end, as an intersection', () => {
    expect(badMeetings([line('a', pt(0, 0), pt(100, 0)), line('b', pt(100, 0), pt(200, 5))], 70)).toEqual([]);
  });
});

describe('kept blocks and the streets round them (SPEC 6.8)', () => {
  const b = SAMPLE_SUBDIVISION_SITE, x0 = Math.min(...b.map((q) => q.x)), y0 = Math.min(...b.map((q) => q.y)), w = Math.max(...b.map((q) => q.x)) - x0, h = Math.max(...b.map((q) => q.y)) - y0;
  const at = (u: number, v: number) => pt(x0 + u * w, y0 + v * h);
  const base = { ...layoutStreets(b, [], 'curvilinear', 'grid').doc, streets: [], accessPoints: SAMPLE_SUBDIVISION_ACCESS }, ids = defaultPresetIds(base), rules = loadCombined(ids);
  const shapes: Record<string, Pt[]> = {
    'a slanted four-sided block': [at(0.42, 0.42), at(0.6, 0.4), at(0.62, 0.55), at(0.5, 0.66)],
    'a triangle': [at(0.3, 0.35), at(0.5, 0.4), at(0.36, 0.66)],
    'a block over the street round the edge': [at(0.25, 0.5), at(0.33, 0.12), at(0.48, 0.15), at(0.45, 0.5)],
  };
  for (const [name, ring] of Object.entries(shapes)) for (const hold of [undefined, ['place', 'use']]) it(`lays streets that meet properly round ${name}, ${hold ? 'its place fixed' : 'its shape fixed'}`, () => {
    const doc = { ...base, planned: [{ id: 'p', item: 'b', use: 'park' as const, ring, keep: true, ...(hold ? { hold } : {}) }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 3000 }] } as ProposeDoc;
    const r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
    const lines = r.streets.map((s, i) => ({ id: String(i), points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: rowWidth(rules, s.roadClass)! }));
    expect(lines.length).toBeGreaterThan(3);
    expect(badMeetings(lines, junctionAngle(rules))).toEqual([]);
    if (!hold) expect(r.planned.find((p) => p.id === 'p')!.ring).toEqual(ring);
    // The block keeps its place and about its size, and the plan says so where its shape changed.
    const now = r.planned.find((p) => p.id === 'p')!.ring, was = polygonArea(polygon([...ring])), c = centroid(now), d = centroid(ring);
    expect(Math.abs(polygonArea(polygon([...now])) / was - 1)).toBeLessThan(0.35);
    expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(25);
    expect(r.notes.some((n) => /shape was adjusted/.test(n))).toBe(JSON.stringify(now) !== JSON.stringify(ring));
  });

  it('suggests another shape where a fixed one makes streets meet badly, and leaves the block as it is', () => {
    // The shapes used here before stopped needing a suggestion as the streets round a fixed block got better: they are held below.
    const ring = [at(0.56, 0.53), at(0.77, 0.56), at(0.73, 0.73), at(0.55, 0.69)], lay = (r: Pt[]) => curvedStreets({ ...base, planned: [{ id: 'p', item: 'b', use: 'park' as const, ring: r, keep: true }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 3000 }] } as ProposeDoc, findPattern('curvilinear')!, rules, roadClasses(ids));
    const r = lay(ring), p = r.planned.find((b) => b.id === 'p')!;
    expect(p.ring).toEqual(ring);
    expect(p.offer!.why).toMatch(/1 place; with this shape, none/);
    expect(r.notes.join(' ')).toMatch(/Needs a decision: Plot suggests a change to one fixed block \(Park\). It has not been made/);
    // Taken up, it does what it says, and there is nothing left to suggest about the streets. (Thin land beside the block is a
    // suggestion of its own since 2026-12-28, SPEC 6.23: `takingIn`.)
    const next = lay([...p.offer!.ring]);
    expect(next.planned.find((b) => b.id === 'p')!.offer?.why ?? '').not.toMatch(/Streets/);
    expect(badMeetings(next.streets.map((s, i) => ({ id: String(i), points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: rowWidth(rules, s.roadClass)! })), junctionAngle(rules))).toEqual([]);
  });
  for (const [name, ring] of Object.entries({
    'the first': [at(0.766, 0.513), at(0.779, 0.741), at(0.53, 0.73), at(0.517, 0.563)],
    // Streets once met badly round this one, and one ran 260 m2 onto it.
    'the second': [at(0.12, 0.30), at(0.40, 0.18), at(0.46, 0.44), at(0.16, 0.56)],
    // Used for the suggestion itself until streets were laid out from the site's own end (2026-12-30, SPEC 26.15).
    'the third': [at(0.7, 0.47), at(0.91, 0.5), at(0.88, 0.7), at(0.68, 0.67)],
  })) it(`needs no suggestion where the streets can be made to meet well round the block as it is: ${name}`, () => {
    const r = curvedStreets({ ...base, planned: [{ id: 'p', item: 'b', use: 'park' as const, ring, keep: true }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 3000 }] } as ProposeDoc, findPattern('curvilinear')!, rules, roadClasses(ids)), p = r.planned.find((b) => b.id === 'p')!;
    expect(p.ring).toEqual(ring);
    expect(totalArea(intersection(r.streets.flatMap((s) => bufferLine(filletPolyline([...s.points], s.corner ?? 0), rowWidth(rules, s.roadClass)! / 2)), [polygon([...ring])]))).toBeLessThan(0.5);
    expect(p.offer?.why ?? '').not.toMatch(/Streets/);
    expect(badMeetings(r.streets.map((s, i) => ({ id: String(i), points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: rowWidth(rules, s.roadClass)! })), junctionAngle(rules))).toEqual([]);
  });


  it('squares a block to the grid with its middle and size kept', () => {
    const site = polygon([pt(0, 0), pt(400, 0), pt(400, 300), pt(0, 300)]), block = polygon([pt(150, 120), pt(230, 110), pt(240, 180), pt(170, 200)]);
    const s = squared(block, site, 0, 50), c = centroid(s.outer), d = centroid(block.outer);
    expect(polygonArea(s)).toBeCloseTo(polygonArea(block), 2);
    expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(1e-3);
    expect(s.outer).toHaveLength(4);
  });
});

describe('the curved styles (SPEC 6.4, 6.8)', () => {
  type Access = ProposeDoc['accessPoints'];
  const way = (id: string, at: Pt) => ({ id, at, externalClass: 'collector', movement: 'full' });
  const laid = (style: 'hierarchy' | 'cluster', site: Pt[], access: ReturnType<typeof way>[], streets: ProposeDoc['streets'] = []) => {
    const doc = { ...layoutStreets(site, [], 'curvilinear', style, access as never).doc, accessPoints: access as Access, streets }, ids = defaultPresetIds(doc), rules = loadCombined(ids);
    const r = curvedStreets(doc, findPattern('curvilinear')!, rules, roadClasses(ids));
    const lines = r.streets.map((s) => ({ id: s.id, points: s.points, shape: filletPolyline([...s.points], s.corner ?? 30), width: rowWidth(rules, s.roadClass)! }));
    return { r, bad: badMeetings(lines, 70).map((b) => `${b.kind} ${b.ids.join(' ')}`) };
  };
  const drawn = [
    { site: [pt(377, 309), pt(104, 308), pt(-36, 147), pt(163, -16), pt(345, -10), pt(516, 170)], line: [pt(58, 70), pt(202, 159), pt(226, 126)] },
    { site: [pt(288, 353), pt(32, 289), pt(-26, 113), pt(218, -24), pt(451, 32), pt(528, 200)], line: [pt(419, 270), pt(295, 187), pt(191, 167)] },
  ];

  it('stop two cul-de-sacs on the inside of a bend before they run into each other', () => {
    for (const [site, at] of [[[pt(459, 254), pt(89, 318), pt(-28, 119), pt(217, -24), pt(454, 62)], pt(276, 286)], [[pt(278, 393), pt(36, 333), pt(-28, 147), pt(233, -27), pt(453, 123)], pt(170, 366)]] as [Pt[], Pt][]) {
      const { r, bad } = laid('cluster', site, [way('a', at)]);
      expect(r.streets.filter((s) => s.culDeSac).length).toBeGreaterThan(3);
      expect(bad).toEqual([]);
    }
  });

  it('meet each other and a street drawn partway in, all of one network, and reach most of the land', () => {
    for (const { site, line: points } of drawn) {
      const kept = { id: 'k', points, roadClass: 'major-local', corner: 40, keep: true }, { r, bad } = laid('hierarchy', site, [way('a', points[0]!)], [kept]);
      // The drawn street's own bend is the person's.
      expect(bad.filter((b) => b !== 'corner k')).toEqual([]);
      expect(r.streets).toContainEqual(kept);
      const lines = r.streets.map((s) => filletPolyline([...s.points], s.corner ?? 30)), seen = new Set([0]);
      const near = (a: Pt[], b: Pt[]) => [a[0]!, a[a.length - 1]!].some((q) => distToLine(q, b) < 2);
      for (let more = true; more;) { more = false; lines.forEach((l, i) => { if (!seen.has(i) && [...seen].some((k) => near(l, lines[k]!) || near(lines[k]!, l))) { seen.add(i); more = true; } }); }
      expect(seen.size).toBe(lines.length);
      const reach = servedShare({ site: polygon(site), lotDepth: 32, bulbRadius: 15.25, local: { roadClass: 'minor-local', width: 16.5, minRadius: 40 }, collector: { roadClass: 'major-local', width: 20, minRadius: 70 } }, r.streets as never).served;
      expect(reach).toBeGreaterThan(0.85);
    }
  }, 60_000);

  it('say the radius of every street that bends, so what is measured is what is drawn', () => {
    const { r } = laid('hierarchy', drawn[0]!.site, [way('a', drawn[0]!.line[0]!)], [{ id: 'k', points: drawn[0]!.line, roadClass: 'major-local', corner: 40, keep: true }]);
    expect(r.streets.filter((s) => s.points.length > 2 && s.corner === undefined)).toEqual([]);
  }, 30_000);
});
