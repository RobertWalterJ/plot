/**
 * Leftover pieces too small to be blocks (SPEC 24.7). Two outlines that nearly meet, such as a fixed block drawn along the
 * edge of land to keep clear, leave a line of thin pieces between them. They are real land and stay in every total and
 * every drawing, but nobody would register them, so they are counted in one line and take no block number.
 */
import { polygonArea, type Polygon } from '../geometry/index.ts';

/** Undecided land under this area takes no block number (m2). A drawing convention, not a planning standard. */
export const SLIVER = 20;
export const isSliver = (r: { polygon: Polygon; use?: string | undefined; planned?: unknown }): boolean => !r.use && !r.planned && polygonArea(r.polygon) < SLIVER;

