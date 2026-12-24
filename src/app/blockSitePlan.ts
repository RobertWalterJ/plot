/**
 * The site plan of one block of a subdivision: its buildings, homes, front doors, lanes, visitor spaces, walkways and
 * greens, with the figures the layout was drawn to. The draft plan shows the same block as a number, a use and an area.
 */
import { plantParams } from '../principles/plantGroups.ts';
import { DEFAULTS } from './defaults.ts';
import { crossingBars } from '../principles/blockWalks.ts';
import { bounds, intersection, polygon, polygonArea, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { detectArcs } from '../drafting/curves.ts';
import type { SiteBuilding, SitePlanSheetInput, StatRow } from '../drafting/sitePlanSheet.ts';
import { placeholderStreetName } from '../drafting/subdivisionPlan.ts';
import { townhouseForm, townhouseParams, type TownhouseForm } from '../principles/townhouseBlock.ts';
import { shopsParams } from '../principles/shopsBlock.ts';
import type { FabricResult, PlacedBrief } from './subdivide.ts';

const PLANTS = plantParams();
const FORM_NAMES: Record<TownhouseForm, string> = { condoTownhouse: 'townhouse', stackedTownhouse: 'stacked', backToBackTownhouse: 'back-to-back' };

/** The blocks with a layout to draw a site plan of. */
export const siteBlocks = (fabric: Pick<FabricResult, 'placed'>): PlacedBrief[] => (fabric.placed ?? []).filter((b) => b.town || b.plan || b.shops || b.flats);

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
  const rowsOf: SiteBuilding[] = (b.town?.rows ?? []).map((r, i) => ({ id: `row${i + 1}`, footprint: r.polygon, units: r.units, doors: r.doors, label: [`BUILDING ${i + 1}`, `${r.homes} ${b.mix && r.backToBack ? 'BACK-TO-BACK ' : b.mix && r.form === 'stackedTownhouse' ? 'STACKED ' : ''}HOMES`] }));
  const blocksOf: SiteBuilding[] = b.town && !b.flats
    ? []
    : b.shops ? b.shops.buildings.map((x, i) => ({ id: `s${i + 1}`, footprint: x.polygon, units: x.units, use: 'Shops' }))
    : b.flats ? b.flats.buildings.map((x, i) => ({ id: `a${i + 1}`, footprint: x.polygon, use: x.front ? 'Homes with shops below' : 'Homes' }))
    : b.plan!.buildings.map((x, i) => ({ id: `b${i + 1}`, footprint: x.polygon, use: x.front ? 'Shops with homes above' : 'Homes' }));
  const doorsOn = (f: Polygon, ds: readonly { at: Pt; out: Pt }[]) => ds.filter((d) => intersection([polygon([{ x: d.at.x - 0.05, y: d.at.y - 0.05 }, { x: d.at.x + 0.05, y: d.at.y - 0.05 }, { x: d.at.x + 0.05, y: d.at.y + 0.05 }, { x: d.at.x - 0.05, y: d.at.y + 0.05 }])], [f]).length > 0);
  for (const x of blocksOf) x.doors = doorsOn(x.footprint, (b.shops ?? b.flats ?? b.plan!).doors);
  const buildings = [...rowsOf, ...blocksOf];
  const shops = b.shops, flats = b.flats, lot = shops ?? flats, land = b.land, whole = [b.town, lot, b.plan].filter((x) => !!x), inside = { parking: whole.flatMap((x) => x.parking), walkways: whole.flatMap((x) => x.walkways), crossings: whole.flatMap((x) => x.crossings) };
  const built = totalArea(buildings.map((x) => x.footprint)), paved = totalArea(inside.parking);
  const rows: StatRow[] = [
    ...(b.homes ? [{ item: 'Dwelling units', clause: 'derived', provided: String(b.homes), unit: 'units' }, { item: 'Net density', clause: 'derived', provided: f1(b.homes / (area / 10_000)), unit: 'units/ha' }] : []),
    { item: 'Building coverage', clause: 'derived', provided: f1((100 * built) / area), unit: '%' },
    { item: 'Driveways, lanes and parking', clause: 'derived', provided: f1((100 * paved) / area), unit: '%' },
    ...(b.floor ? [{ item: 'Shop floor area', clause: 'derived', provided: b.floor.toFixed(0), unit: 'm2' }] : []),
  ];
  const t = b.town, forms = !t ? [] : b.mix ? [...new Set(t.rows.map((r): TownhouseForm => (r.backToBack ? 'backToBackTownhouse' : r.form ?? 'condoTownhouse')))] : [townhouseForm(b.use)].filter((x) => !!x);
  if (t && forms.length) {
    const p = townhouseParams(), note = 'the zoning of the site governs';
    rows.push(
      { item: 'Visitor parking', clause, required: String(t.visitorsNeeded), provided: String(t.visitors), unit: 'spaces', note },
      ...(t.shared ? [{ item: t.shared.underground ? 'Shared parking, underground' : 'Shared parking', clause, required: String(t.shared.spaces), provided: String(t.shared.spaces), unit: 'spaces', note }] : []),
      { item: 'Shared green', clause, required: `MIN ${t.greenNeeded.toFixed(0)}`, provided: t.greenArea.toFixed(0), unit: 'm2', note },
      ...forms.map((form) => ({ item: forms.length > 1 ? `Width of a home, ${FORM_NAMES[form]}` : 'Width of a home', clause, provided: p[`width.${form}`].toFixed(2), unit: 'm' })),
    );
  }
  if (lot) {
    const need = flats ? flats.spacesNeeded : shops!.form === 'corner' ? undefined : Math.ceil(shops!.floor / shopsParams()['parking.floor'] - 1e-6);
    rows.push(...(flats ? [{ item: 'Storeys', clause, provided: String(flats.storeys), unit: '' }] : []), { item: 'Parking', clause, ...(need !== undefined ? { required: String(need) } : {}), provided: String(lot.stalls.length), unit: 'spaces', note: 'the zoning of the site governs' },
      { item: 'Accessible parking', clause, provided: String(lot.accessible.length), unit: 'spaces' }, { item: 'Loading', clause, provided: String((lot.loading ? 1 : 0) + (lot.moreLoading?.length ?? 0)), unit: 'spaces' });
  }
  if (b.plan?.stalls.length) rows.push({ item: 'Parking', clause, provided: String(b.plan.stalls.length), unit: 'spaces', note: 'the zoning of the site governs' });
  // A by-law or guideline where one was found; otherwise the figure drawn, with no requirement made up.
  if (land) rows.push({ item: 'Trees', clause: 'derived', provided: String(land.trees.length), unit: '' }, ...land.checks.filter((c) => c.item !== 'run' && !(t && c.item === 'amenity')).map((c): StatRow => {
    const show = (v: number) => (c.unit === 'm' ? v.toFixed(1) : v.toFixed(0));
    return { item: c.label, clause: c.basis === 'none' ? 'no rule found' : c.basis, ...(c.required === null ? {} : { required: `${c.sense === 'least' ? 'MIN' : 'MAX'} ${show(c.required)}` }), provided: show(c.provided), unit: c.unit === 'm\u00b2' ? 'm2' : c.unit, ...(c.basis === 'none' ? {} : { note: c.source }) };
  }));
  if (b.waste) rows.push(...b.waste.checks.filter((c) => c.status !== 'note' && c.item !== 'loading').map((c): StatRow => ({ item: c.label, clause: c.basis, provided: c.status === 'meets' ? 'MET' : 'NOT MET', unit: '', note: c.source })));
  if (b.services) rows.push(...b.services.checks.filter((c) => c.status !== 'note').map((c): StatRow => ({ item: c.label, clause: c.basis, provided: c.status === 'meets' ? 'MET' : 'NOT MET', unit: '', note: c.source })));
  return {
    curves: roads.flatMap((r) => detectArcs(r.centreline).map((c) => ({ centre: c.centre, radii: [c.radius - r.width / 2, c.radius + r.width / 2] }))),
    boundary: b.polygon, buildings, streets, extraRows: rows,
    sidewalks: inside.walkways,
    crossings: inside.crossings.flatMap(crossingBars),
    driveways: union(inside.parking),
    landscape: whole.flatMap((x) => [...('green' in x ? x.green : []), ...x.yard]),
    ...(land ? { planting: { trees: land.trees.map((t) => ({ at: { x: t.x, y: t.y }, radius: (PLANTS[`${t.kind}.width`] / 2) * DEFAULTS.crownShare, kind: t.kind === 'evergreen' || t.kind === 'small' ? t.kind : 'deciduous' as const })), beds: land.beds, shrubs: land.shrubs, contours: land.berms.flatMap((b) => b.contours), seats: land.seatWalls, planters: land.planters, hedges: land.hedges, snow: land.snow, racks: land.racks, ...(land.patio ? { patio: land.patio } : {}), ...((lot ?? b.plan)?.waste ? { waste: (lot ?? b.plan)!.waste! } : {}) } } : {}),
    ...(whole.some((x) => x.stalls.length) ? { spaces: { label: t && !lot ? (t.shared && !t.shared.underground ? 'Visitor or shared parking space' : 'Visitor parking space') : 'Parking space', stalls: whole.flatMap((x) => x.stalls) } } : {}),
    ...(t ? { widths: t.widths } : {}),
    ...(b.services && (b.services.fireRoute.length || b.services.transformer) ? { services: { fireRoute: b.services.fireRoute, ...(b.services.transformer ? { transformer: b.services.transformer } : {}) } } : {}),
    ...(b.waste ? { collection: { route: b.waste.route, enclosures: b.waste.room.enclosures.map((e) => ({ pad: e.pad, bins: e.bins })), setouts: b.waste.room.homes.flatMap((h) => (h.setout ? [h.setout] : [])), storage: b.waste.room.homes.flatMap((h) => (h.storage ? [h.storage] : [])), loading: whole.flatMap((x) => ('stalls' in x && 'loading' in x ? [...(x.loading ? [x.loading] : []), ...(x.moreLoading ?? [])] : [])) } } : {}),
  };
}
