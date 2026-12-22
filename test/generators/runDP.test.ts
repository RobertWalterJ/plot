/**
 * The whole-run shortest path (docs/proposals/decision.md, Step 1), on synthetic runs: against a brute-force oracle,
 * lazy validation against eager, a frontage of 1.9 lot widths, lot groups, pinned stations and determinism.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { lattice, solveRun, type RunKind, type RunProblem } from '../../src/generators/lots/runDP.ts';

const COUNT = 1e6;
const det: RunKind = { id: 'det', lots: 1, minWidth: 10, maxWidth: 20 };
const semi: RunKind = { id: 'semi', lots: 2, minWidth: 7, maxWidth: 14 };
const grid = (L: number, step: number) => Array.from({ length: Math.floor(L / step) }, (_, i) => (i + 1) * step);

/** Every division of the lattice, by recursion: the cheapest cost whose lot edges all pass `ok`. */
function oracle(p: RunProblem, ok: (a: number, b: number, k: RunKind) => boolean): number {
  const S = lattice(p.length, p.stations);
  const memo = new Map<string, number>();
  const go = (i: number, last: string): number => {
    if (i === S.length - 1) return 0;
    const key = `${i}|${last}`;
    if (memo.has(key)) return memo.get(key)!;
    let best = Infinity;
    for (let j = i + 1; j < S.length; j++) {
      const span = S[j]! - S[i]!;
      for (const kind of [null, ...p.kinds]) {
        if (kind && (span / kind.lots < kind.minWidth - 1e-6 || span / kind.lots > kind.maxWidth + 1e-6 || !ok(S[i]!, S[j]!, kind))) continue;
        const c = p.cost(S[i]!, S[j]!, kind);
        if (!Number.isFinite(c)) continue;
        const sw = kind && last !== '-' && last !== kind.id ? (p.switchCost ?? 0) : 0;
        best = Math.min(best, c + sw + go(j, kind ? kind.id : '-'));
      }
    }
    memo.set(key, best);
    return best;
  };
  return go(0, '-');
}

/** A cost: a lot count first, then evenness (squared width), open land by the metre. */
const plainCost = (gapPerM: number) => (a: number, b: number, k: RunKind | null) => (k ? -COUNT * k.lots + ((b - a) / k.lots) ** 2 * k.lots : gapPerM * (b - a));

describe('solveRun: the whole-run shortest path', () => {
  it('finds the oracle optimum, with validation done lazily (property)', async () => {
    await fc.assert(fc.property(fc.integer({ min: 10, max: 34 }), fc.integer({ min: 0, max: 1000 }), fc.boolean(), (L, seed, withSemi) => {
      // A failing edge set from the seed: deterministic, independent of the search order.
      const ok = (a: number, b: number, k: RunKind) => ((Math.round(a * 7) * 31 + Math.round(b * 13) * 17 + k.lots + seed) % 5) !== 0;
      const p: RunProblem = { length: L, stations: grid(L, 2), kinds: withSemi ? [det, semi] : [det], cost: plainCost(COUNT / 10), switchCost: 50, validate: ok, maxRounds: 10_000 };
      const got = solveRun(p);
      const want = oracle(p, ok);
      expect(got).not.toBeNull();
      expect(got!.cost).toBeCloseTo(want, 6);
    }), { numRuns: 60, seed: 11 });
  });

  it('lazy validation gives the same division as checking every edge first', () => {
    for (const L of [23, 31, 47, 58]) {
      const ok = (a: number, b: number) => Math.round(a + b) % 3 !== 0;
      const lazy = solveRun({ length: L, stations: grid(L, 1), kinds: [det], cost: plainCost(COUNT / 10), validate: ok, maxRounds: 10_000 });
      const eagerCost = (a: number, b: number, k: RunKind | null) => (k && !ok(a, b) ? Infinity : plainCost(COUNT / 10)(a, b, k));
      const eager = solveRun({ length: L, stations: grid(L, 1), kinds: [det], cost: eagerCost, validate: () => true, maxRounds: 1 });
      expect(lazy!.edges).toEqual(eager!.edges);
      // Lazy validation checks far fewer edges than there are.
      expect(lazy!.validated).toBeLessThan(L * 10);
    }
  });

  it('gives a frontage of 1.9 lot widths one wide lot, not a lot and open land', () => {
    const r = solveRun({ length: 19, stations: grid(19, 0.5), kinds: [det], cost: plainCost(COUNT / 10), validate: () => true, maxRounds: 10 })!;
    expect(r.edges).toEqual([{ a: 0, b: 19, kind: det }]);
  });

  it('keeps a group of lots together: a semi edge is two lots of one width', () => {
    const r = solveRun({ length: 30, stations: grid(30, 1), kinds: [semi], cost: plainCost(COUNT / 10), validate: () => true, maxRounds: 10 })!;
    const lots = r.edges.filter((e) => e.kind);
    expect(lots.length).toBe(2);
    for (const e of lots) { expect((e.b - e.a) / 2).toBeGreaterThanOrEqual(semi.minWidth); expect((e.b - e.a) / 2).toBeLessThanOrEqual(semi.maxWidth); }
  });

  it('passes through a pinned station: no lot spans a hand-pinned side lot line', () => {
    const r = solveRun({ length: 40, stations: grid(40, 1), pinned: [13.5], kinds: [det], cost: plainCost(COUNT / 10), validate: () => true, maxRounds: 10 })!;
    expect(r.edges.some((e) => Math.abs(e.b - 13.5) < 1e-9)).toBe(true);
    expect(r.edges.every((e) => !(e.a < 13.5 - 1e-9 && e.b > 13.5 + 1e-9))).toBe(true);
  });

  it('falls back to open land where no lot passes, and is deterministic', () => {
    const p: RunProblem = { length: 25, stations: grid(25, 1), kinds: [det], cost: plainCost(COUNT / 10), validate: () => false, maxRounds: 10_000 };
    const a = solveRun(p)!, b = solveRun(p)!;
    expect(a.edges.every((e) => e.kind === null)).toBe(true);
    expect(a).toEqual(b);
  });

  it('forbids what the whole-path check rejects, and searches again', () => {
    // Reject any division with two neighbouring lots more than 1 m apart in width.
    const check = (edges: readonly { a: number; b: number; kind: RunKind | null }[]) => {
      const lots = edges.filter((e) => e.kind);
      for (let i = 0; i + 1 < lots.length; i++) if (Math.abs((lots[i]!.b - lots[i]!.a) - (lots[i + 1]!.b - lots[i + 1]!.a)) > 1 + 1e-9) return [lots[i]!];
      return [];
    };
    const cost = (a: number, b: number, k: RunKind | null) => (k ? -COUNT + (Math.abs(b - a - 10) < 1e-9 ? -5 : 0) : COUNT / 10 * (b - a));
    const r = solveRun({ length: 33, stations: grid(33, 1), kinds: [det], cost, validate: () => true, check, maxRounds: 1000 })!;
    const w = r.edges.filter((e) => e.kind).map((e) => e.b - e.a);
    expect(w.length).toBe(3);
    for (let i = 0; i + 1 < w.length; i++) expect(Math.abs(w[i]! - w[i + 1]!)).toBeLessThanOrEqual(1 + 1e-9);
  });
});
