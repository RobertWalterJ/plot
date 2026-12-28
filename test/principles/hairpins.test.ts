import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { filletPolyline } from '../../src/geometry/alignment.ts';
import { lineLength, pt, type Pt } from '../../src/geometry/index.ts';
import type { Centreline } from '../../src/generators/roads/index.ts';
import { openHairpins } from '../../src/principles/hairpins.ts';
import { badMeetings, doublesBack } from '../../src/principles/streetMeetings.ts';
import { proposeOn } from '../openIssues.ts';

const W = 18, street = (id: string, points: Pt[], corner = 40): Centreline => ({ id, points, corner, roadClass: 'minor-local' });
const line = (c: { id: string; points: readonly Pt[]; corner?: number }) => ({ id: c.id, points: c.points, shape: filletPolyline([...c.points], c.corner ?? 0), width: W });
const open = (streets: Centreline[], sound = () => true) => openHairpins({ streets, fixed: [], widthOf: () => W, minAngle: 70, courts: true, worth: (s) => s.reduce((n, c) => n + lineLength(c.points), 0), sound });

describe('a street that turns back on itself (SPEC 6.24)', () => {
  // A main street along the bottom, with a street that leaves it, runs up to a point and comes back beside itself.
  const main = street('m', [pt(0, 0), pt(400, 0)], 0), up = street('a', [pt(60, 0), pt(60, 60), pt(300, 100)]), tip = street('b', [pt(300, 100), pt(312, 103), pt(312, 106), pt(309, 107)], 8), down = street('c', [pt(309, 107), pt(300, 108), pt(20, 120), pt(20, 0)]);
  it('is found, whether it turns in one corner, several, or where two streets meet end to end', () => {
    expect(doublesBack([main, up, tip, down].map(line)).length).toBeGreaterThan(0);
    expect(doublesBack([street('x', [pt(0, 0), pt(200, 0), pt(20, 12)], 0)].map(line))).toHaveLength(1);
    expect(doublesBack([street('x', [pt(0, 0), pt(200, 0)], 0), street('y', [pt(200, 0), pt(20, 12)], 0)].map(line))).toHaveLength(1);
  });
  it('is not a square corner, a crescent, or a corner cut in two', () => {
    expect(doublesBack([main, street('x', [pt(50, 0), pt(50, 80), pt(150, 80), pt(150, 0)]), street('y', [pt(200, 0), pt(200, 60), pt(206, 72), pt(218, 78), pt(300, 78)], 8)].map(line))).toEqual([]);
  });
  it('is opened into a loop or a court, with every street still joined and nothing new meeting badly', () => {
    const was = [main, up, tip, down], r = open(was);
    expect(r.opened).toBe(1);
    expect(doublesBack(r.streets.map(line))).toEqual([]);
    expect(badMeetings(r.streets.map(line), 70).length).toBeLessThanOrEqual(badMeetings(was.map(line), 70).length);
    expect(r.streets.find((c) => c.id === 'm')).toBe(main);
    for (const c of r.streets.filter((x) => x.id !== 'm')) for (const [k, e] of [c.points[0]!, c.points[c.points.length - 1]!].entries()) if (!(k && c.culDeSac)) expect(r.streets.some((o) => o !== c && o.points.some((_, i) => i + 1 < o.points.length && near(e, o.points[i]!, o.points[i + 1]!)))).toBe(true);
  });
  it('stays as it is where no way to open it is sound, and streets without one are not touched (property)', async () => {
    const all = [main, up, tip, down];
    expect(open(all, () => false).streets).toBe(all);
    await fc.assert(fc.property(fc.array(fc.integer({ min: 40, max: 360 }), { maxLength: 6 }), (xs) => { const s = [main, ...xs.map((x, i) => street(`s${i}`, [pt(x, 0), pt(x, 90)], 0))]; return open(s).streets === s; }));
  });
  it('is gone from the 12.7 ha site with a fixed street and block, and those stay to the point', () => {
    const { doc } = proposeOn('bend');
    expect(doublesBack(doc.streets.filter((s) => !s.keep).map((s) => line({ ...s, corner: s.corner ?? 0 }))).filter((b) => b.at.x > 200)).toEqual([]);
    expect(doc.streets.find((s) => s.keep)!.points).toEqual([pt(190, 0), pt(190, 110), pt(260, 190), pt(400, 215)]);
    expect(doc.planned.find((b) => b.keep)!.ring).toEqual([pt(60, 130), pt(140, 130), pt(140, 190), pt(60, 190)]);
  }, 60_000);
});
const near = (p: Pt, a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l / l)); return Math.hypot(p.x - a.x - (b.x - a.x) * t, p.y - a.y - (b.y - a.y) * t) < 0.5; };
