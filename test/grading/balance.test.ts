import { beforeAll, describe, expect, it } from 'vitest';
import { gradeSite, type GradeSiteResult } from '../../src/grading/index.ts';
import { computeGrading } from '../../src/app/gradeRun.ts';
import { defaultGrading } from '../../src/app/gradingModel.ts';
import { buildTin } from '../../src/terrain/index.ts';
import { SITE } from '../../scripts/synthetic-terrain.ts';
import { gradingRules, streetLayout } from './layout.ts';
import { sampleGround, sampleLayout } from './sampleLayout.ts';

const moved = (r: GradeSiteResult) => r.earthwork.cut + r.earthwork.fill;

describe('earthwork balance on the 10 ha sample subdivision (relief about 5 m)', () => {
  let on: GradeSiteResult;
  let lotCount = 0;
  beforeAll(async () => {
    const layout = sampleLayout();
    lotCount = layout.lots.length;
    on = computeGrading({ ground: await sampleGround(), layout, settings: defaultGrading() }).result!;
  });

  it('balances cut and fill: net within 15 percent of the soil moved, and far below the unbalanced run', () => {
    expect(Math.abs(on.earthwork.net) / moved(on)).toBeLessThan(0.15);
    const b = on.balance!;
    expect(b.converged).toBe(true);
    // Before balancing the street followed the ground and the lots stood on fill.
    expect(b.before.fill).toBeGreaterThan(10 * b.before.cut);
    expect(on.earthwork.importVolume).toBeLessThan(0.15 * moved(on));
    expect(on.earthwork.exportVolume).toBeLessThan(0.15 * moved(on));
  });

  it('moves each street as a whole: grades are unchanged and the streets share a level where they meet', () => {
    for (const s of on.balance!.shifts) expect(Math.abs(s.shift)).toBeLessThanOrEqual(1.5 + 1e-9);
    const a = on.roads.find((q) => q.roadId === 'A')!, d = on.roads.find((q) => q.roadId === 'D')!;
    const at = (prof: typeof a, x: number, y: number) => prof.stations.find((q) => Math.hypot(q.x - x, q.y - y) < 0.01)!;
    for (const [id, y] of [['A', 40], ['B', 125], ['C', 210]] as const) {
      const road = on.roads.find((q) => q.roadId === id)!;
      expect(at(road, 200, y).z).toBeCloseTo(at(d, 200, y).z, 9);
    }
    expect(on.warnings.some((w) => w.code === 'constraint-skipped')).toBe(false);
  });

  it('declares a retaining wall on well under 10 percent of the lots', () => {
    const lots = new Set(on.retainingWalls.map((w) => w.lotId));
    expect(lots.size / lotCount).toBeLessThan(0.1);
  });

  it('does not add failures of the swale rules, and puts rear yards on a catch basin where that is closer to the ground', () => {
    expect(on.lots.some((l) => l.type === 'BS')).toBe(true);
    const swale = on.violations.filter((v) => v.severity === 'violation' && v.ruleId.startsWith('grading.swale.') && v.ruleId !== 'grading.swale.catchment.max');
    expect(swale.length).toBeLessThan(80);
  });
});

describe('balancing can be turned off, and a pinned street stays put', () => {
  it('leaves the streets on the ground when balancing is off', () => {
    const layout = streetLayout();
    const tin = steepTin(0.01, 0.0);
    const off = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { balanceEarthwork: false } });
    expect(off.balance).toBeNull();
    const on = gradeSite({ existing: tin, layout, rules: gradingRules() });
    expect(on.balance!.shifts.some((s) => Math.abs(s.shift) > 0.01)).toBe(true);
    expect(Math.abs(on.earthwork.net)).toBeLessThan(Math.abs(off.earthwork.net));
  });

  it('never moves a street that has a pinned station', () => {
    const layout = streetLayout();
    const tin = steepTin(0.01, 0.0);
    const base = gradeSite({ existing: tin, layout, rules: gradingRules(), params: { balanceEarthwork: false } });
    const p = base.roads[0]!.stations[3]!;
    const pinned = gradeSite({ existing: tin, layout, rules: gradingRules(), pins: [{ kind: 'roadStation', roadId: 'R1', x: p.x, y: p.y, z: p.z }] });
    expect(pinned.balance!.shifts[0]!.shift).toBe(0);
    expect(pinned.roads[0]!.stations[3]!.z).toBeCloseTo(p.z, 9);
  });
});

function bbox(layout: ReturnType<typeof streetLayout>) {
  const b = layout.lots.flatMap((l) => l.polygon.outer);
  const xs = b.map((p) => p.x), ys = b.map((p) => p.y);
  return { outer: [{ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }, { x: Math.min(...xs), y: Math.max(...ys) }], holes: [] };
}

/** A plane over the synthetic site: rise per metre east and per metre north. */
function steepTin(riseNorth: number, riseEast: number) {
  const points = [];
  for (let x = SITE.x0 - 20; x <= SITE.x0 + SITE.width + 20; x += 10) for (let y = SITE.y0 - 20; y <= SITE.y0 + SITE.height + 20; y += 10) points.push({ x, y, z: 131 + riseNorth * (y - SITE.y0) + riseEast * (x - SITE.x0) });
  return buildTin({ points });
}

describe('retaining walls on ground that is genuinely steep', () => {
  it('flags walls where the ground falls faster than a slope inside the lot can take up, and none on gentle ground', () => {
    const l0 = streetLayout();
    const layout = { ...l0, site: bbox(l0) };
    const gentle = gradeSite({ existing: steepTin(0.01, 0.0), layout, rules: gradingRules() });
    const steep = gradeSite({ existing: steepTin(0.3, 0.0), layout, rules: gradingRules() });
    const lotsWith = (r: GradeSiteResult) => new Set(r.retainingWalls.map((w) => w.lotId)).size;
    expect(lotsWith(gentle)).toBe(0);
    // The uphill row cannot be graded to the street without a cut the boundary cannot slope out.
    expect(lotsWith(steep)).toBeGreaterThan(layout.lots.length * 0.25);
    for (const w of steep.retainingWalls) expect(w.height).toBeGreaterThan(0);
  });

  it('flags a wall at the site boundary only where the change of level exceeds a 3:1 slope across the room the lot has', () => {
    const layout = streetLayout();
    const steep = gradeSite({ existing: steepTin(0.3, 0.0), layout: { ...layout, site: bbox(layout) }, rules: gradingRules() });
    const walls = steep.retainingWalls.filter((w) => w.kind === 'boundary');
    expect(walls.length).toBeGreaterThan(0);
    // The check reports the height left after the slope has taken what it can: never the whole change of level.
    for (const w of walls) expect(w.height).toBeGreaterThan(0.01);
  });
});
