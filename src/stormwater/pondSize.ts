/**
 * The land a wet stormwater pond takes, estimated from the land draining to it (SPEC Phase 17). Storage comes from the
 * Ontario manual's Table 3.2, and depths, side slopes and buffers from its Table 4.6 (rulesets/ontario-swm-manual).
 * For planning the land only: the pond itself is sized by an engineer.
 */
import manual from '../../rulesets/ontario-swm-manual/wet-pond.json' with { type: 'json' };
import design from '../../rulesets/plot-design-defaults/pond.json' with { type: 'json' };
import { loadRuleset, resolve } from '../rules/index.ts';

const MANUAL = loadRuleset(manual), DESIGN = loadRuleset(design);
const m = (id: string) => resolve(MANUAL, `swm.wetPond.${id}`).value;
/** The impervious levels Table 3.2 gives storage for (percent). */
const LEVELS = [35, 55, 70, 85] as const;

export const PONDS = {
  hardSurface: resolve(DESIGN, 'design.pond.hardSurface').value,
  leastDrainage: m('drainageArea.min'),
} as const;

/** Water quality storage for a wet pond (m3/ha) at an impervious level (percent), between the levels of the table and past them as the manual says. */
export function pondStorageRate(impervious: number): number {
  const v = LEVELS.map((l) => m(`storage.at${l}`));
  let i = LEVELS.findIndex((l, k) => k > 0 && impervious <= l);
  if (i < 0) i = LEVELS.length - 1;
  const a = LEVELS[i - 1]!, b = LEVELS[i]!;
  return Math.max(m('activeStorage'), v[i - 1]! + ((v[i]! - v[i - 1]!) * (impervious - a)) / (b - a));
}

export interface PondEstimate {
  /** Land draining to the pond (ha), and the share of it that sheds water (percent). */
  drainage: number;
  impervious: number;
  rate: number;
  /** Storage (m3): the pool that stays, water held a day after rain, and flood storage above that. */
  pool: number;
  active: number;
  flood: number;
  /** Water surface with the pool at rest (m2), the depth of water above it when full (m), and the land for all of it with banks and buffer (m2). */
  surface: number;
  rise: number;
  area: number;
  /** Sides of that land (m). */
  sides: { width: number; length: number };
  /** Too little land drains to it to keep a permanent pool. */
  small: boolean;
}

/** @param flood flood storage (m3) on top of water quality, where the person or a grading run gives it */
export function estimatePond(drainage: number, impervious: number = PONDS.hardSurface, flood = 0): PondEstimate {
  // No land drains to it, so no pond is needed.
  if (!(drainage > 0)) return { drainage, impervious, rate: pondStorageRate(impervious), pool: 0, active: 0, flood: 0, surface: 0, rise: 0, area: 0, sides: { width: 0, length: 0 }, small: true };
  const rate = pondStorageRate(impervious), active = m('activeStorage') * drainage, pool = rate * drainage - active;
  const shelf = m('shelf.width'), gentle = m('shelf.slope'), bank = m('bank.slope'), ratio = m('lengthToWidth.min');
  /** How far the water's edge moves out when it rises by h. */
  const out = (h: number) => { const flat = shelf / gentle; return h <= flat ? h * gentle : shelf + (h - flat) * bank; };
  /** Water held between the pool and a level h above it, for a pool of width w. */
  const held = (w: number, h: number) => { const n = 40, a = (x: number) => (w + 2 * out(x)) * (ratio * w + 2 * out(x)); let v = 0; for (let i = 0; i < n; i++) v += (a((h * i) / n) + a((h * (i + 1)) / n)) / 2; return (v * h) / n; };
  /** How far the water rises to hold a volume, looked for up to twice the depth allowed. */
  const riseFor = (w: number, v: number) => { let lo = 0, hi = 2 * m('activeDepth.total.max'); for (let i = 0; i < 40; i++) { const h = (lo + hi) / 2; if (held(w, h) < v) lo = h; else hi = h; } return hi; };
  // The pool as deep as the design default allows, then larger until the water above it stays within the depths.
  const fits = (w: number) => riseFor(w, active) <= m('activeDepth.quality.max') && riseFor(w, active + flood) <= m('activeDepth.total.max');
  let w = Math.sqrt(pool / resolve(DESIGN, 'design.pond.poolDepth').value / ratio);
  if (!fits(w)) { let lo = w, hi = w; while (!fits(hi)) hi *= 2; for (let i = 0; i < 40; i++) { const x = (lo + hi) / 2; if (fits(x)) hi = x; else lo = x; } w = hi; }
  const quality = riseFor(w, active), full = flood > 0 ? riseFor(w, active + flood) : quality;
  const edge = Math.max(out(quality) + m('buffer.quality'), flood > 0 ? out(full) + m('buffer.quantity') : 0);
  return { drainage, impervious, rate, pool, active, flood, surface: ratio * w * w, rise: full, area: (w + 2 * edge) * (ratio * w + 2 * edge), sides: { width: w + 2 * edge, length: ratio * w + 2 * edge }, small: drainage < m('drainageArea.min') };
}
