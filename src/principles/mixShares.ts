/**
 * Each block's share of the housing mix, decided before any lot is cut (SPEC Phase 14, trial). The cutter otherwise
 * balances the mix over the blocks in turn, so every block waits for the ones before it and an edit to one cuts all that
 * follow again. With shares given, a block reads nothing but itself.
 *
 * The site's frontage is shared out by kind in short runs. Each run goes to the block it suits best: rows of attached
 * houses where a side is long and straight enough for one, narrower lots toward the places people walk to and wider
 * ones beside existing houses. A block takes more than the site's share of one kind only for a reason of that sort.
 * Preferences only: the site's own shares are what the runs add up to.
 */
export interface MixKind { id: string; /** Of the homes, or of the frontage (0 to 1). */ share: number; /** Frontage of one home (m). */ front: number; /** Homes in the shortest row, for a kind built in rows. */ row?: number }
export interface MixBlock { id: string; /** Street frontage lots can use (m). */ front: number; /** Longest straight side on a street (m). */ straight: number; /** 0 beside existing houses or at the edge, 1 at the centre; left out where nothing says. */ centre?: number; /** Shares already decided for it, by frontage. */ given?: Record<string, number> }

/** Design choices, not standards. `run`: one stretch of frontage given out at a time (m). `variety`: how strongly a block keeps to the site's own shares. `step`: how strongly the place decides. `whole`: shares are given in steps of this. `rounds`: moves tried to bring the site to its mix, on quick cuts and on finished blocks, which take longer. */
export const MIX_SHARES = { run: 30, variety: 1, step: 0.6, whole: 0.05, rounds: 4, finishedRounds: 2 } as const;

/** Shares of the frontage by kind for each block, each adding up to 1. */
export function mixShares(blocks: readonly MixBlock[], kinds: readonly MixKind[], byFrontage: boolean): Map<string, Record<string, number>> {
  const types = kinds.filter((k) => k.share > 0 && k.front > 0), weight = types.map((k) => (byFrontage ? k.share : k.share * k.front)), all = weight.reduce((a, b) => a + b, 0) || 1;
  const goal = weight.map((w) => w / all), widths = types.map((k) => k.front), wide = Math.max(...widths), thin = Math.min(...widths);
  const out = new Map<string, Record<string, number>>(), open = blocks.filter((b) => !b.given), left = goal.map((g) => g * blocks.reduce((s, b) => s + b.front, 0));
  for (const b of blocks) if (b.given) { out.set(b.id, b.given); types.forEach((k, t) => { left[t]! -= (b.given![k.id] ?? 0) * b.front; }); }
  const got = open.map(() => types.map(() => 0)), room = open.map((b) => b.front);
  // The kinds hardest to place go first, so what is left for the others is land they can use.
  const order = types.map((_, t) => t).sort((a, b) => Number(!!types[b]!.row) - Number(!!types[a]!.row) || goal[a]! - goal[b]!);
  const suits = (b: MixBlock, t: number) => {
    const k = types[t]!;
    if (k.row && b.straight < k.row * k.front) return -Infinity;
    return b.centre === undefined || wide === thin ? 0 : -MIX_SHARES.step * Math.abs((wide - k.front) / (wide - thin) - b.centre);
  };
  order.forEach((t, n) => {
    const last = n === order.length - 1;
    for (let need = Math.max(0, left[t]!); need > 1e-6 || last;) {
      let best = -1, worth = -Infinity;
      open.forEach((b, i) => {
        if (room[i]! <= 1e-6) return;
        const v = (last ? 0 : suits(b, t)) - MIX_SHARES.variety * Math.max(0, (got[i]![t]! + MIX_SHARES.run / 2) / b.front - goal[t]!);
        if (v > worth + 1e-9) { worth = v; best = i; }
      });
      if (best < 0) break;
      const run = Math.min(room[best]!, last ? Infinity : Math.max(MIX_SHARES.run, types[t]!.row ? types[t]!.row! * types[t]!.front : 0), last ? Infinity : Math.max(need, MIX_SHARES.run / 2));
      got[best]![t]! += run; room[best]! -= run; need -= run;
    }
  });
  open.forEach((b, i) => {
    // Whole steps, so a street moved a little leaves the shares as they were.
    const v = got[i]!.map((x) => Math.round(x / (b.front || 1) / MIX_SHARES.whole)), main = v.indexOf(Math.max(...v));
    v[main]! += Math.round(1 / MIX_SHARES.whole) - v.reduce((a, x) => a + x, 0);
    out.set(b.id, Object.fromEntries(types.map((k, t) => [k.id, Math.round(v[t]! * MIX_SHARES.whole * 100) / 100])));
  });
  return out;
}
