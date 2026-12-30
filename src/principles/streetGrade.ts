/** How steep streets would be on the ground as it is, before any grading (SPEC Phase 16). Pure. */
import { lineLength, type Pt } from '../geometry/index.ts';
import { sampleGrid, type Grid } from '../terrain/grid.ts';
import { alongLine } from './curvilinear.ts';

/** The ground a street layout is judged on: levels, and the steepest grade wanted for each road class (rise over run). */
export interface StreetGround { grid: Grid; /** Where a place here is on the grid, when the streets are worked out in a frame of their own (SPEC 26.15). */ ground?: (p: Pt) => Pt; maxGrade: Readonly<Record<string, number>>; /** Where water leaves the site, the best place for a pond first. */ low?: readonly Pt[] }

/** A grade is read over this length of street (m), so a bump or a ditch that grading takes out does not count, at this spacing. Search settings. */
const READ_OVER = 30, STEP = 10;

export interface StreetGrade {
  /** Length of street with ground under it (m), and the length of it steeper than its limit. */
  length: number;
  steep: number;
  /** Steepest grade (rise over run), and where. */
  max: number;
  at: Pt | null;
  /** Sum of length times grade over limit (m), all of it, and the part past the limit. */
  climb: number;
  over: number;
}

const height = (grid: Grid, p: Pt) => sampleGrid(grid, p.x, p.y);

/** The grades along one street. */
export function streetGrade(points: readonly Pt[], roadClass: string, g: StreetGround): StreetGrade {
  const total = lineLength(points), out: StreetGrade = { length: 0, steep: 0, max: 0, at: null, climb: 0, over: 0 }, limit = g.maxGrade[roadClass];
  if (total < 1e-6) return out;
  const n = Math.max(1, Math.round(total / STEP)), step = total / n, half = Math.min(READ_OVER, total) / 2;
  for (let k = 0; k < n; k++) {
    const m = Math.min(Math.max((k + 0.5) * step, half), total - half);
    const a = alongLine(points, m - half).at, b = alongLine(points, m + half).at, on = g.ground ?? ((p: Pt) => p), za = height(g.grid, on(a)), zb = height(g.grid, on(b));
    if (Number.isNaN(za) || Number.isNaN(zb)) continue;
    const s = Math.abs(zb - za) / (2 * half);
    out.length += step;
    if (s > out.max) { out.max = s; out.at = alongLine(points, m).at; }
    if (limit === undefined) continue;
    out.climb += (step * s) / limit;
    if (s > limit) { out.steep += step; out.over += step * (s / limit - 1); }
  }
  return out;
}

/** Metres of frontage a metre of street costs at its class's steepest grade, and again for each time over it: streets lean along the contours, and past the limit they lose out. Search settings. */
const CLIMB_COST = 0.05, STEEP_COST = 4;

/** What the slope of the existing ground costs a set of streets, in metres of frontage. Nothing without ground levels. */
export const slopeCost = (streets: readonly { shape: readonly Pt[]; line: { roadClass: string } }[], g: StreetGround | undefined): number =>
  (g ? streets.reduce((s, p) => { const r = streetGrade(p.shape, p.line.roadClass, g); return s + CLIMB_COST * r.climb + STEEP_COST * r.over; }, 0) : 0);

/** How far a set of streets runs past the grade limits of their classes, in metres times the share over. Nothing without ground levels. */
export const overGrade = (streets: readonly { shape: readonly Pt[]; line: { roadClass: string } }[], g: StreetGround | undefined): number =>
  (g ? streets.reduce((s, p) => s + streetGrade(p.shape, p.line.roadClass, g).over, 0) : 0);
