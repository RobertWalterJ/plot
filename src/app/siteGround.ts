/**
 * The ground as the layout reads it (SPEC Phase 16): the site read shown on the Site step, and what the street and block
 * proposals are given. Pure apart from a one-entry cache. Plot's own 5% is used to compare layouts only where the
 * standards loaded have no road grade.
 */
import { polygon, type Ring } from '../geometry/index.ts';
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { streetGrade, type StreetGround } from '../principles/streetGrade.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { Street } from './docmodel.ts';
import { SLOPE_BREAKS, readSite, terrainDefault, type Grid, type SiteRead } from '../terrain/index.ts';
import { DEFAULTS } from './defaults.ts';
import type { TerrainResult } from './gradeRun.ts';

const MAX = 'road.grade.max';

/** The steepest grade wanted for a road class (rise over run), and whether a loaded standard sets it. */
export function gradeLimit(rules: LoadedRuleset | null, roadClass: string): { value: number; standard: boolean } {
  const r = rules?.rules.has(MAX) ? resolveIfApplicable(rules, MAX, { roadClass }) : undefined;
  return r ? { value: r.value / 100, standard: true } : { value: terrainDefault('streetGrade') / 100, standard: false };
}

let last: { grid: Grid; boundary: Ring; max: number; read: SiteRead | null } | null = null;

/** The site read for a surface, or null without ground under the site. */
export function siteRead(t: Pick<TerrainResult, 'grid'> | null | undefined, boundary: Ring, maxGrade = terrainDefault('streetGrade') / 100): SiteRead | null {
  if (!t || boundary.length < 3) return null;
  if (last && last.grid === t.grid && last.boundary === boundary && last.max === maxGrade) return last.read;
  const read = readSite(t.grid, polygon([...boundary]), { breaks: SLOPE_BREAKS, minSteepArea: terrainDefault('steepArea.min'), evenOver: 2 * DEFAULTS.lotDepth, maxGrade });
  last = { grid: t.grid, boundary, max: maxGrade, read };
  return read;
}

/** Two low places closer than this are one (m). A search setting. */
const LOW_APART = 60;

/** What the street and block proposals read of the ground. Undefined without ground under the site. */
export function streetGround(t: Pick<TerrainResult, 'grid'> | null | undefined, boundary: Ring, rules: LoadedRuleset | null, classes: readonly string[]): StreetGround | undefined {
  const read = siteRead(t, boundary);
  if (!t || !read) return undefined;
  const low = [read.low.at];
  for (const o of read.outlets) if (low.every((q) => Math.hypot(q.x - o.at.x, q.y - o.at.y) > LOW_APART)) low.push(o.at);
  return { grid: t.grid, maxGrade: Object.fromEntries(classes.map((c) => [c, gradeLimit(rules, c).value])), low };
}

/** The grades of a project's streets on the ground as it is, all together. */
export function streetsOnGround(t: Pick<TerrainResult, 'grid'>, streets: readonly Pick<Street, 'points' | 'corner' | 'roadClass'>[], rules: LoadedRuleset | null): { length: number; steep: number; max: number } {
  const maxGrade = Object.fromEntries([...new Set(streets.map((s) => s.roadClass))].map((c) => [c, gradeLimit(rules, c).value]));
  const all = streets.map((s) => streetGrade(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), s.roadClass, { grid: t.grid, maxGrade }));
  return { length: all.reduce((x, g) => x + g.length, 0), steep: all.reduce((x, g) => x + g.steep, 0), max: Math.max(0, ...all.map((g) => g.max)) };
}
