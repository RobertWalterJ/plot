/** LID places on a project's own layout: the pieces `lidPlaces` reads, from the lots, lanes, parks and ground. Pure. */
import { closestOnSegment, intersection, pointInPolygon, polygon, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { lidPlaces, lidRing, type LidItem, type LidPlace } from '../stormwater/lid.ts';
import { sampleGrid, type Grid } from '../terrain/index.ts';
import { rowWidth } from './streetWidths.ts';
import type { FabricResult } from './subdivide.ts';

/** A place already taken by a feature is not offered again (m). A display setting. */
const TAKEN = 10;
/** Share of a street's width taken as boulevard on each side, only to place a mark, where the road standard gives no pavement width. Not a standard. */
const BOULEVARD_SHARE = 0.25;
/** Overlap with a lot too small to mention (m2). */
const TOUCHING = 1;

/** Whether a feature drawn to size reaches onto a lot: it may then need an easement, or a smaller size. */
export function lidOnLots(f: LidItem, lots: readonly { polygon: Polygon }[]): boolean {
  const ring = lidRing(f);
  return !!ring && totalArea(intersection([polygon(ring)], lots.map((l) => l.polygon))) > TOUCHING;
}

export function lidPlacesFor(fabric: Pick<FabricResult, 'lots' | 'lanes' | 'openSpace'>, streets: readonly { centreline: readonly Pt[]; roadClass: string; width?: number }[], rules: LoadedRuleset, grid: Grid | null, have: readonly LidItem[]): LidPlace[] {
  const flanks = fabric.lots.flatMap((l) => l.lines.filter((x) => x.role === 'exteriorSide' && !x.lane).flatMap((x) => {
    const mid = pt((x.a.x + x.b.x) / 2, (x.a.y + x.b.y) / 2), len = Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) || 1, n = pt(-(x.b.y - x.a.y) / len, (x.b.x - x.a.x) / len);
    const outward = pointInPolygon(pt(mid.x + n.x * 0.1, mid.y + n.y * 0.1), l.polygon) ? pt(-n.x, -n.y) : n;
    let best = Infinity, cls = '', own: number | undefined;
    for (const s of streets) for (let i = 1; i < s.centreline.length; i++) { const d = closestOnSegment(mid, s.centreline[i - 1]!, s.centreline[i]!).dist; if (d < best) { best = d; cls = s.roadClass; own = s.width; } }
    const row = own ?? rowWidth(rules, cls), pave = rules.rules.has('road.pavement.width') ? resolveIfApplicable(rules, 'road.pavement.width', { roadClass: cls })?.value : undefined;
    // Beside a park or a walkway there is no boulevard.
    if (!row || best > 0.75 * row) return [];
    return [{ a: x.a, b: x.b, outward, boulevard: pave ? Math.max(0, (row - pave) / 2) : row * BOULEVARD_SHARE }];
  }));
  const places = lidPlaces({ open: fabric.openSpace, lanes: fabric.lanes, flanks, ...(grid ? { level: (p: Pt) => sampleGrid(grid, p.x, p.y) } : {}) }, pointInPolygon);
  return places.filter((p) => !have.some((f) => f.at && Math.hypot(f.at.x - p.at.x, f.at.y - p.at.y) < TAKEN));
}
