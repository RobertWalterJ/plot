/** The traffic estimate (SPEC 4.4): every trip leaves the site once, by the shortest route, and only over a cited volume is a street flagged. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { pt } from '../../src/geometry/index.ts';
import { checkTraffic, LOCAL_VOLUME_RULE, sanitiseAccessPoints } from '../../src/app/access.ts';
import type { AccessPoint } from '../../src/principles/curvilinear.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { estimateTraffic } from '../../src/principles/traffic.ts';
import { externalClassOf, roadRank } from '../../src/principles/mainStreets.ts';

const street = (id: string, ...p: [number, number][]) => ({ id, kind: 'street' as const, points: p.map(([x, y]) => pt(x, y)) });
const at = (id: string, x: number, y: number, externalClass = 'local', movement: AccessPoint['movement'] = 'full'): AccessPoint & { id: string } => ({ id, at: pt(x, y), externalClass, movement });
// A main street from west to east with a court off its middle.
const streets = [street('main', [0, 0], [200, 0]), street('court', [100, 0], [100, 80])];
const volume = (r: ReturnType<typeof estimateTraffic>, id: string) => r.streets.find((s) => s.id === id)?.volume;

describe('traffic estimate', () => {
  it('carries a court out to the street it is on, and on to the only access point', () => {
    const r = estimateTraffic({ streets, homes: [{ at: pt(110, 60), units: 4 }, { at: pt(150, 10), units: 1 }], access: [at('w', 0, 0)], tripsPerHome: 10 });
    expect(volume(r, 'court')).toBe(40);
    expect(volume(r, 'main')).toBe(50);
    expect(r.access).toEqual([{ id: 'w', volume: 50 }]);
  });
  it('sends homes to the nearest access point, and in the other case to the busier road, and keeps the larger', () => {
    const homes = [{ at: pt(20, 5), units: 3 }, { at: pt(180, 5), units: 2 }];
    const same = estimateTraffic({ streets, homes, access: [at('w', 0, 0), at('e', 200, 0)], tripsPerHome: 10 });
    expect(same.access.map((a) => a.volume)).toEqual([30, 20]);
    const busier = estimateTraffic({ streets, homes, access: [at('w', 0, 0), at('e', 200, 0, 'arterial')], tripsPerHome: 10 });
    expect(busier.access.map((a) => a.volume)).toEqual([30, 50]);
  });
  it('sends nothing to a future connection, or to a point no street reaches', () => {
    const homes = [{ at: pt(180, 5), units: 1 }];
    expect(estimateTraffic({ streets, homes, access: [at('w', 0, 0), at('f', 200, 0, 'arterial', 'future-connection'), at('x', 150, 90)], tripsPerHome: 10 }).access).toEqual([{ id: 'w', volume: 10 }]);
    expect(estimateTraffic({ streets, homes, access: [], tripsPerHome: 10 })).toEqual({ streets: [], access: [], cutOff: 1 });
  });
  it('says how many homes have no way out, and joins a street drawn a hair off the one it meets', () => {
    const homes = [{ at: pt(110, 60), units: 4 }];
    const run = (off: number) => estimateTraffic({ streets: [street('main', [0, 0], [200, 0]), street('court', [100, off], [100, 80])], homes, access: [at('w', 0, 0)], tripsPerHome: 10 });
    expect(run(0.0005)).toMatchObject({ cutOff: 0, access: [{ id: 'w', volume: 40 }] });
    expect(run(5)).toMatchObject({ cutOff: 4, access: [{ id: 'w', volume: 0 }] });
  });
  it('loses no trip: with roads of one class, the access points together take every trip', async () => {
    await fc.assert(fc.property(fc.array(fc.record({ x: fc.integer({ min: 0, max: 200 }), y: fc.integer({ min: -30, max: 90 }), units: fc.integer({ min: 1, max: 5 }) }), { minLength: 1, maxLength: 20 }), (hs) => {
      const loop = [...streets, street('loop', [40, 0], [40, 80], [100, 80])];
      const r = estimateTraffic({ streets: loop, homes: hs.map((h) => ({ at: pt(h.x, h.y), units: h.units })), access: [at('w', 0, 0), at('e', 200, 0)], tripsPerHome: 10 });
      const all = 10 * hs.reduce((s, h) => s + h.units, 0);
      expect(r.access.reduce((s, a) => s + a.volume, 0)).toBeCloseTo(all, 6);
      for (const s of r.streets) expect(s.volume).toBeLessThanOrEqual(all + 1e-6);
    }));
  });
  it('flags a street over the cited volume only, and nothing without a rule', () => {
    const rules = loadCombined(['toronto-dips/local-streets']);
    const homes = (units: number) => [{ at: pt(110, 60), units }];
    expect(checkTraffic([at('w', 0, 0)], streets, homes(200), rules).violations).toEqual([]);
    const over = checkTraffic([at('w', 0, 0)], streets, homes(400), rules).violations;
    expect(over.map((v) => v.geometryRef)).toEqual(['main', 'court']);
    expect(over[0]).toMatchObject({ ruleId: LOCAL_VOLUME_RULE, required: 2500 });
    expect(over[0]!.provided - over[0]!.required).toBe(over[0]!.delta);
    expect(over[0]!.citation.document).toContain('Road Classification');
    expect(checkTraffic([at('w', 0, 0)], streets, homes(400)).violations).toEqual([]);
  });
});

describe('outside road class', () => {
  it('reads the names earlier projects saved', () => {
    expect(['major-local', 'minor-arterial', 'Collector', 'unknown', ''].map(externalClassOf)).toEqual(['local', 'arterial', 'collector', 'local', 'local']);
    expect(roadRank('arterial')).toBeGreaterThan(roadRank('collector'));
    expect(sanitiseAccessPoints([{ id: 'a', at: pt(0, 0), externalClass: 'major-local', movement: 'full' }])[0]!.externalClass).toBe('local');
  });
});
