// Uses fflate (MIT, Arjun Barrett). Credited in NOTICE.
/**
 * Minimal Shapefile reader: a zip (or loose buffers) holding .shp, .dbf, and
 * optionally .prj and .cpg. Reads Point, MultiPoint, PolyLine and Polygon
 * (with Z and M variants, whose extra values are ignored). Multi-part
 * polygons are split into exterior rings and holes by orientation and
 * containment.
 */
import { unzipSync } from 'fflate';
import { crsFromWkt } from '../geo/crs.ts';
import type { RawLayer } from './rawLayers.ts';
import type { GeoGeometry, Position } from './wkb.ts';

export interface ShapefileParts { shp: Uint8Array; dbf?: Uint8Array; prj?: string; cpg?: string }

function ringArea(r: Position[]): number {
  let a = 0;
  for (let i = 0; i + 1 < r.length; i++) a += r[i]![0] * r[i + 1]![1] - r[i + 1]![0] * r[i]![1];
  return a / 2;
}

function inRing(p: Position, r: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function polygonsFromParts(parts: Position[][]): Position[][][] {
  const outers: Position[][][] = [];
  const holes: Position[][] = [];
  for (const r of parts) {
    if (r.length < 4) continue;
    // Shapefile: exterior rings clockwise (negative signed area in y-up), holes counter-clockwise.
    if (ringArea(r) <= 0) outers.push([r]); else holes.push(r);
  }
  for (const h of holes) {
    const host = outers.find((o) => inRing(h[0]!, o[0]!));
    if (host) host.push(h);
    else outers.push([[...h].reverse()]);
  }
  // Emit RFC 7946 orientation: exterior counter-clockwise, holes clockwise.
  return outers.map(([o, ...hs]) => [[...o!].reverse(), ...hs.map((h) => [...h].reverse())]);
}

export function readShp(shp: Uint8Array): (GeoGeometry | null)[] {
  const v = new DataView(shp.buffer, shp.byteOffset, shp.byteLength);
  if (shp.length < 100 || v.getInt32(0, false) !== 9994) throw new Error('This file is not a valid .shp.');
  const out: (GeoGeometry | null)[] = [];
  let o = 100;
  while (o + 8 <= shp.length) {
    const len = v.getInt32(o + 4, false) * 2;
    const p = o + 8;
    o = p + len;
    if (len < 4) continue;
    const type = v.getInt32(p, true);
    const base = type % 10;
    if (type === 0) { out.push(null); continue; }
    if (base === 1) {
      out.push({ type: 'Point', coordinates: [v.getFloat64(p + 4, true), v.getFloat64(p + 12, true)] });
    } else if (base === 8) {
      const n = v.getInt32(p + 36, true);
      out.push({ type: 'MultiPoint', coordinates: Array.from({ length: n }, (_, i) => [v.getFloat64(p + 40 + 16 * i, true), v.getFloat64(p + 48 + 16 * i, true)] as Position) });
    } else if (base === 3 || base === 5) {
      const np = v.getInt32(p + 36, true), n = v.getInt32(p + 40, true);
      const starts = Array.from({ length: np }, (_, i) => v.getInt32(p + 44 + 4 * i, true));
      const ptsAt = p + 44 + 4 * np;
      const pts: Position[] = Array.from({ length: n }, (_, i) => [v.getFloat64(ptsAt + 16 * i, true), v.getFloat64(ptsAt + 16 * i + 8, true)]);
      const parts = starts.map((s, i) => pts.slice(s, i + 1 < np ? starts[i + 1] : n));
      if (base === 3) out.push(parts.length === 1 ? { type: 'LineString', coordinates: parts[0]! } : { type: 'MultiLineString', coordinates: parts });
      else {
        const polys = polygonsFromParts(parts);
        out.push(polys.length === 1 ? { type: 'Polygon', coordinates: polys[0]! } : { type: 'MultiPolygon', coordinates: polys });
      }
    } else out.push(null);
  }
  return out;
}

export function readDbf(dbf: Uint8Array, encoding = 'utf-8'): Record<string, unknown>[] {
  const v = new DataView(dbf.buffer, dbf.byteOffset, dbf.byteLength);
  const n = v.getUint32(4, true), headLen = v.getUint16(8, true), recLen = v.getUint16(10, true);
  let dec: TextDecoder;
  try { dec = new TextDecoder(encoding); } catch { dec = new TextDecoder('utf-8'); }
  const fields: { name: string; t: string; len: number; off: number }[] = [];
  let off = 1;
  for (let o = 32; o < headLen - 1 && dbf[o] !== 0x0d; o += 32) {
    const name = new TextDecoder().decode(dbf.subarray(o, o + 11)).split('\0')[0]!;
    const len = dbf[o + 16]!;
    fields.push({ name, t: String.fromCharCode(dbf[o + 11]!), len, off });
    off += len;
  }
  const rows: Record<string, unknown>[] = [];
  for (let r = 0; r < n; r++) {
    const base = headLen + r * recLen;
    const deleted = dbf[base] === 0x2a;
    const row: Record<string, unknown> = {};
    for (const f of fields) {
      const s = dec.decode(dbf.subarray(base + f.off, base + f.off + f.len)).replace(/\0/g, '').trim();
      if (f.t === 'N' || f.t === 'F') row[f.name] = s === '' ? null : Number(s);
      else if (f.t === 'L') row[f.name] = /^[TtYy]$/.test(s) ? true : /^[FfNn]$/.test(s) ? false : null;
      else if (f.t === 'D') row[f.name] = s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s;
      else row[f.name] = s;
    }
    rows.push(deleted ? { ...row, __deleted: true } : row);
  }
  return rows.filter((r) => !r.__deleted);
}

function encodingFromCpg(cpg?: string): string {
  const c = (cpg ?? '').trim().toLowerCase();
  if (!c) return 'utf-8';
  if (/1252|latin|8859/.test(c)) return 'windows-1252';
  return 'utf-8';
}

export function readShapefileParts(name: string, p: ShapefileParts): RawLayer {
  const geoms = readShp(p.shp);
  const rows = p.dbf ? readDbf(p.dbf, encodingFromCpg(p.cpg)) : [];
  const features: RawLayer['features'] = [];
  const all = rows.length === geoms.length;
  geoms.forEach((g, i) => { if (g) features.push({ geometry: g, properties: all ? rows[i]! : {} }); });
  const m = p.prj ? crsFromWkt(p.prj) : null;
  return { name, features, crs: m ? { id: m.def.id, via: 'prj' } : null };
}

/** Read every shapefile in a zip. Layer names are the file names without extension. */
export function readShapefileZip(bytes: Uint8Array): RawLayer[] {
  const files = unzipSync(bytes);
  const byBase = new Map<string, Record<string, Uint8Array>>();
  for (const [path, data] of Object.entries(files)) {
    const m = /(?:^|\/)([^/]+)\.(shp|dbf|prj|cpg)$/i.exec(path);
    if (!m || path.includes('__MACOSX')) continue;
    const entry = byBase.get(m[1]!) ?? {};
    entry[m[2]!.toLowerCase()] = data;
    byBase.set(m[1]!, entry);
  }
  const dec = new TextDecoder();
  const layers: RawLayer[] = [];
  for (const [name, e] of byBase) {
    if (!e.shp) continue;
    layers.push(readShapefileParts(name, { shp: e.shp, dbf: e.dbf, prj: e.prj ? dec.decode(e.prj) : undefined, cpg: e.cpg ? dec.decode(e.cpg) : undefined }));
  }
  if (!layers.length) throw new Error('No .shp file found in this zip.');
  return layers;
}
