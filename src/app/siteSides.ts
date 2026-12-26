/**
 * Sides of the site with existing houses beside them, as the person marks them. A mark is a point: it belongs to the side
 * of the site nearest it, so it stays with that side as nodes are moved or added. Pure functions.
 */
import type { Pt } from '../geometry/index.ts';
import { snapToBoundary } from './access.ts';
import type { Doc } from './docmodel.ts';

type SidesDoc = Pick<Doc, 'boundary'> & Partial<Pick<Doc, 'besideHouses'>>;

/** The sides with houses beside them, by number (side i runs from node i to the next). */
export const housesSides = (doc: SidesDoc): number[] => (doc.boundary.length < 3 ? [] : [...new Set((doc.besideHouses ?? []).map((p) => snapToBoundary(p, doc.boundary).edge))].sort((a, b) => a - b));

/** Those sides as lines. */
export const housesLines = (doc: SidesDoc): [Pt, Pt][] => housesSides(doc).map((i) => [doc.boundary[i]!, doc.boundary[(i + 1) % doc.boundary.length]!]);

/** The marks after a side is marked or cleared. */
export function markSide(doc: SidesDoc, side: number, on: boolean): Pt[] {
  const a = doc.boundary[side]!, b = doc.boundary[(side + 1) % doc.boundary.length]!, rest = (doc.besideHouses ?? []).filter((p) => snapToBoundary(p, doc.boundary).edge !== side);
  return on ? [...rest, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }] : rest;
}
