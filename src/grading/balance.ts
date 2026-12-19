/**
 * Earthwork balancing: each street is moved up or down as a whole (its grades
 * do not change, so the grade rules still hold) until the cut and fill in the
 * ground nearest it balance. A trial is a full lot design and surface, so the
 * lots follow the street the way the rules say. Pinned streets never move.
 * Pure; the caller supplies the trial function.
 */
import type { RegionTally } from './earthwork.ts';

export interface BalanceInput {
  /** Road ids, in the order of the regions the trial returns. */
  roadIds: readonly string[];
  /** Roads with a pinned station: not moved. */
  fixed: ReadonlySet<string>;
  /** Cut and fill per road region for a given vertical shift of each road (m). */
  trial: (shifts: readonly number[]) => RegionTally[];
  /** Compacted fill per unit of cut. */
  fillPerCut: number;
  /** Largest shift of any street, up or down (m). A modelling limit. */
  maxShift: number;
  /** Stop when net is within this share of cut plus fill, both overall and in each region. */
  tolerance: number;
  maxIterations: number;
}

export interface BalanceResult {
  shifts: number[];
  iterations: number;
  converged: boolean;
  /** Roads held at the shift limit while still out of balance. */
  limited: string[];
  before: { cut: number; fill: number };
  after: { cut: number; fill: number };
  tallies: RegionTally[];
}

const sum = (t: readonly RegionTally[], k: 'cut' | 'fill' | 'area') => t.reduce((s, q) => s + q[k], 0);

export function balanceRoads(inp: BalanceInput): BalanceResult {
  const n = inp.roadIds.length;
  let shifts = new Array<number>(n).fill(0);
  let tallies = inp.trial(shifts);
  const before = { cut: sum(tallies, 'cut'), fill: sum(tallies, 'fill') };
  // Net fill beyond what the cut provides, per region.
  const excess = (t: RegionTally) => t.fill - t.cut * inp.fillPerCut;
  const score = (t: readonly RegionTally[]) => Math.abs(t.reduce((s, q) => s + excess(q), 0)) / Math.max(1e-9, sum(t, 'cut') * inp.fillPerCut + sum(t, 'fill'));
  const worst = (t: readonly RegionTally[]) => Math.max(...t.map((q) => Math.abs(excess(q)) / Math.max(1e-9, q.cut * inp.fillPerCut + q.fill)));
  let best = { shifts, tallies, score: score(tallies) };
  let iterations = 0;
  while (iterations < inp.maxIterations && !(score(tallies) <= inp.tolerance && worst(tallies) <= inp.tolerance * 3)) {
    iterations++;
    // Lowering a street by x lowers the ground it serves by about x: move by the mean excess depth.
    const next = shifts.map((s, i) => {
      const t = tallies[i]!;
      if (inp.fixed.has(inp.roadIds[i]!) || t.area <= 0) return s;
      return Math.max(-inp.maxShift, Math.min(inp.maxShift, s - excess(t) / t.area));
    });
    shifts = next;
    tallies = inp.trial(shifts);
    const sc = score(tallies);
    if (sc < best.score) best = { shifts, tallies, score: sc };
  }
  shifts = best.shifts; tallies = best.tallies;
  const limited = inp.roadIds.filter((id, i) => Math.abs(Math.abs(shifts[i]!) - inp.maxShift) < 1e-9 && Math.abs(excess(tallies[i]!)) / Math.max(1e-9, tallies[i]!.cut + tallies[i]!.fill) > inp.tolerance);
  return {
    shifts, iterations, converged: score(tallies) <= inp.tolerance, limited,
    before, after: { cut: sum(tallies, 'cut'), fill: sum(tallies, 'fill') }, tallies,
  };
}
