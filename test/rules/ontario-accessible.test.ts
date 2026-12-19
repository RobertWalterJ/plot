import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { accessibleWidths, allocateAccessible, combineRulesets, loadRuleset, resolve, type TypeAPolicy } from '../../src/rules/index.ts';
import { readJson, toronto } from '../helpers.ts';

const on = loadRuleset(readJson('rulesets/ontario-191-11/accessible-parking.json'));
const count = (totalSpaces: number) => resolve(on, 'parking.accessible.count.provincial', { totalSpaces }).value;
const typeAMin = (totalSpaces: number) =>
  resolve(on, 'parking.accessible.typeA.minimum', { totalSpaces, accessibleCount: count(totalSpaces) }).value;

describe('O. Reg. 191/11 accessible counts, 80.36(1)', () => {
  it.each([
    [0, 0], [1, 1], [12, 1],        // para. 1
    [13, 1], [25, 1], [26, 2], [100, 4], // para. 2: 4%, rounded up
    [101, 5], [150, 6], [200, 7],   // para. 3: 1 + 3%
    [201, 7], [500, 12], [1000, 22], // para. 4: 2 + 2%
    [1001, 22], [2000, 31],         // para. 5: 11 + 1%
  ])('%s parking spaces need %s accessible', (total, expected) => {
    expect(count(total)).toBe(expected);
  });

  it('cites the paragraph that applies', () => {
    expect(resolve(on, 'parking.accessible.count.provincial', { totalSpaces: 150 }).citation.clause).toBe('80.36(1), para. 3');
  });

  it('Type A minimum is half, rounded down; one Type A for 12 spaces or fewer', () => {
    expect(typeAMin(10)).toBe(1);
    expect(typeAMin(100)).toBe(2); // 4 accessible: 2 A + 2 B
    expect(typeAMin(150)).toBe(3); // 6 accessible: 3 A + 3 B
    expect(typeAMin(200)).toBe(3); // 7 accessible: 3 A + 4 B (odd space may be B)
  });

  it('dimensions', () => {
    expect(resolve(on, 'parking.accessible.typeA.width').value).toBe(3.4);
    expect(resolve(on, 'parking.accessible.typeB.width').value).toBe(2.4);
    expect(resolve(on, 'parking.accessible.accessAisle.width').value).toBe(1.5);
  });

  it('never needs fewer accessible spaces for a bigger facility (property)', async () => {
    await fc.assert(fc.property(fc.integer({ min: 0, max: 5000 }), (n) => {
      expect(count(n + 1)).toBeGreaterThanOrEqual(count(n));
    }));
  });
});

describe('Type A / Type B allocation', () => {
  const required = resolve(on, 'parking.accessible.count.provincial', { totalSpaces: 200 }); // 7
  const minA = resolve(on, 'parking.accessible.typeA.minimum', { totalSpaces: 200, accessibleCount: 7 }); // 3
  const alloc = (policy: TypeAPolicy, mode: 'as-of-right' | 'flex' | 'relief' = 'as-of-right', totalRequested?: number) =>
    allocateAccessible({ required, typeAMinimum: minA, policy, mode, geometryRef: 'lot-1', totalRequested });

  it('defaults developers to the minimum Type A', () => {
    expect(alloc({ kind: 'minimum' })).toMatchObject({ total: 7, typeA: 3, typeB: 4, violations: [] });
  });

  it('lets a project provide more Type A, or more accessible spaces in total', () => {
    expect(alloc({ kind: 'count', count: 5 })).toMatchObject({ typeA: 5, typeB: 2 });
    expect(alloc({ kind: 'all' })).toMatchObject({ typeA: 7, typeB: 0 });
    expect(alloc({ kind: 'all' }, 'as-of-right', 10)).toMatchObject({ total: 10, typeA: 10 });
  });

  it('holds the minimums outside relief mode', () => {
    expect(alloc({ kind: 'count', count: 1 })).toMatchObject({ typeA: 3, adjusted: true });
    expect(alloc({ kind: 'minimum' }, 'flex', 5)).toMatchObject({ total: 7, adjusted: true });
  });

  it('logs shortfalls in relief mode', () => {
    const r = alloc({ kind: 'count', count: 1 }, 'relief', 5);
    expect(r).toMatchObject({ total: 5, typeA: 1, typeB: 4 });
    expect(r.violations.map((v) => v.ruleId)).toEqual(['parking.accessible.count.provincial', 'parking.accessible.typeA.minimum']);
    expect(r.violations[1]!.delta).toBe(-2);
  });
});

describe('Toronto and Ontario together', () => {
  it('combine without clashing rule ids', () => {
    const both = combineRulesets(toronto(), on);
    expect(both.rules.get('parking.driveAisle.width')!.source).toBe('toronto-569-2013/chapter-200-parking');
    expect(both.rules.get('parking.accessible.typeB.width')!.source).toBe('ontario-191-11/accessible-parking');
    expect(both.options.has('accessibleStandard')).toBe(true);
  });

  it('Toronto holds every non-parallel accessible space, Type B included, to 3.4 m', () => {
    const w = accessibleWidths(combineRulesets(toronto(), on), { parallel: false });
    expect(w.typeA.value).toBe(3.4);
    expect(w.typeB.value).toBe(3.4);
    expect(w.typeB.ruleId).toBe('parking.accessible.width');
  });

  it('a parallel accessible space is 2.6 m in Toronto (200.15.1(2)(B)), so Type B is 2.6 m and Type A keeps the provincial 3.4 m', () => {
    const w = accessibleWidths(combineRulesets(toronto(), on), { parallel: true });
    expect(w.typeA.value).toBe(3.4);
    expect(w.typeB.value).toBe(2.6);
  });

  it('the earlier Toronto text (3.9 m) governs both types when selected', () => {
    const w = accessibleWidths(combineRulesets(toronto(), on), { parallel: false }, { settings: { accessibleStandard: 'pre-579-2017' } });
    expect([w.typeA.value, w.typeB.value]).toEqual([3.9, 3.9]);
  });

  it('without a municipal minimum, the provincial widths apply', () => {
    const w = accessibleWidths(on);
    expect([w.typeA.value, w.typeB.value]).toEqual([3.4, 2.4]);
  });

  it('refuse to combine a ruleset with itself', () => {
    expect(() => combineRulesets(on, on)).toThrow(/in both/);
  });
});
