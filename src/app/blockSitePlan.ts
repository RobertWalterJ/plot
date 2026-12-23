/**
 * The site plan of one block of a subdivision: its buildings, homes, front doors, lanes, visitor spaces, walkways and
 * greens, with the figures the layout was drawn to. The draft plan shows the same block as a number, a use and an area.
 */
import { bounds, polygonArea, totalArea, union, type Pt } from '../geometry/index.ts';
import { detectArcs } from '../drafting/curves.ts';
import type { SiteBuilding, SitePlanSheetInput, StatRow } from '../drafting/sitePlanSheet.ts';
import { placeholderStreetName } from '../drafting/subdivisionPlan.ts';
import { townhouseForm, townhouseParams } from '../principles/townhouseBlock.ts';
import type { FabricResult, PlacedBrief } from './subdivide.ts';

/** The blocks with a layout to draw a site plan of. */
export const siteBlocks = (fabric: Pick<FabricResult, 'placed'>): PlacedBrief[] => (fabric.placed ?? []).filter((b) => b.town || b.plan);

/** The part of a street beside a block, so a long street does not run across the sheet. Drawing only. */
const BESIDE = 15, STEP = 2;
function beside(points: readonly Pt[], ring: readonly Pt[]): Pt[] {
  const b = bounds([...ring]), dense = points.flatMap((p, i) => { const q = points[i + 1]; if (!q) return [p]; const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / STEP)); return Array.from({ length: n }, (_, k) => ({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n })); });
  let best: Pt[] = [], run: Pt[] = [];
  for (const p of dense) {
    if (p.x > b.minX - BESIDE && p.x < b.maxX + BESIDE && p.y > b.minY - BESIDE && p.y < b.maxY + BESIDE) { run.push(p); if (run.length > best.length) best = run; } else run = [];
  }
  return best;
}

export function blockSitePlan(b: PlacedBrief, roads: readonly { centreline: readonly Pt[]; width: number }[]): SitePlanSheetInput {
  const area = polygonArea(b.polygon), clause = 'layout default', f1 = (v: number) => v.toFixed(1);
  const streets = roads.flatMap((r, i) => { const part = beside(r.centreline, b.polygon.outer); return part.length > 5 ? [{ name: placeholderStreetName(i), centreline: part, width: r.width }] : []; });
  const buildings: SiteBuilding[] = b.town
    ? b.town.rows.map((r, i) => ({ id: `row${i + 1}`, footprint: r.polygon, units: r.units, doors: r.doors, label: [`BUILDING ${i + 1}`, `${r.homes} HOMES`] }))
    : b.plan!.buildings.map((x, i) => ({ id: `b${i + 1}`, footprint: x.polygon, use: x.front ? 'Shops with homes above' : 'Homes' }));
  const built = totalArea(buildings.map((x) => x.footprint)), paved = totalArea(b.town ? b.town.parking : b.plan!.parking);
  const rows: StatRow[] = [
    ...(b.homes ? [{ item: 'Dwelling units', clause: 'derived', provided: String(b.homes), unit: 'units' }, { item: 'Net density', clause: 'derived', provided: f1(b.homes / (area / 10_000)), unit: 'units/ha' }] : []),
    { item: 'Building coverage', clause: 'derived', provided: f1((100 * built) / area), unit: '%' },
    { item: 'Driveways, lanes and parking', clause: 'derived', provided: f1((100 * paved) / area), unit: '%' },
    ...(b.floor ? [{ item: 'Shop floor area', clause: 'derived', provided: b.floor.toFixed(0), unit: 'm2' }] : []),
  ];
  const t = b.town, form = townhouseForm(b.use);
  if (t && form) {
    const p = townhouseParams(), note = 'the zoning of the site governs';
    rows.push(
      { item: 'Visitor parking', clause, required: String(t.visitorsNeeded), provided: String(t.visitors), unit: 'spaces', note },
      { item: 'Shared green', clause, required: `MIN ${t.greenNeeded.toFixed(0)}`, provided: t.greenArea.toFixed(0), unit: 'm2', note },
      { item: 'Width of a home', clause, provided: p[`width.${form}`].toFixed(2), unit: 'm' },
    );
  }
  return {
    curves: roads.flatMap((r) => detectArcs(r.centreline).map((c) => ({ centre: c.centre, radii: [c.radius - r.width / 2, c.radius + r.width / 2] }))),
    boundary: b.polygon, buildings, streets, extraRows: rows,
    sidewalks: t ? t.walkways : b.plan!.walkways,
    driveways: union(t ? t.parking : b.plan!.parking),
    landscape: t ? [...t.green, ...t.yard] : b.plan!.yard,
    ...(t ? { spaces: { label: 'Visitor parking space', stalls: t.stalls }, widths: t.widths } : {}),
  };
}
