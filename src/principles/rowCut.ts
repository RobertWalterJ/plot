/**
 * Where a row of lots along one straight street line is best cut (SPEC 27.A4, A4a). The land is read as its depth behind each stretch of
 * the street. Of all the ways to cut it at those stretches, the one returned has the fewest parts that fail, and of those the least cost
 * by the measure of lotSize.ts. Nothing is sampled: every way is covered, one part at a time.
 */
import { sizeCost } from './lotSize.ts';

export interface RowWants {
  /** The size a lot wants to be (m2), and the least it may be. */ wanted: number; leastArea: number;
  /** The least width a lot may have (m). */ leastWidth: number;
  /** The least depth the house and its setbacks need (m). */ leastDepth: number;
  /** How much wider the deep part has to be where the lot has shallow land beside it (m): the rear yard of the shallow part turns the corner into it. */ turn?: number;
  /** The deepest a lot may be for its width. A lot on a corner is not held to it. */ ratio: number;
  /** What a lot at the start and at the end of the row needs in width more than the others (m), where it stands on a corner. Null where it does not. */ corner: readonly [number | null, number | null];
}
export interface RowCut { /** Where the row is cut, as distances from its start (m). */ at: number[]; /** Parts too narrow, too small, too shallow for the house, or too deep for their width. */ fails: number; cost: number }

type Read = { fails: number; cost: number };
/** Every part that starts at stretch i, longest last: whether it fails, and its cost. */
function reader(depths: readonly number[], step: number, w: RowWants) {
  const n = depths.length;
  return { n, from(i: number, to: number, each: (j: number, p: Read) => void): void {
    let area = 0, run = 0, here = 0, best = 0, deep = 0, shallow = false;
    for (let j = i + 1; j <= to; j++) {
      // The house stands on the widest stretch deep enough for it. The lot is as deep as that stretch is, in the middle.
      const d = depths[j - 1]!; area += d * step; if (d >= w.leastDepth - 1e-6) { run += step; here += d * step; if (run > best) { best = run; deep = here / run; } } else { run = 0; here = 0; shallow = true; }
      const a = i === 0 ? w.corner[0] : null, b = j === n ? w.corner[1] : null, more = Math.max(0, a ?? 0, b ?? 0), least = w.leastWidth + more, wide = (j - i) * step;
      const fails = wide < least - 1e-6 || area < w.leastArea - 1e-6 || best < least + (shallow ? w.turn ?? 0 : 0) - 1e-6 || (a === null && b === null && deep > w.ratio * wide + 1e-6);
      each(j, { fails: fails ? 1 : 0, cost: sizeCost({ area, wanted: w.wanted * (least / w.leastWidth) }) });
    }
  } };
}
/** The cost of one given way of cutting, by the same reading. Cuts go to the nearest stretch. */
export function costOfCut(depths: readonly number[], step: number, w: RowWants, at: readonly number[]): Omit<RowCut, 'at'> {
  const r = reader(depths, step, w), k = [0, ...at.map((x) => Math.round(x / step)), r.n], out = { fails: 0, cost: 0 };
  k.slice(1).forEach((j, i) => { let got: Read = { fails: 1, cost: 0 }; r.from(k[i]!, j, (_, p) => { got = p; }); out.fails += got.fails; out.cost += got.cost; }); return out;
}
export function bestRowCut(depths: readonly number[], step: number, w: RowWants): RowCut {
  const r = reader(depths, step, w), less = (a: { fails: number; cost: number }, b: { fails: number; cost: number }) => a.fails < b.fails || (a.fails === b.fails && a.cost < b.cost - 1e-9);
  const best = Array.from({ length: r.n + 1 }, (_, j) => ({ fails: j ? Infinity : 0, cost: j ? Infinity : 0, from: -1 }));
  for (let i = 0; i < r.n; i++) r.from(i, r.n, (j, p) => { const t = { fails: best[i]!.fails + p.fails, cost: best[i]!.cost + p.cost, from: i }; if (less(t, best[j]!)) best[j] = t; });
  const at: number[] = []; for (let j = best[r.n]!.from; j > 0; j = best[j]!.from) at.unshift(j * step);
  // Lots of one width where that is as good to within a hundredth: a street reads as regular, and a rounded stretch says nothing.
  const even = Array.from({ length: at.length }, (_, i) => ((i + 1) * r.n * step) / (at.length + 1)), e = costOfCut(depths, step, w, even), end = best[r.n]!;
  return at.length && e.fails <= end.fails && e.cost <= end.cost * 1.01 + 1 ? { at: even, ...e } : { at, fails: end.fails, cost: end.cost };
}
