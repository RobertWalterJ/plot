/**
 * Well-known binary (OGC 06-103r4) and GeoPackage geometry blobs
 * (OGC 12-128r19 section 2.1.3). Two-dimensional geometries only: Z and M
 * values are dropped on read. Pure, no dependencies.
 */

export type Position = [number, number];
export type GeoGeometry =
  | { type: 'Point'; coordinates: Position }
  | { type: 'LineString'; coordinates: Position[] }
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPoint'; coordinates: Position[] }
  | { type: 'MultiLineString'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

const WKB_TYPE: Record<GeoGeometry['type'], number> = { Point: 1, LineString: 2, Polygon: 3, MultiPoint: 4, MultiLineString: 5, MultiPolygon: 6 };

class Writer {
  private parts: DataView[] = [];
  private len = 0;
  private chunk(n: number): DataView { const v = new DataView(new ArrayBuffer(n)); this.parts.push(v); this.len += n; return v; }
  u8(n: number) { this.chunk(1).setUint8(0, n); }
  u32(n: number) { this.chunk(4).setUint32(0, n, true); }
  i32(n: number) { this.chunk(4).setInt32(0, n, true); }
  f64(n: number) { this.chunk(8).setFloat64(0, n, true); }
  bytes(b: Uint8Array) { const v = this.chunk(b.length); new Uint8Array(v.buffer).set(b); }
  done(): Uint8Array {
    const out = new Uint8Array(this.len);
    let o = 0;
    for (const p of this.parts) { out.set(new Uint8Array(p.buffer), o); o += p.byteLength; }
    return out;
  }
}

function writeGeom(w: Writer, g: GeoGeometry): void {
  w.u8(1);
  w.u32(WKB_TYPE[g.type]);
  const pt = (p: Position) => { w.f64(p[0]); w.f64(p[1]); };
  const line = (l: Position[]) => { w.u32(l.length); l.forEach(pt); };
  const poly = (p: Position[][]) => { w.u32(p.length); p.forEach(line); };
  switch (g.type) {
    case 'Point': pt(g.coordinates); break;
    case 'LineString': line(g.coordinates); break;
    case 'Polygon': poly(g.coordinates); break;
    case 'MultiPoint': w.u32(g.coordinates.length); for (const c of g.coordinates) writeGeom(w, { type: 'Point', coordinates: c }); break;
    case 'MultiLineString': w.u32(g.coordinates.length); for (const c of g.coordinates) writeGeom(w, { type: 'LineString', coordinates: c }); break;
    case 'MultiPolygon': w.u32(g.coordinates.length); for (const c of g.coordinates) writeGeom(w, { type: 'Polygon', coordinates: c }); break;
  }
}

/** Little-endian WKB. */
export function encodeWkb(g: GeoGeometry): Uint8Array {
  const w = new Writer();
  writeGeom(w, g);
  return w.done();
}

export function geometryEnvelope(g: GeoGeometry): [number, number, number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (p: Position) => { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); };
  const walk = (c: unknown): void => { if (typeof (c as number[])[0] === 'number') add(c as Position); else for (const x of c as unknown[]) walk(x); };
  walk(g.coordinates);
  return Number.isFinite(minX) ? [minX, maxX, minY, maxY] : null;
}

/** GeoPackage binary: "GP", version 0, flags (little endian, XY envelope), srs_id, envelope, WKB. */
export function encodeGpkgGeometry(g: GeoGeometry, srsId: number): Uint8Array {
  const env = geometryEnvelope(g);
  const w = new Writer();
  w.u8(0x47); w.u8(0x50); w.u8(0);
  w.u8(env ? 0b00000011 : 0b00010001);
  w.i32(srsId);
  if (env) for (const v of env) w.f64(v);
  w.bytes(encodeWkb(g));
  return w.done();
}

class Reader {
  le = true;
  constructor(readonly v: DataView, public o = 0) {}
  u8() { return this.v.getUint8(this.o++); }
  u32() { const n = this.v.getUint32(this.o, this.le); this.o += 4; return n; }
  f64() { const n = this.v.getFloat64(this.o, this.le); this.o += 8; return n; }
}

function readGeom(r: Reader, out: GeoGeometry[]): void {
  r.le = r.u8() === 1;
  const raw = r.u32();
  let dims = 2;
  let code = raw;
  if (raw & 0x80000000) dims++;           // EWKB Z
  if (raw & 0x40000000) dims++;           // EWKB M
  code = raw & 0x0fffffff;
  if (code >= 1000) { const k = Math.floor(code / 1000); dims = k === 1 || k === 2 ? 3 : 4; code %= 1000; }
  const pos = (): Position => { const x = r.f64(), y = r.f64(); for (let i = 2; i < dims; i++) r.f64(); return [x, y]; };
  const line = (): Position[] => { const n = r.u32(); return Array.from({ length: n }, pos); };
  const rings = (): Position[][] => { const n = r.u32(); return Array.from({ length: n }, line); };
  switch (code) {
    case 1: out.push({ type: 'Point', coordinates: pos() }); break;
    case 2: out.push({ type: 'LineString', coordinates: line() }); break;
    case 3: out.push({ type: 'Polygon', coordinates: rings() }); break;
    case 4: case 5: case 6: case 7: {
      const n = r.u32();
      const parts: GeoGeometry[] = [];
      for (let i = 0; i < n; i++) readGeom(r, parts);
      if (code === 7) { out.push(...parts); break; }
      if (code === 4) out.push({ type: 'MultiPoint', coordinates: parts.map((p) => (p as { coordinates: Position }).coordinates) });
      if (code === 5) out.push({ type: 'MultiLineString', coordinates: parts.map((p) => (p as { coordinates: Position[] }).coordinates) });
      if (code === 6) out.push({ type: 'MultiPolygon', coordinates: parts.map((p) => (p as { coordinates: Position[][] }).coordinates) });
      break;
    }
    default: throw new Error(`Unsupported geometry type ${raw}.`);
  }
}

/** Decode WKB. A GeometryCollection returns its first member. */
export function decodeWkb(bytes: Uint8Array, offset = 0): GeoGeometry | null {
  const out: GeoGeometry[] = [];
  readGeom(new Reader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offset), out);
  return out[0] ?? null;
}

export interface GpkgGeometry { srsId: number; geometry: GeoGeometry | null }

export function decodeGpkgGeometry(bytes: Uint8Array): GpkgGeometry {
  if (bytes.length < 8 || bytes[0] !== 0x47 || bytes[1] !== 0x50) throw new Error('Not a GeoPackage geometry.');
  const flags = bytes[3]!;
  const le = (flags & 1) === 1;
  const empty = ((flags >> 4) & 1) === 1;
  const envKind = (flags >> 1) & 7;
  const envBytes = [0, 32, 48, 48, 64][envKind];
  if (envBytes === undefined) throw new Error('Unsupported GeoPackage envelope.');
  const srsId = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt32(4, le);
  if (empty) return { srsId, geometry: null };
  return { srsId, geometry: decodeWkb(bytes, 8 + envBytes) };
}
