// Uses fflate (MIT, Arjun Barrett). Credited in NOTICE.
/**
 * Esri Shapefile writer: .shp, .shx, .dbf, .prj, .cpg and a QGIS .qml sidecar
 * per layer, zipped with fflate (MIT). Polygon layers are written as Polygon
 * (type 5) with exterior rings clockwise and holes counter-clockwise, as the
 * format requires; line layers as PolyLine (type 3).
 *
 * Shapefile limits that shape the output: field names are at most 10 ASCII
 * characters (the layer builder keeps to that), text fields at most 254
 * bytes, and the format has no true boolean or date-time column here, so
 * booleans are written as logical (L) fields.
 */
import { zipSync } from 'fflate';
import type { GisLayer, GisLayerSet } from './gisLayers.ts';
import { styleToQml } from './qml.ts';
import type { GeoGeometry, Position } from './wkb.ts';

const enc = new TextEncoder();

function signedArea(r: Position[]): number {
  let a = 0;
  for (let i = 0; i + 1 < r.length; i++) a += r[i]![0] * r[i + 1]![1] - r[i + 1]![0] * r[i]![1];
  return a / 2;
}

interface Shape { parts: Position[][]; box: [number, number, number, number] }

function shapeOf(g: GeoGeometry, polygon: boolean): Shape {
  const parts: Position[][] = [];
  if (g.type === 'MultiPolygon' || g.type === 'Polygon') {
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const rings of polys) {
      rings.forEach((r, i) => {
        const area = signedArea(r);
        const wantClockwise = i === 0;
        parts.push((area < 0) === wantClockwise ? r : [...r].reverse());
      });
    }
  } else if (g.type === 'LineString') parts.push(g.coordinates);
  else if (g.type === 'MultiLineString') parts.push(...g.coordinates);
  else throw new Error(`Shapefile layers here hold ${polygon ? 'polygons' : 'lines'} only.`);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of parts) for (const [x, y] of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  return { parts, box: [minX, minY, maxX, maxY] };
}

function shpAndShx(layer: GisLayer): { shp: Uint8Array; shx: Uint8Array } {
  const isPoly = layer.geometryType === 'Polygon';
  const shapes = layer.features.map((f) => shapeOf(f.geometry, isPoly));
  const recLen = shapes.map((s) => 44 + 4 * s.parts.length + 16 * s.parts.reduce((n, p) => n + p.length, 0));
  const shpBytes = 100 + recLen.reduce((n, l) => n + 8 + l, 0);
  const shp = new DataView(new ArrayBuffer(shpBytes));
  const shx = new DataView(new ArrayBuffer(100 + 8 * shapes.length));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of shapes) { minX = Math.min(minX, s.box[0]); minY = Math.min(minY, s.box[1]); maxX = Math.max(maxX, s.box[2]); maxY = Math.max(maxY, s.box[3]); }
  if (!shapes.length) { minX = minY = maxX = maxY = 0; }
  const header = (v: DataView, bytes: number) => {
    v.setInt32(0, 9994, false); v.setInt32(24, bytes / 2, false); v.setInt32(28, 1000, true); v.setInt32(32, isPoly ? 5 : 3, true);
    v.setFloat64(36, minX, true); v.setFloat64(44, minY, true); v.setFloat64(52, maxX, true); v.setFloat64(60, maxY, true);
  };
  header(shp, shpBytes); header(shx, 100 + 8 * shapes.length);
  let o = 100;
  shapes.forEach((s, i) => {
    shx.setInt32(100 + 8 * i, o / 2, false); shx.setInt32(104 + 8 * i, recLen[i]! / 2, false);
    shp.setInt32(o, i + 1, false); shp.setInt32(o + 4, recLen[i]! / 2, false);
    let p = o + 8;
    shp.setInt32(p, isPoly ? 5 : 3, true);
    shp.setFloat64(p + 4, s.box[0], true); shp.setFloat64(p + 12, s.box[1], true); shp.setFloat64(p + 20, s.box[2], true); shp.setFloat64(p + 28, s.box[3], true);
    const total = s.parts.reduce((n, q) => n + q.length, 0);
    shp.setInt32(p + 36, s.parts.length, true); shp.setInt32(p + 40, total, true);
    p += 44;
    let idx = 0;
    for (const part of s.parts) { shp.setInt32(p, idx, true); p += 4; idx += part.length; }
    for (const part of s.parts) for (const [x, y] of part) { shp.setFloat64(p, x, true); shp.setFloat64(p + 8, y, true); p += 16; }
    o += 8 + recLen[i]!;
  });
  return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer) };
}

/** Cut a string to a byte budget without splitting a UTF-8 character. */
function fit(s: string, max: number): Uint8Array {
  let b = enc.encode(s);
  while (b.length > max) { s = s.slice(0, -1); b = enc.encode(s); }
  return b;
}

const REAL_LEN = 24, REAL_DEC = 8, INT_LEN = 11, TEXT_LEN = 80;

function dbf(layer: GisLayer, now: Date): Uint8Array {
  const fields = layer.fields.map((f) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,9}$/.test(f.name)) throw new Error(`Field name "${f.name}" does not fit the Shapefile format (10 letters, digits or underscores).`);
    switch (f.type) {
      case 'string': return { f, t: 'C', len: TEXT_LEN, dec: 0 };
      case 'integer': return { f, t: 'N', len: INT_LEN, dec: 0 };
      case 'real': return { f, t: 'N', len: REAL_LEN, dec: REAL_DEC };
      case 'boolean': return { f, t: 'L', len: 1, dec: 0 };
    }
  });
  // Widen text fields to the longest value, up to 254 bytes.
  for (const c of fields) {
    if (c.t !== 'C') continue;
    for (const ft of layer.features) c.len = Math.max(c.len, Math.min(254, enc.encode(String(ft.attrs[c.f.name] ?? '')).length));
  }
  const recSize = 1 + fields.reduce((n, c) => n + c.len, 0);
  const headLen = 33 + 32 * fields.length;
  const out = new Uint8Array(headLen + recSize * layer.features.length + 1);
  const v = new DataView(out.buffer);
  out[0] = 0x03; out[1] = now.getUTCFullYear() - 1900; out[2] = now.getUTCMonth() + 1; out[3] = now.getUTCDate();
  v.setUint32(4, layer.features.length, true); v.setUint16(8, headLen, true); v.setUint16(10, recSize, true);
  fields.forEach((c, i) => {
    const o = 32 + 32 * i;
    out.set(enc.encode(c.f.name), o);
    out[o + 11] = c.t.charCodeAt(0); out[o + 16] = c.len; out[o + 17] = c.dec;
  });
  out[32 + 32 * fields.length] = 0x0d;
  layer.features.forEach((ft, r) => {
    let o = headLen + r * recSize;
    out[o++] = 0x20;
    for (const c of fields) {
      const val = ft.attrs[c.f.name] ?? null;
      let bytes: Uint8Array;
      if (c.t === 'C') { bytes = fit(val === null ? '' : String(val), c.len); out.set(bytes, o); out.fill(0x20, o + bytes.length, o + c.len); }
      else if (c.t === 'L') out[o] = val === null ? 0x3f : val ? 0x54 : 0x46;
      else {
        const s = val === null || typeof val === 'boolean' ? '' : Number(val).toFixed(c.dec);
        bytes = enc.encode(s.length > c.len ? Number(val).toExponential(Math.max(0, c.len - 8)) : s.padStart(c.len, ' '));
        out.set(bytes.subarray(0, c.len), o);
      }
      o += c.len;
    }
  });
  out[out.length - 1] = 0x1a;
  return out;
}

/** The files of one layer, keyed by file name. */
export function shapefileFiles(layer: GisLayer, set: Pick<GisLayerSet, 'crsDef'>, opts: { now?: Date } = {}): Record<string, Uint8Array> {
  const { shp, shx } = shpAndShx(layer);
  const files: Record<string, Uint8Array> = {
    [`${layer.id}.shp`]: shp,
    [`${layer.id}.shx`]: shx,
    [`${layer.id}.dbf`]: dbf(layer, opts.now ?? new Date()),
    [`${layer.id}.cpg`]: enc.encode('UTF-8'),
    [`${layer.id}.qml`]: enc.encode(styleToQml(layer.styles[0]!, layer.geometryType)),
  };
  if (set.crsDef.wkt) files[`${layer.id}.prj`] = enc.encode(set.crsDef.wkt);
  return files;
}

/** One zip for one layer. */
export function writeShapefileZip(layer: GisLayer, set: Pick<GisLayerSet, 'crsDef'>, opts: { now?: Date } = {}): Uint8Array {
  return zipSync(shapefileFiles(layer, set, opts), { mtime: opts.now ?? new Date() });
}

/** Every non-empty layer, as separate zips named after the layer. */
export function writeShapefileZips(set: GisLayerSet, opts: { now?: Date } = {}): { name: string; bytes: Uint8Array }[] {
  return set.layers.filter((l) => l.features.length).map((l) => ({ name: `${l.id}.zip`, bytes: writeShapefileZip(l, set, opts) }));
}

/** All layers side by side in one zip (each layer's files share its name). */
export function writeShapefileBundle(set: GisLayerSet, opts: { now?: Date } = {}): Uint8Array {
  const all: Record<string, Uint8Array> = {};
  for (const l of set.layers) if (l.features.length) Object.assign(all, shapefileFiles(l, set, opts));
  return zipSync(all, { mtime: opts.now ?? new Date() });
}
