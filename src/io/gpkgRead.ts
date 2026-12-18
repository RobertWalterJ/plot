/**
 * GeoPackage reader (sql.js): feature tables listed in gpkg_contents and
 * gpkg_geometry_columns, standard GeoPackage geometry blobs, attributes from
 * every other column. The CRS comes from gpkg_spatial_ref_sys.
 */
import type { SqlJsStatic } from 'sql.js';
import { crsFromWkt, findCrs } from '../geo/crs.ts';
import { loadSql } from './sqlite.ts';
import { decodeGpkgGeometry } from './wkb.ts';
import type { RawLayer } from './rawLayers.ts';

const qid = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function readGeoPackage(SQL: SqlJsStatic, bytes: Uint8Array): RawLayer[] {
  const head = new TextDecoder().decode(bytes.subarray(0, 15));
  if (!head.startsWith('SQLite format 3')) throw new Error('This file is not a GeoPackage (SQLite) database.');
  const db = new SQL.Database(bytes);
  try {
    let cols: { table: string; col: string; srs: number }[];
    try {
      const r = db.exec(`SELECT c.table_name, g.column_name, g.srs_id FROM gpkg_geometry_columns g JOIN gpkg_contents c ON c.table_name = g.table_name WHERE c.data_type = 'features'`);
      cols = (r[0]?.values ?? []).map((v) => ({ table: String(v[0]), col: String(v[1]), srs: Number(v[2]) }));
    } catch {
      throw new Error('This SQLite file is not a GeoPackage: it has no gpkg_geometry_columns table.');
    }
    const out: RawLayer[] = [];
    for (const { table, col, srs } of cols) {
      const res = db.exec(`SELECT * FROM ${qid(table)}`)[0];
      const features: RawLayer['features'] = [];
      if (res) {
        const gi = res.columns.indexOf(col);
        for (const row of res.values) {
          const blob = row[gi];
          if (!(blob instanceof Uint8Array)) continue;
          const g = decodeGpkgGeometry(blob).geometry;
          if (!g) continue;
          const properties: Record<string, unknown> = {};
          res.columns.forEach((c, i) => { if (i !== gi) properties[c] = row[i]; });
          features.push({ geometry: g, properties });
        }
      }
      out.push({ name: table, features, crs: gpkgCrs(db, srs) });
    }
    return out;
  } finally {
    db.close();
  }
}

function gpkgCrs(db: import('sql.js').Database, srsId: number): RawLayer['crs'] {
  if (srsId === 4326) return { id: 'EPSG:4326', via: 'gpkg' };
  if (srsId <= 0) return null;
  const r = db.exec(`SELECT organization, organization_coordsys_id, definition FROM gpkg_spatial_ref_sys WHERE srs_id = ${Math.trunc(srsId)}`)[0]?.values[0];
  if (!r) return null;
  const [org, code, def] = [String(r[0]), Number(r[1]), String(r[2])];
  if (/^epsg$/i.test(org)) {
    const d = findCrs(`EPSG:${code}`);
    if (d) return { id: d.id, via: 'gpkg' };
  }
  if (def && def !== 'undefined') {
    const m = crsFromWkt(def);
    if (m) return { id: m.def.id, via: 'gpkg' };
  }
  return null;
}

export async function readGeoPackageLazy(bytes: Uint8Array): Promise<RawLayer[]> {
  return readGeoPackage(await loadSql(), bytes);
}
