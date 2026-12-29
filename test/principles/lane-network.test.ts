import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, polygon, polygonArea, pt, rect, rotatePolygon, totalArea, union, type Polygon } from '../../src/geometry/index.ts';
import { landCheck } from '../../src/geometry/landCheck.ts';
import { beside, laneNetwork } from '../../src/principles/laneNetwork.ts';
import { neighbourhoodsOf } from '../../src/principles/keptStreets.ts';
import { insertLanes, laneCuts, laneLand, laneLimit, STREET_LOT } from '../../src/principles/lanes.ts';

const W = 6, DEPTH = { least: laneLimit('lotDepth.min'), target: laneLimit('lotDepth.target'), most: laneLimit('lotDepth.max'), street: STREET_LOT * 32 };
/** An invented street block with streets on all four sides and one block fixed in it. */
function site(w: number, h: number, park: Polygon, angle = 0) {
  const turn = (p: Polygon) => rotatePolygon(p, angle, pt(0, 0)), whole = rect(0, 0, w, h), ring = rect(-20, -20, w + 20, h + 20);
  const block = difference([whole], [park]), row = difference([ring], [whole]);
  return { block: block.map(turn), row: row.map(turn), park: turn(park) };
}
const lay = (x: ReturnType<typeof site>, park = true) => x.block.map((block) => ({ block, lanes: laneNetwork({ block, row: x.row, width: W, fixed: [{ polygon: x.park, park }], depth: DEPTH, length: laneLimit('length.min'), skew: laneLimit('maxSkew') }) }));

describe('rear lanes round a fixed block', () => {
  // A park in the corner of a block: lots to its west and north, a row and a lane deep on each side.
  const corner = site(130, 78, rect(72, 0, 130, 39));

  it('lays a lane that reaches the park, from a street or another lane to the next', () => {
    const [{ lanes }] = lay(corner) as [ReturnType<typeof lay>[number]];
    expect(lanes.length).toBeGreaterThan(0);
    expect(Math.max(...lanes.map((l) => beside(l, corner.park, W)))).toBeGreaterThan(20);
    const open = union([...corner.row, ...lanes.map((l) => l.strip)]);
    for (const l of lanes) for (const q of l.centreline) {
      // Each end stands on the edge of a street or of another lane.
      const near = rect(q.x - 0.2, q.y - 0.2, q.x + 0.2, q.y + 0.2);
      expect(totalArea(intersection([near], [...corner.row, ...lanes.filter((m) => m !== l).map((m) => m.strip)]))).toBeGreaterThan(0);
    }
    expect(open.length).toBe(1);
  });

  it('can be asked to open every lane onto a street, never onto another lane', () => {
    let joined = 0, any = 0;
    for (const [w, h, x, y] of [[130, 78, 72, 39], [170, 120, 90, 50], [150, 110, 80, 40], [160, 130, 70, 60]] as const) {
      const s = site(w, h, rect(x, 0, w, y)), input = (streetsOnly: boolean) => ({ block: s.block[0]!, row: s.row, width: W, fixed: [{ polygon: s.park, park: true }], depth: DEPTH, length: laneLimit('length.min'), skew: laneLimit('maxSkew'), streetsOnly });
      const off = (l: { centreline: readonly { x: number; y: number }[] }) => l.centreline.some((q) => !totalArea(intersection([rect(q.x - 0.2, q.y - 0.2, q.x + 0.2, q.y + 0.2)], s.row)));
      if (laneNetwork(input(false)).some(off)) joined++;
      const lanes = laneNetwork(input(true));
      any += lanes.length;
      expect(lanes.filter(off)).toEqual([]);
    }
    // The blocks are ones where lanes do join when they may.
    expect(joined).toBeGreaterThan(0);
    expect(any).toBeGreaterThan(0);
  });

  it('lays none where no lot could back onto one', () => {
    for (const { lanes } of lay(site(100, 60, rect(15, 15, 85, 45)))) expect(lanes).toEqual([]);
  });

  it('never runs along the edge of the site, where only one side could have lots', () => {
    // Streets on the south and west only.
    const whole = rect(0, 0, 130, 78), park = rect(72, 0, 130, 39), row = [rect(-20, -20, 130, 0), rect(-20, 0, 0, 78)];
    const [block] = difference([whole], [park]);
    for (const l of laneNetwork({ block: block!, row, width: W, fixed: [{ polygon: park, park: true }], depth: DEPTH, length: laneLimit('length.min'), skew: laneLimit('maxSkew') })) {
      expect(Math.max(...l.strip.outer.map((q) => q.y))).toBeLessThan(77.9);
      expect(Math.max(...l.strip.outer.map((q) => q.x))).toBeLessThan(129.9);
    }
  });

  it('covers the block with lanes and lot land, with no gap, no overlap and nothing in the fixed block, at any size and turn', async () => {
    await fc.assert(fc.property(fc.integer({ min: 90, max: 170 }), fc.integer({ min: 60, max: 130 }), fc.integer({ min: 30, max: 70 }), fc.integer({ min: 25, max: 60 }), fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 30 }), fc.double({ min: 0, max: Math.PI / 2, noNaN: true }), (w, h, pw, ph, x, y, turn) => {
      const x0 = Math.min(x, w - pw), y0 = Math.min(y, h - ph), s = site(w, h, rect(x0, y0, x0 + pw, y0 + ph), turn), again = lay(s);
      for (const [i, { block, lanes }] of lay(s).entries()) {
        const strips = lanes.map((l) => l.strip), rest = difference([block], lanes.flatMap((l) => l.band));
        expect(Math.abs(totalArea(rest) + strips.reduce((a, p) => a + polygonArea(p), 0) - polygonArea(block))).toBeLessThan(0.05);
        expect(Math.abs(totalArea(union(strips)) - strips.reduce((a, p) => a + polygonArea(p), 0))).toBeLessThan(0.05);
        expect(totalArea(intersection(strips, [s.park]))).toBeLessThan(0.05);
        expect(lanes).toEqual(again[i]!.lanes);
      }
    }), { numRuns: 25 });
  }, 30_000);
});

describe('street layouts read with their lanes', () => {
  it('puts lanes beside a fixed block through insertLanes, and says why a block has none', () => {
    const s = site(130, 78, rect(72, 0, 130, 39)), fixed = { land: [{ polygon: s.park, park: true }], streetDepth: DEPTH.street };
    const r = insertLanes({ blocks: s.block, row: s.row, width: W, fixed });
    expect(r.lanes.length).toBeGreaterThan(0);
    expect(r.none).toEqual([]);
    expect(insertLanes({ blocks: [polygon([pt(0, 0), pt(100, 0), pt(100, 30), pt(0, 30)])], row: s.row, width: W, fixed: { land: [], streetDepth: DEPTH.street } }).none).toHaveLength(1);
  });

  it('counts a block two lots and a lane deep above one that leaves land no lot can use', () => {
    const at = (h: number) => { const b = rect(0, 0, 120, h); return laneLand({ blocks: [b], row: difference([rect(-20, -20, 140, h + 20)], [b]), width: W, fixed: { land: [], streetDepth: DEPTH.street } }) / h; };
    expect(at(72)).toBeGreaterThan(at(24));
    expect(at(72)).toBeGreaterThan(at(120));
  });
});

describe('the neighbourhoods fixed streets make', () => {
  const site = rect(0, 0, 400, 400), street = (id: string, roadClass: string, a: [number, number], b: [number, number]) => ({ id, roadClass, width: 20, points: [pt(...a), pt(...b)] });
  const locals = [[100, 210, 100, 390], [300, 210, 300, 390], [100, 10, 100, 190], [300, 10, 300, 190]].map(([a, b, c, d], i) => street(`l${i}`, 'minor-local', [a!, b!], [c!, d!]));
  const made = (gap: number, reach: number) => neighbourhoodsOf(site, [street('ew', 'collector', [gap, 200], [400 - gap, 200]), street('ns', 'collector', [200, gap], [200, 400 - gap]), ...locals], [], reach).length;
  it('are the same where a street stops just short of the site edge, and one where it stops well short', () => {
    expect([made(0, 32), made(6, 32), made(60, 32)]).toEqual([4, 4, 1]);
    expect(made(6, 0)).toBe(1);
  });
});

describe('the land a lane cuts', () => {
  // One lane across the block, and one that meets it at a slant from below. The land above the first is not beside the second.
  const block = rect(0, 0, 160, 90), first = { polygon: [rect(0, 50, 160, 56)], band: [rect(-6, 50, 166, 56)] };
  const meets = (slant: number) => {
    const a = (slant * Math.PI) / 180, d = pt(Math.sin(a), Math.cos(a)), end = pt(90, 50), start = pt(end.x - (d.x / d.y) * 50, 0);
    const band = bufferLine([pt(start.x - d.x * W, start.y - d.y * W), pt(end.x + d.x * W, end.y + d.y * W)], W / 2);
    return { polygon: intersection([rect(0, 0, 160, 50)], band), band };
  };
  it.each([0, 5, 14, 25, 35])('is the lane and no more, where it meets another at %i degrees from square', (slant) => {
    const second = meets(slant), lanes = [first, second], above = [rect(0, 56, 160, 90)];
    const left = difference([block], laneCuts(lanes)).filter((p) => polygonArea(p) > 1e-6);
    expect(landCheck([block], [...left, ...lanes.flatMap((l) => l.polygon)].map((p, i) => ({ name: `${i}`, polygon: p }))).faults).toEqual([]);
    expect(left).toHaveLength(3); // The land above, and the land on each side of the second lane: parted clean.
    // The whole band is what used to cut. Anything but square, it reaches the land above.
    expect(totalArea(intersection(second.band, above)) > 0.001).toBe(slant > 0);
  });
});
