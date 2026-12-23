/** Low impact development (SPEC 19.7): storage from the person's own dimensions, and suggested places with no size. */
import { describe, expect, it } from 'vitest';
import { pointInPolygon, pt, rect } from '../src/geometry/index.ts';
import { LID_KINDS, LID_NEEDS, lidFeatures, lidPlaces, lidRing, lidStorage, sanitiseLid, type LidItem } from '../src/stormwater/lid.ts';
import { waterBalanceEstimate } from '../src/stormwater/waterBalance.ts';
import { RuleBook } from '../src/grading/rulebook.ts';
import { gradingRules } from './grading/layout.ts';
import { defaultGrading, mergeGrading } from '../src/app/gradingModel.ts';
import { lidOnLots, lidPlacesFor } from '../src/app/lidModel.ts';
import { loadCombined } from '../src/app/rulesets.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

const trench: LidItem = { id: 't', kind: 'trench', length: 20, width: 2, depth: 1.5, voidRatio: 0.4 };

describe('storage', () => {
  it('is worked out from the dimensions given, and unknown while one is missing', () => {
    expect(lidStorage(trench)).toBeCloseTo(24, 9);
    expect(lidStorage({ id: 'k', kind: 'tank', volume: 60 })).toBe(60);
    expect(lidStorage({ id: 'r', kind: 'rooftop', area: 500, depth: 0.05 })).toBeCloseTo(25, 9);
    expect(lidStorage({ id: 'g', kind: 'green_roof', area: 500, depth: 0.1, voidRatio: 0.3 })).toBeCloseTo(15, 9);
    for (const kind of LID_KINDS) {
      const full = Object.fromEntries(LID_NEEDS[kind].map((k) => [k, 0.5]));
      expect(lidStorage({ id: 'x', kind, ...full })).toBeGreaterThan(0);
      for (const k of LID_NEEDS[kind]) expect(lidStorage({ id: 'x', kind, ...full, [k]: undefined })).toBeNull();
    }
  });

  it('counts toward the water balance only where water stays on the site', () => {
    const items: LidItem[] = [trench, { id: 'k', kind: 'tank', volume: 60 }, { id: 'u', kind: 'tank', volume: 10, reuse: true }, { id: 'r', kind: 'rooftop', area: 500, depth: 0.05 }, { id: 'e', kind: 'soakaway' }];
    const w = waterBalanceEstimate(new RuleBook(gradingRules()), { siteArea: 10_000, imperviousArea: 6000, lid: lidFeatures(items) });
    expect(w.lid.map((l) => l.id)).toEqual(['t', 'u']);
    expect(w.providedByLid).toBeCloseTo(34, 9);
    expect(w.requiredVolume).toBeCloseTo(30, 9);
    expect(w.meets).toBe(true);
    // Only the trench takes open ground.
    expect(w.perviousArea).toBeCloseTo(4000 - 40, 9);
  });

  it('is drawn to its size where it stands', () => {
    const r = lidRing({ ...trench, at: pt(100, 50), angle: Math.PI / 2 })!;
    expect(Math.max(...r.map((p) => p.y)) - Math.min(...r.map((p) => p.y))).toBeCloseTo(20, 9);
    expect(Math.max(...r.map((p) => p.x)) - Math.min(...r.map((p) => p.x))).toBeCloseTo(2, 9);
    expect(lidRing(trench)).toBeNull();
  });
});

describe('suggested places', () => {
  it('goes to the low side of a park and the low end of a lane, and gives no size', () => {
    const q = { open: [rect(0, 0, 60, 40)], lanes: [{ centreline: [pt(0, 100), pt(50, 100), pt(100, 100)] }], flanks: [] };
    const p = lidPlaces({ ...q, level: (a) => 100 - a.x * 0.01 }, pointInPolygon);
    expect(p.map((x) => x.where)).toEqual(['park', 'lane']);
    expect(p[0]!.at.x).toBeGreaterThan(40);
    expect(pointInPolygon(p[0]!.at, q.open[0]!)).toBe(true);
    expect(p[1]!.at.x).toBe(75);
    expect(Object.keys(p[0]!).some((k) => (['length', 'width', 'depth', 'area', 'volume'] as string[]).includes(k))).toBe(false);
  });

  it('finds places on a laid out site: lanes, and boulevards off every lot, dropping any already taken', () => {
    const l = MEASUREMENT_SITES.find((s) => s.key === 'g10')!.make({ lanes: true }), rules = loadCombined(['toronto-dips/local-streets']);
    const places = lidPlacesFor(l.fab, l.roads.roads, rules, null, []);
    expect(places.filter((p) => p.where === 'lane')).toHaveLength(l.fab.lanes.length);
    const flank = places.filter((p) => p.where === 'boulevard');
    expect(flank.length).toBeGreaterThan(0);
    for (const p of flank) {
      expect(l.fab.lots.some((x) => pointInPolygon(p.at, x.polygon))).toBe(false);
      expect(l.roads.row.some((x) => pointInPolygon(p.at, x))).toBe(true);
    }
    expect(lidPlacesFor(l.fab, l.roads.roads, rules, null, [{ id: 'a', kind: 'trench', at: places[0]!.at }]).some((p) => p.at.x === places[0]!.at.x && p.at.y === places[0]!.at.y)).toBe(false);
    // Without a pavement width the mark still stands in the street, not on the lot line.
    const plain = lidPlacesFor(l.fab, l.roads.roads, loadCombined(['example/road-classes']), null, []).filter((p) => p.where === 'boulevard');
    for (const p of plain) expect(l.roads.row.some((x) => pointInPolygon(p.at, x))).toBe(true);
    const at = l.fab.lots[0]!.polygon.outer[0]!;
    expect(lidOnLots({ ...trench, at }, l.fab.lots)).toBe(true);
    expect(lidOnLots({ ...trench, length: 3, width: 1, at: flank[0]!.at, angle: flank[0]!.angle }, l.fab.lots)).toBe(false);
  }, 60_000);
});

describe('saved projects', () => {
  it('keep their LID, and an older one opens with none', () => {
    const saved = { ...defaultGrading(), lid: [{ ...trench, at: pt(1, 2), angle: 0.3 }] };
    expect(mergeGrading(JSON.parse(JSON.stringify(saved))).lid).toEqual(saved.lid);
    expect(mergeGrading({ pins: [] }).lid).toEqual([]);
    expect(sanitiseLid([{ id: 'x', kind: 'nope' }, { id: 'y', kind: 'trench', depth: -1, voidRatio: 3 }])).toEqual([{ id: 'y', kind: 'trench' }]);
  });
});
