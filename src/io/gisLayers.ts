/**
 * Neutral GIS layer set. One function turns the generator results (roads,
 * lots, parking, walkways, open space, massing) into named layers with
 * typed attributes, GeoJSON-style geometry in the project CRS, and style
 * specifications. Every GIS exporter (GeoPackage, Shapefile, GeoJSON) reads
 * this and nothing else, so the UI makes one call.
 *
 * Geometry is real-world: when the project has a placement transform
 * (a local sketch placed on a map) it is applied here, so exported
 * coordinates are in the project CRS. Attribute values (areas, lengths)
 * stay in project metres. Field names are at most 10 ASCII characters so
 * they survive the Shapefile format unchanged.
 */
import { planBlocks, type PlanBlock } from '../principles/planNames.ts';
import type { Polygon, Pt } from '../geometry/index.ts';
import { polygonArea, lineLength } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { House } from '../principles/houses.ts';
import type { Lot, LotResult } from '../generators/lots/index.ts';
import type { MassingResult } from '../generators/massing/index.ts';
import type { OtherBlock } from '../principles/landHoldings.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { MidblockResult } from '../principles/midblock.ts';
import { getCrs, localToCrs, type CrsDef, type ProjectGeoref } from '../geo/crs.ts';
import { layerStyles, type GisLayerId, type StyleSpec } from '../geo/symbology.ts';
import type { GeoGeometry, Position } from './wkb.ts';

export type FieldType = 'string' | 'integer' | 'real' | 'boolean';
export interface GisField { name: string; type: FieldType; description?: string }
export type AttrValue = string | number | boolean | null;
export interface GisFeature { geometry: GeoGeometry; attrs: Record<string, AttrValue> }

export interface GisLayer {
  id: GisLayerId;
  title: string;
  geometryType: 'Polygon' | 'LineString';
  fields: GisField[];
  features: GisFeature[];
  /** Default style first. */
  styles: StyleSpec[];
}

export interface GisLayerSet {
  /** Project CRS id, e.g. "EPSG:26917", or "LOCAL". */
  crs: string;
  crsDef: CrsDef;
  layers: GisLayer[];
}

export interface GisSource {
  georef: ProjectGeoref;
  site?: Polygon;
  roads?: Pick<RoadResult, 'roads' | 'row' | 'blocks' | 'remnants'> & Partial<Pick<RoadResult, 'excluded'>>;
  /** The project's blocks with no lots cut from them. */
  others?: readonly OtherBlock[];
  lots?: Pick<LotResult, 'lots' | 'remnants'>;
  /** The house on each lot that takes one. */
  houses?: readonly House[];
  walkways?: MidblockResult['walkways'];
  /** Rear lanes, public right-of-way. */
  lanes?: readonly { id: string; centreline: readonly Pt[]; polygon: readonly Polygon[]; width: number }[];
  openSpace?: readonly Polygon[];
  massings?: readonly (MassingResult & { block?: number })[];
  parking?: ParkingLayout;
  /** Existing-ground contours and designed swales (preliminary grading), in project metres. */
  terrain?: {
    contours?: readonly { elevation: number; points: readonly Pt[]; major: boolean }[];
    swales?: readonly { id: string; kind: string; length: number; invert: readonly { x: number; y: number; z: number }[] }[];
  };
  /** What each street is called, by its id, and the homes in each planned block (null where not known). */
  streetNames?: ReadonlyMap<string, string>;
  blockUnits?: Readonly<Record<string, number | null>>;
  /** Display names for typology ids. */
  typologyLabels?: Record<string, string>;
  /** Typology ids in the app's palette order, so QGIS colours match the plan. Default: order of appearance. */
  typologyOrder?: readonly string[];
}

const F = (name: string, type: FieldType, description?: string): GisField => ({ name, type, description });

function ringCoords(r: readonly Pt[], map: (p: Pt) => Position): Position[] {
  const c = r.map(map);
  const a = c[0]!;
  return [...c, [a[0], a[1]]];
}

/** Polygons to one MultiPolygon: exterior counter-clockwise, holes clockwise (RFC 7946); closed rings. */
export function multiPolygon(polys: readonly Polygon[], map: (p: Pt) => Position): GeoGeometry {
  return { type: 'MultiPolygon', coordinates: polys.map((p) => [ringCoords(p.outer, map), ...p.holes.map((h) => ringCoords(h, map))]) };
}

const sumArea = (ps: readonly Polygon[]) => ps.reduce((s, p) => s + polygonArea(p), 0);

export function buildGisLayers(src: GisSource): GisLayerSet {
  const g = src.georef;
  const crsDef = getCrs(g.crs);
  const map = (p: Pt): Position => { const q = localToCrs(g, p); return [q.x, q.y]; };
  const lineGeom = (pts: readonly Pt[]): GeoGeometry => ({ type: 'LineString', coordinates: pts.map(map) });
  const layers: GisLayer[] = [];
  const numbers = src.lots ? planBlocks({ lots: src.lots.lots, remnants: src.lots.remnants, openSpace: src.openSpace, walkways: src.walkways }, src.roads?.remnants) : [];
  const numberOf = (of: PlanBlock['of'], at: number): number | null => numbers.find((b) => b.of === of && b.at === at)?.number ?? null;

  const add = (layer: Omit<GisLayer, 'styles'> & { styles?: StyleSpec[] }, ctx?: Parameters<typeof layerStyles>[1]) => {
    if (layer.features.length === 0) return;
    layers.push({ ...layer, styles: layer.styles ?? layerStyles(layer.id, ctx) });
  };
  const polyLayer = (id: GisLayerId, title: string, fields: GisField[], features: GisFeature[]) =>
    ({ id, title, geometryType: 'Polygon' as const, fields, features });

  if (src.site) {
    add(polyLayer('site_boundary', 'Site boundary', [F('name', 'string'), F('area', 'real', 'm2')], [
      { geometry: multiPolygon([src.site], map), attrs: { name: 'Site', area: polygonArea(src.site) } },
    ]));
  }

  if (src.roads) {
    const r = src.roads;
    add(polyLayer('rights_of_way', 'Rights-of-way', [F('id', 'string'), F('area', 'real', 'm2')],
      r.row.map((p, i) => ({ geometry: multiPolygon([p], map), attrs: { id: `ROW ${i + 1}`, area: polygonArea(p) } }))));
    add({
      id: 'centrelines', title: 'Street centrelines', geometryType: 'LineString',
      fields: [F('id', 'string'), F('name', 'string'), F('road_class', 'string'), F('width', 'real', 'right-of-way width, m'), F('length', 'real', 'm')],
      features: r.roads.map((s) => ({ geometry: lineGeom(s.centreline), attrs: { id: s.id, name: src.streetNames?.get(s.id) ?? '', road_class: s.roadClass, width: s.width, length: s.length } })),
    });
    add(polyLayer('street_blocks', 'Street blocks (land between streets)', [F('st_block', 'integer'), F('area', 'real', 'm2')],
      r.blocks.map((p, i) => ({ geometry: multiPolygon([p], map), attrs: { st_block: i + 1, area: polygonArea(p) } }))));
  }

  if (src.lots) {
    const lots: readonly Lot[] = src.lots.lots;
    const label = (t: string) => src.typologyLabels?.[t] ?? t;
    const order = src.typologyOrder ?? [];
    const seen = [...order.map(label)];
    for (const l of lots) if (!seen.includes(label(l.typology))) seen.push(label(l.typology));
    add(polyLayer('lots', 'Lots', [
      F('id', 'string'), F('number', 'integer', 'lot number'), F('st_block', 'integer', 'street block it is in'), F('typology', 'string'), F('kind', 'string'), F('zone', 'string'),
      F('frontage', 'real', 'm'), F('depth', 'real', 'm'), F('area', 'real', 'm2'), F('corner', 'boolean'), F('units', 'integer'),
      F('merged', 'boolean'), F('status', 'string', 'pass or relief'), F('violations', 'integer', 'count of by-law violations'),
    ], lots.map((l) => ({
      geometry: multiPolygon([l.polygon], map),
      attrs: {
        id: l.id, number: l.number, st_block: l.block, typology: label(l.typology), kind: l.kind, zone: l.zone, frontage: l.frontage, depth: l.depth,
        area: l.area, corner: l.corner, units: l.units, merged: l.merged, status: l.status, violations: l.violations.length,
      },
    }))), { typologies: seen });
    add(polyLayer('lot_envelopes', 'Building envelopes', [F('lot', 'integer', 'lot number'), F('area', 'real', 'm2')],
      lots.filter((l) => l.envelope).map((l) => ({ geometry: multiPolygon([l.envelope!], map), attrs: { lot: l.number, area: polygonArea(l.envelope!) } }))));
    if (src.houses?.length) {
      const no = new Map(lots.map((l) => [l.id, l.number])), homes = src.houses.filter((h) => no.has(h.lot));
      add(polyLayer('houses', 'Houses (concept)', [
        F('lot', 'integer', 'lot number'), F('model', 'string', 'house plan'), F('front', 'string', 'front of the house: A, B or C'), F('garage', 'string', 'side seen from the street'), F('cars', 'integer'),
        F('entrance', 'string', 'front or side'), F('storeys', 'integer'), F('width', 'real', 'm'), F('depth', 'real', 'm, porch left out'), F('floor_area', 'real', 'm2, an estimate'),
      ], homes.map((h) => ({
        geometry: multiPolygon([h.footprint], map),
        attrs: { lot: no.get(h.lot)!, model: h.model, front: h.elevation, garage: h.garageSide, cars: h.cars, entrance: h.entrance, storeys: h.storeys, width: h.width, depth: h.depth, floor_area: h.floorArea },
      }))));
      add(polyLayer('driveways', 'Driveways (concept)', [F('lot', 'integer', 'lot number'), F('area', 'real', 'm2')],
        homes.flatMap((h) => (h.driveway ? [{ geometry: multiPolygon([h.driveway], map), attrs: { lot: no.get(h.lot)!, area: polygonArea(h.driveway) } }] : []))));
    }
    const rem = [...src.lots.remnants.map((x, i) => ({ p: x.polygon, why: x.reason, use: x.use ?? '', no: numberOf('remnant', i), homes: x.planned ? src.blockUnits?.[x.planned] ?? null : null })), ...(src.roads?.remnants ?? []).map((p, i) => ({ p, why: 'Block remnant', use: '', no: numberOf('bit', i), homes: null })),
      ...(src.others ?? []).filter((b) => b.program !== 'lot_fabric').map((b) => ({ p: b.polygon, why: b.name, use: b.program ?? '', no: null, homes: null })), ...(src.roads?.excluded ?? []).map((p) => ({ p, why: 'Land left out by the survey', use: '', no: null, homes: null }))];
    add(polyLayer('remnants', 'Blocks and undecided land', [F('block_no', 'integer', 'none where too small to number'), F('homes', 'integer', 'blank where not known or none'), F('reason', 'string'), F('use', 'string'), F('area', 'real', 'm2')],
      rem.map((x) => ({ geometry: multiPolygon([x.p], map), attrs: { block_no: x.no, homes: x.homes, reason: x.why, use: x.use, area: polygonArea(x.p) } }))));
  }

  if (src.lanes?.length) {
    add(polyLayer('lanes', 'Rear lanes', [F('id', 'string'), F('width', 'real', 'm'), F('length', 'real', 'm'), F('area', 'real', 'm2')],
      src.lanes.map((l) => ({ geometry: multiPolygon([...l.polygon], map), attrs: { id: l.id, width: l.width, length: lineLength(l.centreline), area: sumArea(l.polygon) } }))));
  }
  if (src.walkways?.length) {
    add(polyLayer('walkways', 'Walkways', [F('id', 'string'), F('block_no', 'integer'), F('area', 'real', 'm2'), F('length', 'real', 'm')],
      src.walkways.map((w, i) => ({ geometry: multiPolygon(w.polygon, map), attrs: { id: w.id, block_no: numberOf('walkway', i), area: sumArea(w.polygon), length: lineLength(w.centreline) } }))));
  }
  if (src.openSpace?.length) {
    add(polyLayer('open_space', 'Open space', [F('id', 'string'), F('block_no', 'integer'), F('area', 'real', 'm2')],
      src.openSpace.map((p, i) => ({ geometry: multiPolygon([p], map), attrs: { id: `OS ${i + 1}`, block_no: numberOf('open', i), area: polygonArea(p) } }))));
  }

  if (src.massings?.length) {
    const tiers: GisFeature[] = [];
    let maxTier = 1;
    for (const m of src.massings) {
      m.tiers.forEach((t, k) => {
        maxTier = Math.max(maxTier, k + 1);
        tiers.push({
          geometry: multiPolygon(t.footprint, map),
          attrs: { id: m.id, block: m.block ?? null, tier: k + 1, st_from: t.fromStorey, st_to: t.toStorey, bottom: t.bottom, top: t.top, height: t.top - t.bottom, area: sumArea(t.footprint), storeys: m.storeys, units: m.units },
        });
      });
    }
    add(polyLayer('massing_tiers', 'Apartment tiers', [
      F('id', 'string'), F('block', 'integer'), F('tier', 'integer'), F('st_from', 'integer', 'first storey'), F('st_to', 'integer', 'last storey'),
      F('bottom', 'real', 'm above grade'), F('top', 'real', 'm above grade'), F('height', 'real', 'm'), F('area', 'real', 'm2'),
      F('storeys', 'integer', 'building total'), F('units', 'integer', 'building total'),
    ], tiers), { tiers: maxTier });
  }

  if (src.parking) {
    const p = src.parking;
    add(polyLayer('parking_stalls', 'Parking stalls', [F('id', 'string'), F('kind', 'string', 'standard, accessible-a or accessible-b'), F('angle', 'real', 'degrees'), F('area', 'real', 'm2')],
      p.stalls.map((s) => ({ geometry: multiPolygon([{ outer: s.ring, holes: [] }], map), attrs: { id: s.id, kind: s.kind, angle: s.angle, area: polygonArea({ outer: s.ring, holes: [] }) } }))));
    add(polyLayer('parking_aisles', 'Parking aisles', [F('kind', 'string', 'drive or access'), F('area', 'real', 'm2')], [
      ...p.aisles.map((a) => ({ geometry: multiPolygon([a], map), attrs: { kind: 'drive', area: polygonArea(a) } })),
      ...p.accessAisles.map((a) => ({ geometry: multiPolygon([a], map), attrs: { kind: 'access', area: polygonArea(a) } })),
    ]));
    add(polyLayer('parking_islands', 'Parking islands', [F('area', 'real', 'm2')], p.islands.map((a) => ({ geometry: multiPolygon([a], map), attrs: { area: polygonArea(a) } }))));
    add(polyLayer('parking_landscape', 'Parking landscape', [F('area', 'real', 'm2')], p.landscape.map((a) => ({ geometry: multiPolygon([a], map), attrs: { area: polygonArea(a) } }))));
  }

  const t = src.terrain;
  if (t?.contours?.length) {
    add({
      id: 'contours', title: 'Existing ground contours', geometryType: 'LineString',
      fields: [F('elevation', 'real', 'm, in the datum of the survey'), F('major', 'boolean')],
      features: t.contours.map((c) => ({ geometry: lineGeom(c.points), attrs: { elevation: c.elevation, major: c.major } })),
    });
  }
  if (t?.swales?.length) {
    add({
      id: 'swales', title: 'Swales (preliminary grading)', geometryType: 'LineString',
      fields: [F('id', 'string'), F('kind', 'string', 'side or rear'), F('length', 'real', 'm'), F('inv_start', 'real', 'invert at the first point, m'), F('inv_end', 'real', 'invert at the last point, m')],
      features: t.swales.map((s) => ({ geometry: lineGeom(s.invert), attrs: { id: s.id, kind: s.kind, length: s.length, inv_start: s.invert[0]?.z ?? null, inv_end: s.invert[s.invert.length - 1]?.z ?? null } })),
    });
  }
  return { crs: crsDef.id, crsDef, layers };
}

/** Map every coordinate of a layer set, e.g. to reproject. Returns a new set. */
export function mapLayerSet(set: GisLayerSet, f: (p: Position) => Position): GisLayerSet {
  const walk = (c: unknown): unknown => (typeof (c as number[])[0] === 'number' ? f(c as Position) : (c as unknown[]).map(walk));
  return {
    ...set,
    layers: set.layers.map((l) => ({ ...l, features: l.features.map((ft) => ({ ...ft, geometry: { ...ft.geometry, coordinates: walk(ft.geometry.coordinates) } as GeoGeometry })) })),
  };
}
