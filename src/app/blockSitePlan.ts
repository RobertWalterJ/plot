/**
 * The site plan of one block of a subdivision: its buildings, homes, front doors, lanes, visitor spaces, walkways and
 * greens, with the figures the layout was drawn to. The draft plan shows the same block as a number, a use and an area.
 */
import { heightOf } from '../principles/apartmentForm.ts';
import { plantParams } from '../principles/plantGroups.ts';
import { DEFAULTS } from './defaults.ts';
import { crossingBars } from '../principles/blockWalks.ts';
import { bounds, intersection, polygon, polygonArea, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { Entrance } from '../drafting/entrances.ts';
import { detectArcs } from '../drafting/curves.ts';
import type { SiteBuilding, SitePlanSheetInput, StatRow } from '../drafting/sitePlanSheet.ts';
import { nameOnSheet } from '../drafting/subdivisionPlan.ts';
import { townhouseForm, townhouseParams, type TownhouseForm } from '../principles/townhouseBlock.ts';
import { shopsParams } from '../principles/shopsBlock.ts';
import { RAMP_NAMES, rampGrades, rampMarks, rampNotes } from '../principles/garageRamp.ts';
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

export function blockSitePlan(b: PlacedBrief, roads: readonly { id: string; centreline: readonly Pt[]; width: number }[], names?: ReadonlyMap<string, string>): SitePlanSheetInput {
  const area = polygonArea(b.polygon), clause = 'layout default', f1 = (v: number) => v.toFixed(1);
  const streets = roads.flatMap((r, i) => { const part = beside(r.centreline, b.polygon.outer); return part.length > 5 ? [{ name: nameOnSheet(names, roads)(i), centreline: part, width: r.width }] : []; });
  // Each building is labelled as on a site plan submission: what it is, its height, its units and its footprint.
  const letter = (i: number) => `BUILDING ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`, size = (f: Polygon) => `FOOTPRINT ${polygonArea(f).toFixed(0)} m\u00b2`;
  const TOWN: Record<string, string> = { condoTownhouse: 'TOWNHOUSES', stackedTownhouse: 'STACKED TOWNHOUSES' };
  const rowsOf: SiteBuilding[] = (b.town?.rows ?? []).map((r, i) => ({ id: `row${i + 1}`, footprint: r.polygon, units: r.units, doors: r.doors, label: [`BUILDING ${i + 1}`, `${r.homes} ${r.backToBack ? 'BACK-TO-BACK TOWNHOUSES' : r.form ? TOWN[r.form] ?? 'TOWNHOUSES' : 'TOWNHOUSES'}`] }));
  const flatLabels = () => {
    const x = b.flats!, floor = x.buildings.map((_, i) => x.tiers.filter((t) => t.building === i).reduce((s, t) => s + polygonArea(t.polygon) * (t.to - t.from + 1), 0) - polygonArea(x.buildings[i]!.front ?? { outer: [], holes: [] })), all = floor.reduce((s, v) => s + v, 0);
    // Units are shared out by floor area, and add up to the units of the block.
    let run = 0, given = 0;
    return x.buildings.map((q, i) => {
      run += floor[i]!;
      const units = Math.round((x.homes * run) / all) - given, storeys = Math.max(...x.tiers.filter((t) => t.building === i).map((t) => t.to));
      given += units;
      return [letter(i), `PROPOSED ${storeys}-STOREY ${q.front ? 'MIXED-USE' : 'APARTMENT'} BUILDING`, `${heightOf(storeys, x.shops > 0).toFixed(1)} m HIGH, ${units} UNITS`, size(q.polygon)];
    });
  };
  const labels = b.flats ? flatLabels() : [];
  const blocksOf: SiteBuilding[] = b.town && !b.flats
    ? []
    : b.shops ? b.shops.buildings.map((x, i) => ({ id: `s${i + 1}`, footprint: x.polygon, units: x.units, label: [letter(i), 'PROPOSED COMMERCIAL BUILDING', size(x.polygon)] }))
    : b.flats ? b.flats.buildings.map((x, i) => ({ id: `a${i + 1}`, footprint: x.polygon, label: labels[i]! }))
    : b.plan!.buildings.map((x, i) => ({ id: `b${i + 1}`, footprint: x.polygon, label: [letter(i), `PROPOSED ${x.storeys}-STOREY ${x.kind === 'live_work' ? 'LIVE-WORK' : x.front ? 'MIXED-USE' : 'APARTMENT'} BUILDING`, size(x.polygon)] }));
  const doorsOn = (f: Polygon, ds: readonly Entrance[]) => ds.filter((d) => intersection([polygon([{ x: d.at.x - 0.05, y: d.at.y - 0.05 }, { x: d.at.x + 0.05, y: d.at.y - 0.05 }, { x: d.at.x + 0.05, y: d.at.y + 0.05 }, { x: d.at.x - 0.05, y: d.at.y + 0.05 }])], [f]).length > 0);
  for (const x of blocksOf) x.doors = doorsOn(x.footprint, b.flats && !b.shops ? b.flats.entrances : (b.shops ?? b.plan!).doors);
  const halls = [b.flats?.amenity?.building, b.town?.hall].filter((h) => !!h).map((h, i): SiteBuilding => ({ id: `h${i + 1}`, footprint: h.polygon, doors: [{ ...h.door, kind: 'principal' }, { ...h.garden, kind: 'secondary' }], label: ['AMENITY BUILDING', size(h.polygon)] }));
  const buildings = [...rowsOf, ...blocksOf, ...halls];
  const shops = b.shops, flats = b.flats, lot = shops ?? flats, land = b.land, whole = [b.town, lot, b.plan].filter((x) => !!x), inside = { parking: whole.flatMap((x) => x.parking), walkways: whole.flatMap((x) => x.walkways), crossings: whole.flatMap((x) => x.crossings) };
  const homes = b.homes;
  const garages = [b.flats?.garage, b.town?.garage].filter((g) => !!g);
  const built = totalArea(buildings.map((x) => x.footprint)), paved = totalArea(inside.parking);
  const rows: StatRow[] = [
    ...(homes ? [{ item: 'Dwelling units', clause: 'derived', provided: String(homes), unit: 'units' }, { item: 'Net density', clause: 'derived', provided: f1(homes / (area / 10_000)), unit: 'units/ha' }] : []),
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
    const need = flats ? flats.surfaceNeeded : shops!.form === 'corner' ? undefined : Math.ceil(shops!.floor / shopsParams()['parking.floor'] - 1e-6);
    rows.push(...(flats ? [{ item: 'Storeys', clause, provided: String(flats.storeys), unit: '' }, ...(flats.zone ? [{ item: 'Apartment zone', clause: 'by-law', provided: flats.zone, unit: '' }] : []), { item: 'First zoning limit in force', clause: flats.zoning.stop?.figure.basis ?? 'derived', provided: flats.zoning.stop ? flats.zoning.stop.label : 'None found', unit: '', note: flats.zoning.stop?.figure.source ?? '' }, ...(flats.zoning.draft?.stop ? [{ item: 'First limit with rules not yet final', clause: flats.zoning.draft.stop.figure.basis, provided: flats.zoning.draft.stop.label, unit: '', note: flats.zoning.draft.stop.figure.source }] : []), ...flats.checks.map((c): StatRow => ({ item: c.label, clause: c.basis, provided: c.status === 'meets' ? 'MET' : c.status === 'ask' ? 'NOT TESTED' : 'NOT MET', unit: '', note: c.source })), { item: 'Zoning envelope used', clause: 'guide', provided: ((100 * flats.envelope.used) / flats.envelope.room).toFixed(0), unit: '%', note: 'about 70% is a guide, not a target' }, ...[...flats.floorChecks, ...flats.pickupChecks].filter((c) => c.level !== 'fine').map((c): StatRow => ({ item: c.label, clause: c.basis, provided: { stop: 'STOP', warn: 'WARNING', ask: 'NOT TESTED', fine: '' }[c.level], unit: '', note: c.source })), ...(flats.pickup ? [{ item: 'Pickup and drop-off', clause, required: String(flats.pickup.needed), provided: String(1 + flats.pickup.spaces.length), unit: 'spaces', note: 'one an accessible loading zone' }] : [])] : []), { item: flats?.garage ? 'Surface parking' : 'Parking', clause, ...(need !== undefined ? { required: String(need) } : {}), provided: String(lot.stalls.length), unit: 'spaces', note: 'the zoning of the site governs' },
      { item: 'Accessible parking', clause, provided: String(lot.accessible.length), unit: 'spaces' }, { item: 'Loading', clause, provided: String((lot.loading ? 1 : 0) + (lot.moreLoading?.length ?? 0)), unit: 'spaces' });
  }
  for (const [a, of] of [[b.flats?.amenity, b.town ? ', apartments' : ''], [b.town?.amenity, b.flats ? ', townhouses' : '']] as const) if (a?.made) {
    const m = a.made, n = a.need, line = (item: string, need: typeof n.total, set: number | null, have: number): StatRow => ({ item: `${item}${of}`, clause: set !== null ? 'entered rate' : need ? (need.law ? 'by-law' : 'guideline or by-law not in force') : n.total || n.state !== 'not-found' ? 'no minimum of its own' : 'not found', ...(set !== null || need ? { required: `MIN ${(set ?? need!.area).toFixed(0)}` } : {}), provided: have.toFixed(0), unit: 'm2', ...(need && set === null ? { note: need.row.source } : {}) });
    rows.push(...(n.total ? [line('Amenity space', n.total, null, m.terrace + m.ground + (n.indoorCounts ? m.indoor : 0))] : []), line('Indoor amenity space', n.indoor, n.set.indoor ? n.aim.indoor : null, m.indoor), line('Outdoor amenity space', n.outdoor, n.set.outdoor ? n.aim.outdoor : null, m.terrace + m.ground));
  }
  for (const g of garages) rows.push({ item: 'Underground parking', clause, required: String(g.spaces), provided: String(g.capacity), unit: 'spaces', note: 'by floor area; the layout of the garage is not drawn' }, { item: 'Garage levels', clause, provided: String(g.levels), unit: '' }, { item: 'Garage ramp', clause, provided: RAMP_NAMES[g.ramp.shape].toUpperCase(), unit: '' }, { item: 'Garage ramp slopes, from the top', clause, provided: rampGrades(g.ramp).replace(/%/g, ''), unit: '%', note: 'heated; two-way' },
    ...(g.ramp.curve ? [{ item: 'Garage ramp curve, centre line radius', clause, provided: g.ramp.curve.radius.toFixed(2), unit: 'm' }, { item: 'Garage ramp slope, inside lane of curve', clause, provided: g.ramp.curve.insideSlope.toFixed(1), unit: '%' }] : []),
    ...g.checks.filter((c) => c.level !== 'fine').map((c): StatRow => ({ item: `Garage ramp: ${c.label.toLowerCase()}`, clause: c.basis, provided: { stop: 'STOP', warn: 'WARNING', ask: 'NOT TESTED', fine: '' }[c.level], unit: '', note: c.source })));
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
    ...(garages.length ? { garage: { outline: garages.flatMap((g) => g.outline), ramps: garages.flatMap((g) => [g.ramp, ...(g.more ?? [])]).map((r) => ({ open: r.open, covered: r.covered, ...rampMarks(r), notes: rampNotes(r) })) } } : {}),
    ...(flats?.pickup ? { pickup: flats.pickup } : {}),
    ...(flats?.amenity ? { amenity: { terraces: flats.amenity.terraces.map((t) => ({ polygon: t.polygon, note: `AMENITY TERRACE, FLOOR ${t.level}` })), ground: land?.amenity ?? [] } } : {}),
    ...(flats && flats.tiers.some((x) => x.from > 1) ? { upperFloors: flats.tiers.filter((x) => x.from > 1).map((x) => x.polygon) } : {}),
    ...(b.services && (b.services.fireRoute.length || b.services.transformer) ? { services: { fireRoute: b.services.fireRoute, ...(b.services.transformer ? { transformer: b.services.transformer } : {}) } } : {}),
    ...(b.waste ? { collection: { route: b.waste.route, enclosures: b.waste.room.enclosures.map((e) => ({ pad: e.pad, bins: e.bins, stage: e.stage, ...(e.inside ? { inside: true as const } : {}) })), setouts: b.waste.room.homes.flatMap((h) => (h.setout ? [h.setout] : [])), storage: b.waste.room.homes.flatMap((h) => (h.storage ? [h.storage] : [])), loading: whole.flatMap((x) => ('stalls' in x && 'loading' in x ? [...(x.loading ? [x.loading] : []), ...(x.moreLoading ?? [])] : [])) } } : {}),
  };
}
