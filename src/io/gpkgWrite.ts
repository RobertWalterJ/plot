/**
 * OGC GeoPackage 1.3 writer (sql.js). One feature table per layer with
 * little-endian WKB geometry and envelope headers, the mandatory metadata
 * tables, and QGIS `layer_styles` rows so the layers open styled.
 *
 * No GeoPackage extensions are used (no R-tree, no gpkg_extensions table);
 * `layer_styles` is the table QGIS itself creates and is not part of the
 * standard. Empty layers are left out.
 */
import type { Database, SqlJsStatic } from 'sql.js';
import type { AttrValue, FieldType, GisLayer, GisLayerSet } from './gisLayers.ts';
import { styleToQml } from './qml.ts';
import { encodeGpkgGeometry, geometryEnvelope } from './wkb.ts';
import { loadSql } from './sqlite.ts';

/** 'GPKG' as a big-endian integer. */
export const GPKG_APPLICATION_ID = 0x47504b47;
/** 1.3.0 */
export const GPKG_USER_VERSION = 10300;

const WKT_4326 = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]]';

const SQL_TYPE: Record<FieldType, string> = { string: 'TEXT', integer: 'INTEGER', real: 'REAL', boolean: 'BOOLEAN' };

const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** The srs_id features carry: the EPSG code, a number for a custom system, or -1 (undefined Cartesian) for a local sketch. */
export function srsIdFor(set: GisLayerSet): number {
  const d = set.crsDef;
  if (d.kind === 'local') return -1;
  if (d.epsg) return d.epsg;
  let h = 0;
  for (const ch of d.id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return 100000 + (h % 800000);
}

function createSchema(db: Database, set: GisLayerSet, srsId: number): void {
  db.run(`PRAGMA application_id = ${GPKG_APPLICATION_ID}`);
  db.run(`PRAGMA user_version = ${GPKG_USER_VERSION}`);
  db.run(`CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT)`);
  db.run(`CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '', last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER, CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id))`);
  db.run(`CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name), CONSTRAINT uk_gc_table_name UNIQUE (table_name), CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name), CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys (srs_id))`);
  db.run(`CREATE TABLE layer_styles (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, f_table_catalog TEXT(256), f_table_schema TEXT(256), f_table_name TEXT(256), f_geometry_column TEXT(256), styleName TEXT(30), styleQML TEXT, styleSLD TEXT, useAsDefault BOOLEAN, description TEXT, owner TEXT(30), ui TEXT(30), update_time DATETIME DEFAULT CURRENT_TIMESTAMP)`);

  const ins = db.prepare('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)');
  ins.run(['Undefined Cartesian SRS', -1, 'NONE', -1, 'undefined', 'undefined Cartesian coordinate reference system']);
  ins.run(['Undefined geographic SRS', 0, 'NONE', 0, 'undefined', 'undefined geographic coordinate reference system']);
  ins.run(['WGS 84 geodetic', 4326, 'EPSG', 4326, WKT_4326, 'longitude/latitude coordinates in decimal degrees on the WGS 84 spheroid']);
  const d = set.crsDef;
  if (d.wkt && srsId !== 4326) {
    ins.run([d.name, srsId, d.epsg ? 'EPSG' : 'NONE', d.epsg ?? srsId, d.wkt, d.epsg ? null : 'custom coordinate system read from an imported file']);
  }
  ins.free();
}

function addLayer(db: Database, layer: GisLayer, srsId: number, now: string): void {
  const t = layer.id;
  const cols = layer.fields.map((f) => `${qid(f.name)} ${SQL_TYPE[f.type]}`);
  db.run(`CREATE TABLE ${qid(t)} (fid INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, geom ${layer.geometryType === 'Polygon' ? 'MULTIPOLYGON' : 'LINESTRING'}${cols.length ? ', ' + cols.join(', ') : ''})`);
  const stmt = db.prepare(`INSERT INTO ${qid(t)} (geom${layer.fields.map((f) => ', ' + qid(f.name)).join('')}) VALUES (?${layer.fields.map(() => ',?').join('')})`);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const f of layer.features) {
    const env = geometryEnvelope(f.geometry);
    if (env) { minX = Math.min(minX, env[0]); maxX = Math.max(maxX, env[1]); minY = Math.min(minY, env[2]); maxY = Math.max(maxY, env[3]); }
    const vals = layer.fields.map((fd): AttrValue | number => {
      const v = f.attrs[fd.name] ?? null;
      return fd.type === 'boolean' && typeof v === 'boolean' ? (v ? 1 : 0) : v;
    });
    stmt.run([encodeGpkgGeometry(f.geometry, srsId) as unknown as string, ...(vals as (string | number | null)[])]);
  }
  stmt.free();
  db.run(`INSERT INTO gpkg_contents (table_name, data_type, identifier, description, last_change, min_x, min_y, max_x, max_y, srs_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [t, 'features', layer.title, layer.title, now, minX, minY, maxX, maxY, srsId]);
  db.run(`INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,?,?)`, [t, 'geom', layer.geometryType === 'Polygon' ? 'MULTIPOLYGON' : 'LINESTRING', srsId, 0, 0]);
  layer.styles.forEach((s, i) => {
    db.run(`INSERT INTO layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, styleName, styleQML, styleSLD, useAsDefault, description, owner, ui, update_time) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ['', '', t, 'geom', s.name.slice(0, 30), styleToQml(s, layer.geometryType), '', i === 0 ? 1 : 0, s.description, '', '', now]);
  });
}

/** Write a GeoPackage with an already loaded sql.js. Deterministic given `now`. */
export function writeGeoPackage(SQL: SqlJsStatic, set: GisLayerSet, opts: { now?: Date } = {}): Uint8Array {
  const db = new SQL.Database();
  try {
    const srsId = srsIdFor(set);
    const now = (opts.now ?? new Date()).toISOString();
    createSchema(db, set, srsId);
    for (const layer of set.layers) if (layer.features.length) addLayer(db, layer, srsId, now);
    return db.export();
  } finally {
    db.close();
  }
}

/** Loads sql.js on first use (lazy chunk plus wasm), then writes. */
export async function exportGeoPackage(set: GisLayerSet, opts: { now?: Date } = {}): Promise<Uint8Array> {
  return writeGeoPackage(await loadSql(), set, opts);
}
