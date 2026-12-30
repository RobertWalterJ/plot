/** What a person wants round a block of the programme, read on a plan and used to choose its streets (SPEC 25.1). Every site here is invented. */
import { describe, expect, it } from 'vitest';
import { bindingFor, centrelinesOf, defaultPresetIds, type Doc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { sanitisePlanned } from '../../src/app/brief.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { programmeOn } from '../../src/app/programmeRead.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { computeRoads, layoutOf, noCornerLand } from '../../src/app/subdivide.ts';
import { bufferLine, difference, intersection, polygon, pt, totalArea, type Pt } from '../../src/geometry/index.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { readWants, ROUND_WANTS, roundOf, type RoundWant } from '../../src/principles/programme.ts';
import { layoutStreets } from '../fabricChecks.ts';

const box = (x0: number, y0: number, x1: number, y1: number): Pt[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];

describe('what lies round a block', () => {
  // A block 60 by 40 m with a street on its south side, homes on a lane across it, and a lane along its north side.
  const block = polygon(box(0, 0, 60, 40)), street = bufferLine([pt(-60, -9), pt(120, -9)], 9), back = { line: [pt(-60, -53), pt(120, -53)], polygon: bufferLine([pt(-60, -53), pt(120, -53)], 3) }, lane = { line: [pt(-60, 43), pt(120, 43)], polygon: bufferLine([pt(-60, 43), pt(120, 43)], 3) };
  const homes = polygon(box(-60, -50, 120, -18)), yards = polygon(box(60, 0, 100, 40));
  const read = (lanes: typeof back[], land = [homes, yards]) => readWants(ROUND_WANTS, roundOf(block, { row: street, land, lanes, most: 45 }));
  it('tells a lane beside it, homes on a lane across the street, and yards against it apart', () => {
    const [l, r, o] = read([back, lane]);
    expect(l).toMatchObject({ met: true }); expect(r).toMatchObject({ met: true, share: 1 }); expect(o!.met).toBe(false); expect(o!.share).toBeCloseTo(0.8, 1);
  });
  it('homes with garages at the street are not taken for homes on a lane', () => expect(read([lane])[1]).toMatchObject({ met: false, share: 0 }));
  it('a wish with nothing to read is not met, and says why', () => expect(read([lane], [yards])[1]).toMatchObject({ met: false, said: 'No homes face it across a street.' }));
  it('keeps only wishes it knows', () => expect(sanitisePlanned([{ id: 'a', item: 'i', use: 'park', ring: box(0, 0, 9, 9), keep: true, round: ['rear', 'moat', 'lane'] }])[0]!.round).toEqual(['lane', 'rear']));
});

describe('streets made to suit the programme', () => {
  const site = box(0, 0, 330, 420), park = box(160, 175, 225, 235), base = layoutStreets(site, [], 'curvilinear', 'grid').doc;
  const lay = (round: RoundWant[], fixed: Pt[][] = [[pt(150, 0), pt(150, 420)]]) => {
    let doc: Doc = { ...base, accessPoints: [{ id: 'a', at: pt(150, 0), externalClass: 'collector', movement: 'full' }], streets: fixed.map((points, i) => ({ id: `k${i}`, points, roadClass: 'major-local', corner: 0, keep: true as const })), planned: [{ id: 'p0', item: 'i0', use: 'park', ring: park, keep: true, ...(round.length ? { round } : {}) }], brief: [{ id: 'i0', use: 'park', count: 1, area: 3900 }], principles: { ...base.principles, lanes: { ...base.principles.lanes, on: true } } };
    const ids = defaultPresetIds(doc), r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids));
    doc = { ...doc, streets: [...doc.streets, ...r.streets.filter((x) => !fixed.some((_, i) => x.id === `k${i}`))], planned: r.planned.length ? r.planned : doc.planned, brief: r.brief, openSpace: r.openSpace, ...(r.frame ? { frame: r.frame } : {}) };
    return { doc, notes: r.notes };
  };
  const strip = (doc: Doc) => JSON.stringify(doc.streets.map((s) => s.points));
  const none = lay([]), rear = lay(['rear']);
  it('asked for garages on lanes round a park, the streets change and the finished plan has them', () => {
    expect(none.doc.streets.length).toBeGreaterThan(5); expect(strip(rear.doc)).not.toBe(strip(none.doc));
    const { roads, fabric } = layoutOf(rear.doc, true), was = layoutOf(none.doc, true), before = programmeOn({ planned: none.doc.planned.map((p) => ({ ...p, round: ['rear'] })) }, was.roads, was.fabric);
    expect(before[0]!.wants[0]!.met).toBe(false);
    expect(programmeOn(rear.doc, roads, fabric)[0]!.wants[0]).toMatchObject({ met: true });
        expect(rear.notes[0]).toMatch(/1 of 1 met/);
  }, 60000);
  it('the fixed street and park are untouched, and no street lies on the park', () => {
    expect(rear.doc.streets[0]!.points).toEqual([pt(150, 0), pt(150, 420)]); expect(rear.doc.planned.find((p) => p.id === 'p0')!.ring).toEqual(park);
    const d = rear.doc, roads = computeRoads({ site: polygon(site), streets: centrelinesOf(d.streets), binding: bindingFor(d, d.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: d.lotMix.regular, keepOut: noCornerLand(d) });
    expect(totalArea(intersection(roads.row, [polygon(park)]))).toBeLessThan(0.5); expect(totalArea(difference([polygon(park)], [polygon(site)]))).toBe(0);
  });
  it('nothing asked, or asked and already there, the plan is the one Plot always drew', () => expect(strip(lay(['lane']).doc).replace(/"id":"[^"]*"/g, '')).toBe(strip(none.doc)), 30000);
  it('the same request gives the same streets', () => expect(strip(lay(['rear']).doc)).toBe(strip(rear.doc)), 30000);
});
