/** Comparing scenarios: what is not known stays unknown, and one beats another only as Pareto dominance has it (SPEC Phase 3). */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compare, standings, UNDECIDED, type Measures, type Objective } from '../../src/core/scenarios.ts';
import { basisNote, basisOf } from '../../src/app/scenarios.ts';
import { freshDoc } from '../../src/app/docmodel.ts';

const G: Objective[] = [{ measure: 'units', better: 'more' }, { measure: 'road', better: 'less' }];
const beaten = (m: Measures[], goals = G, group = m.map(() => 's')) => standings(m, goals, group).map((s) => s.beatenBy);

describe('comparing scenarios', () => {
  it('shows a missing value as not known, never as none, and a type left out as none', () => {
    const rows = compare([{ units: 10, population: 30, 'units: semi': 2 }, { units: 12 }]), of = (k: string) => rows.find((r) => r.measure === k)!;
    expect(of('population')).toEqual({ measure: 'population', values: [30, null], deltas: [0, null] });
    expect(of('units: semi')).toEqual({ measure: 'units: semi', values: [2, 0], deltas: [0, -2] });
    expect(compare([{ units: 1 }, { units: 1, population: 3 }])[1]!.deltas).toEqual([null, null]);
  });
  it('is beaten by one as good on every goal and better on at least one', () => {
    expect(beaten([{ units: 10, road: 5 }, { units: 10, road: 4 }])).toEqual([[1], []]);
    expect(beaten([{ units: 10, road: 5 }, { units: 12, road: 6 }])).toEqual([[], []]);
    expect(beaten([{ units: 10, road: 5 }, { units: 10, road: 5 }])).toEqual([[], []]);
    expect(beaten([{ units: 10, road: 5 }, { units: 10, road: 5 + 1e-12 }])).toEqual([[], []]);
    expect(beaten([{ units: 1, road: 9 }, { units: 5, road: 1 }], [])).toEqual([[], []]);
  });
  it('neither beats nor is beaten with a goal not known or homes not decided', () => {
    expect(standings([{ units: 10, road: 5 }, { units: 12 }], G, ['s', 's'])).toEqual([{ unknown: [], beatenBy: [] }, { unknown: ['road'], beatenBy: [] }]);
    expect(standings([{ units: 10, road: 5 }, { units: 8, road: 6, [UNDECIDED]: 1 }], G, ['s', 's'])[1]).toEqual({ unknown: ['units'], beatenBy: [] });
    // A goal homes do not enter is still compared.
    expect(beaten([{ road: 5 }, { road: 6, [UNDECIDED]: 1 }], [G[1]!])).toEqual([[], [0]]);
  });
  it('does not compare across sites or rules', () => {
    expect(beaten([{ units: 10, road: 5 }, { units: 12, road: 4 }], G, ['s', 't'])).toEqual([[], []]);
    const a = freshDoc(), other = { ...a, zoningId: 'other' }, site = { ...a, boundary: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }] };
    expect([a, other, site].map((d) => basisNote(basisOf(d), basisOf(a)))).toEqual([null, 'Different rules', 'Different site']);
  });
  it('always leaves one unbeaten, is never mutual, and carries through', async () => {
    const one = fc.record({ units: fc.integer({ min: 0, max: 4 }), road: fc.integer({ min: 0, max: 4 }) });
    await fc.assert(fc.property(fc.array(one, { minLength: 1, maxLength: 7 }), (m) => {
      const b = beaten(m);
      expect(b.some((x) => !x.length)).toBe(true);
      b.forEach((x, i) => x.forEach((j) => { expect(b[j]).not.toContain(i); for (const k of b[j]!) expect(x).toContain(k); }));
    }));
  });
});
