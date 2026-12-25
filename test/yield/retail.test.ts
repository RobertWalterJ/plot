import { describe, expect, it } from 'vitest';
import { mixedUseGate, retailCapacity, type RetailInput } from '../../src/yield/index.ts';

const gate = (input: RetailInput, more: Partial<Parameters<typeof mixedUseGate>[0]> = {}) =>
  mixedUseGate({ capacity: retailCapacity(input), competing: input.competing, frontage: 'a collector', homesInWalk: 400, peopleInWalk: 1000, cornerStore: 139, ...more });
const failed = (g: ReturnType<typeof gate>) => g.tests.filter((t) => !t.pass).map((t) => t.test);

describe('retail capacity', () => {
  // The worked example of docs/METHODS.md, section 8: the Southeast Courtice study.
  const courtice = { newPeople: 6531, areaPeople: 21494, competing: 0 };
  it('repeats the Courtice worked example', () => {
    const { low, base, high } = retailCapacity(courtice);
    expect(Math.round(base.spending)).toBe(46_013_145);
    expect([base.floor, base.own, base.local, base.localOwn].map(Math.round)).toEqual([13_299, 5232, 7850, 3172]);
    expect(low.floor).toBeLessThan(base.floor);
    expect(high.floor).toBeGreaterThan(base.floor);
  });
  it('keeps the new homes and the community apart, takes shops nearby off, and allows for vacancy and outside trade', () => {
    const own = retailCapacity({ ...courtice, areaPeople: 0 }).base, area = retailCapacity({ ...courtice, newPeople: 0 }).base;
    expect(own.local + area.local).toBeCloseTo(retailCapacity(courtice).base.local, 6);
    expect(area.localOwn).toBe(0);
    expect(retailCapacity({ ...courtice, competing: 2850.255 }).base.room).toBeCloseTo(5000, 2);
    expect(retailCapacity({ ...courtice, competing: 2850.255, vacancy: 0.05 }).base.room).toBeCloseTo(7850.255 / 0.95 - 2850.255, 2);
    expect(retailCapacity({ ...courtice, competing: 1e6 }).base.room).toBe(0);
    expect(retailCapacity({ ...courtice, inflow: 0.1 }).base.spending).toBeCloseTo(46_013_144.8 / 0.9, 0);
  });
});

describe('the mixed use check', () => {
  it('an isolated 100-home site with no trade from round it is homes only', () => {
    const g = gate({ newPeople: 250, areaPeople: 0, competing: 0 }, { homesInWalk: 100, peopleInWalk: 250 });
    expect([g.pass, g.size]).toEqual([false, 'none']);
    expect(g.advice).toMatch(/^Homes only/);
  });
  it('shops nearby left blank are not known, and stop the check from passing', () => {
    const g = gate({ newPeople: 1000, areaPeople: 3000, competing: null });
    expect([g.pass, failed(g)]).toEqual([false, ['competition']]);
    expect(gate({ newPeople: 1000, areaPeople: 3000, competing: 0 }).pass).toBe(true);
  });
  it('needs every test to pass, and says which did not', () => {
    const input = { newPeople: 1000, areaPeople: 3000, competing: 0 };
    expect(failed(gate(input, { frontage: null }))).toEqual(['frontage']);
    expect(failed(gate(input, { homesInWalk: 40, peopleInWalk: 100 }))).toEqual(['access']);
    expect(failed(gate({ ...input, competing: 5000 }))).toEqual(['demand']);
    expect(gate(input, { frontage: null }).pass).toBe(false);
  });
  it('sizes what it suggests to the room there is', () => {
    const size = (newPeople: number) => gate({ newPeople, areaPeople: 0, competing: 0 }).size;
    expect([400, 700, 4000, 8000].map(size)).toEqual(['corner', 'cluster', 'main-street', 'centre']);
  });
});
