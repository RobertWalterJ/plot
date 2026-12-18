/** Pure maths for the stacked mix bar: dragging the handle between two segments moves share from one to the other. */

/** Shares as whole-number percentages that sum to 100 (largest remainder), or all zeros if there is nothing. */
export function percentages(shares: readonly number[]): number[] {
  const total = shares.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return shares.map(() => 0);
  const raw = shares.map((v) => (Math.max(0, v) / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f);
  for (const { i } of order) { if (left <= 0) break; out[i]!++; left--; }
  return out;
}

/**
 * Move the boundary between segment i and i + 1 to `boundary` (measured from
 * the start of the bar, in the same units as the shares). Only those two
 * segments change, and the total stays the same.
 */
export function dragBoundary(shares: readonly number[], i: number, boundary: number): number[] {
  if (i < 0 || i + 1 >= shares.length) return [...shares];
  const before = shares.slice(0, i).reduce((s, v) => s + v, 0);
  const pair = shares[i]! + shares[i + 1]!;
  const a = Math.min(pair, Math.max(0, boundary - before));
  const out = [...shares];
  out[i] = a;
  out[i + 1] = pair - a;
  return out;
}

/** Move `delta` of the total from segment i + 1 to segment i (negative moves it back). */
export function nudge(shares: readonly number[], i: number, delta: number): number[] {
  const before = shares.slice(0, i + 1).reduce((s, v) => s + v, 0);
  return dragBoundary(shares, i, before + delta);
}
