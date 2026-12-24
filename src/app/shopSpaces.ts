/** The stretches of shop floor on the plan that one shop could take whole (m2). Pure: no browser APIs. */
import { polygonArea, type Polygon } from '../geometry/index.ts';
import type { PlacedBrief } from './subdivide.ts';

/** Each building's shop floor is one stretch: units open into each other, and a building ends one. */
export function shopSpaces(blocks: readonly PlacedBrief[]): number[] {
  return blocks.flatMap((b) => {
    if (!(b.floor > 0)) return [];
    if (b.plan) return b.plan.buildings.filter((x) => x.shops > 0).map((x) => x.shops);
    const parts: Polygon[] = (b.shops?.buildings ?? []).map((x) => x.front ?? x.polygon).concat((b.flats?.buildings ?? []).flatMap((x) => (x.front ? [x.front] : [])));
    const all = parts.reduce((s, p) => s + polygonArea(p), 0);
    return parts.map((p) => (b.floor * polygonArea(p)) / all);
  });
}
