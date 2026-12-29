/** GIS exports of the current result: GeoPackage, Shapefiles in one zip, and GeoJSON in longitude and latitude. */
import { planTypes } from './docmodel.ts';
import { polygon } from '../geometry/index.ts';
import { isGeoreferenced } from '../geo/crs.ts';
import { exportGeoPackage } from '../io/gpkgWrite.ts';
import { layerSetToGeoJson } from '../io/geojsonLayers.ts';
import { buildGisLayers, type GisLayerSet } from '../io/gisLayers.ts';
import { writeShapefileBundle } from '../io/shpWrite.ts';
import { housesOf } from '../principles/houses.ts';
import type { Doc } from './docmodel.ts';
import { useStore } from './store.ts';
import { blockUnitsOf, type ExportFile, type ExportSource } from './exportPlan.ts';

export type GisKind = 'gpkg' | 'shp' | 'geojson-lonlat';
export const GIS_KINDS: GisKind[] = ['gpkg', 'shp', 'geojson-lonlat'];

/** The layers of the current result, in the project's coordinate system. */
export function gisLayerSet(doc: Doc, src: ExportSource): GisLayerSet {
  const typologyOrder = planTypes(doc).map((t) => t.id);
  if (src.mode === 'parking') {
    return buildGisLayers({ georef: doc.georef, site: polygon(doc.boundary), parking: src.layout });
  }
  const f = src.fabric;
  // Contours and swales ride along when the project has ground (and, for swales, a grading run). Cheap: already computed for the screen.
  const st = useStore.getState();
  const terrain = doc.ground ? {
    contours: st.terrain.result?.contours.map((c) => ({ elevation: c.elevation, points: c.points, major: c.major })),
    swales: st.grade.run?.result?.swales,
  } : undefined;
  return buildGisLayers({
    terrain,
    georef: doc.georef,
    site: src.site,
    roads: src.roads,
    lots: { lots: f.lots, remnants: f.remnants },
    houses: housesOf(f.lots).houses.filter((h) => f.lots.find((l) => l.id === h.lot)?.status !== 'action'),
    walkways: f.walkways,
    lanes: f.lanes,
    streetNames: src.streetNames, blockUnits: blockUnitsOf(f),
    openSpace: f.openSpace,
    massings: f.massings, others: src.others,
    typologyLabels: src.typologyLabels,
    typologyOrder,
  });
}

/** Longitude and latitude need a coordinate system; a local sketch has none. */
export const lonLatAvailable = (doc: Pick<Doc, 'georef'>) => isGeoreferenced(doc.georef);

export async function gisFile(kind: GisKind, doc: Doc, src: ExportSource): Promise<ExportFile> {
  const set = gisLayerSet(doc, src);
  if (kind === 'gpkg') return { name: 'plot-gis.gpkg', mime: 'application/geopackage+sqlite3', data: await exportGeoPackage(set) };
  if (kind === 'shp') return { name: 'plot-gis-shapefiles.zip', mime: 'application/zip', data: writeShapefileBundle(set) };
  if (!lonLatAvailable(doc)) throw new Error('This project has no coordinate system, so it has no longitude and latitude. Choose one under Site, More.');
  const layers = layerSetToGeoJson(set, 'lonlat');
  const features = Object.entries(layers).flatMap(([id, fc]) => fc.features.map((f) => ({ ...f, properties: { layer: id, ...f.properties } })));
  return { name: 'plot-gis-lonlat.geojson', mime: 'application/geo+json', data: JSON.stringify({ type: 'FeatureCollection', features }) };
}
