/** Short courts reach a band of land too deep for one row of lots and too shallow for a full court (SPEC 6.3). Synthetic site, streets only. */
import { describe, expect, it } from 'vitest';
import { polygon, pt, totalArea } from '../../src/geometry/index.ts';
import { distToLine, Layout, repair, reseat, SEARCH, type Placed } from '../../src/principles/curvilinear.ts';

const spec = { roadClass: 'local', width: 18.5, minRadius: 18 };
const D = 34, R = 15.25;
/** A street along the top of a site, with a band of land `deep` below it. */
const band = (deep: number, wide = 400) => {
  const y = deep + spec.width / 2, L = new Layout({ site: polygon([pt(0, 0), pt(wide, 0), pt(wide, y + D + spec.width / 2), pt(0, y + D + spec.width / 2)]), collector: spec, local: spec, lotDepth: D, maxLotDepth: 45, spacing: 80, courtLength: 85, bulbRadius: R, sway: 0 });
  const shape = [pt(0, y), pt(wide, y)];
  L.push({ line: { id: 'S', points: shape, roadClass: 'local' }, shape, width: spec.width, bulb: null, parent: -1, side: 0 });
  return { L, shape, left: () => totalArea(L.unserved()) };
};
const courts = (L: Layout): Placed[] => L.placed.filter((p) => p.bulb);

describe('short courts', () => {
  it('reach a band no full court fits, and only when asked for', () => {
    const { L, shape, left } = band(90), before = left();
    repair(L, shape, 170, 60);
    expect(courts(L)).toHaveLength(0);
    repair(L, shape, 170, 60, { short: true });
    expect(courts(L).length).toBeGreaterThan(0);
    expect(left()).toBeLessThan(0.7 * before);
  });
  it('keep two rows of lots from every street but the one they leave', () => {
    const { L, shape } = band(90);
    repair(L, shape, 170, 60, { short: true });
    const cs = courts(L), two = 2 * D * (1 - SEARCH.bulbSqueeze);
    for (const c of cs) {
      // The turning circle stays clear of its own street, by the gap at most.
      const gap = distToLine(c.bulb!, shape) - R - spec.width / 2;
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThanOrEqual(SEARCH.shortGap * D + 1e-6);
      for (const o of cs) if (o !== c) expect(Math.hypot(o.bulb!.x - c.bulb!.x, o.bulb!.y - c.bulb!.y)).toBeGreaterThanOrEqual(2 * R + two - 1e-6);
    }
  });
  it('are tried out of the way of each other, every one of them, and never to leave more land', () => {
    const { L, shape, left } = band(90);
    // Two badly placed courts, each shutting out better ones; both are looked at, though the first move copies the list.
    for (const x of [70, 330]) {
      const fit = L.fitCourt([pt(x, shape[0]!.y)], pt(0, -1), spec.width, spec.width / 2 + 2 * R + SEARCH.shortGap * D)!;
      L.push({ line: { id: 'K', points: fit.points, roadClass: 'local', culDeSac: true }, shape: fit.points, width: spec.width, bulb: fit.bulb, parent: 0, side: 0, short: true });
    }
    const was = left(), tried: number[] = [];
    reseat(L, (x) => { tried.push(x.placed.length); return -totalArea(x.unserved()); }, shape, 170, 60);
    expect(left()).toBeLessThanOrEqual(was + 1e-6);
    for (const p of L.placed) expect(p.parent).toBeLessThan(L.placed.length);
    expect(tried.length).toBeGreaterThan(0);
  });
});
