/**
 * Main street rows (SPEC Phase 17): narrow homes in rows along a main street, each on its own lot, with their garages on
 * a public rear lane. They take the main street half of a block a lane runs through (SPEC 7.5), so homes always back
 * onto the other side of the lane. They are homes. The person may make some of them live-work
 * units, with a work space at the front of the ground floor; that is a small office, studio or salon and not a shop.
 *
 * Dimensions are design defaults (rulesets/plot-design-defaults/main-rows.json), each with its source. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/main-rows.json' with { type: 'json' };
import type { Typology } from '../generators/lots/index.ts';
import { intersection, polygon, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import type { House } from './houses.ts';
import { nearest } from './mainStreet.ts';

export const MAIN_ROW_DEFAULTS: LoadedRuleset = loadRuleset(data);
export const mainRow = (id: 'width' | 'depth' | 'homes.min' | 'homes.max' | 'work.depth'): number => resolve(MAIN_ROW_DEFAULTS, `design.mainRow.${id}`).value;

export const MAIN_ROW_ID = 'main-row';
/** The home type of the rows. It takes the zone and map values of the mix's townhouse. */
export function mainRowType(mix: readonly Typology[]): Typology {
  const town = mix.find((t) => t.kind === 'townhouse');
  return {
    zone: 'RT', ...town, id: MAIN_ROW_ID, kind: 'townhouse', label: 'Main street row', share: 100, targetFrontage: mainRow('width'), targetDepth: mainRow('depth'),
    unitsPerRow: { min: mainRow('homes.min'), max: mainRow('homes.max') }, individualDriveway: false,
  };
}

/** How far an edge may stand off the street line and still be on it (m), and how nearly it must run with the street (cosine). Search settings. */
const ON_LINE = 0.6, ALONG = 0.9;

/** Length of a block's edge on the main streets (m). */
export function mainFront(block: Polygon, streets: readonly { points: readonly Pt[]; width: number }[]): number {
  const o = block.outer;
  let sum = 0;
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-6) return;
    const on = streets.some((s) => [a, pt((a.x + b.x) / 2, (a.y + b.y) / 2), b].every((q) => nearest(q, s.points) <= s.width / 2 + ON_LINE)
      && s.points.some((p, k) => { const q = s.points[k + 1]; if (!q) return false; const m = Math.hypot(q.x - p.x, q.y - p.y); return m > 0 && Math.abs((q.x - p.x) * (b.x - a.x) + (q.y - p.y) * (b.y - a.y)) / (m * l) >= ALONG; }));
    if (on) sum += l;
  });
  return sum;
}

/** Whether a piece of block beside a lane has room on the main streets for a row. */
export const takesRows = (block: Polygon, streets: readonly { points: readonly Pt[]; width: number }[]): boolean => mainFront(block, streets) >= mainRow('homes.min') * mainRow('width');

/** The part of a row home's ground floor a live-work unit works from: its front, to the work space depth. */
export function workSpace(h: Pick<House, 'footprint' | 'door' | 'facing' | 'depth'>): Polygon | null {
  const f = h.facing, u = pt(-f.y, f.x), o = h.footprint.outer;
  const front = Math.max(...o.map((p) => p.x * f.x + p.y * f.y)), deep = Math.min(mainRow('work.depth'), h.depth);
  const xs = o.map((p) => p.x * u.x + p.y * u.y), a = Math.min(...xs) - 1, b = Math.max(...xs) + 1;
  const at = (x: number, y: number) => pt(u.x * x + f.x * y, u.y * x + f.y * y);
  const band = polygon([at(a, front - deep), at(b, front - deep), at(b, front + 1), at(a, front + 1)]);
  return intersection([h.footprint], [band]).sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? null;
}
