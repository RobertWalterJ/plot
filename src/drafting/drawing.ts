import type { Polygon, Pt, Ring } from '../geometry/index.ts';

/**
 * A format-neutral drawing: layers plus a flat list of entities, all in
 * metres in the project CRS. DXF, PDF and GeoJSON writers read this model.
 * Nothing here rounds: numbers are rounded only when a label string is made.
 */

export type Linetype = 'CONTINUOUS' | 'DASHED' | 'CENTER';
export type TextAlign = 'left' | 'center' | 'right';

export interface Layer {
  name: string;
  /** AutoCAD Color Index (1 to 255). */
  color: number;
  linetype?: Linetype;
  /** Plotted line weight in paper millimetres. Omitted means the writer default. */
  weight?: number;
  description: string;
}

export interface PolylineEntity { kind: 'polyline'; layer: string; points: Pt[]; closed: boolean }
export interface LineEntity { kind: 'line'; layer: string; a: Pt; b: Pt }
export interface CircleEntity { kind: 'circle'; layer: string; centre: Pt; radius: number; /** A solid dot on screen and in a PDF. */ filled?: true }
export interface TextEntity {
  kind: 'text';
  layer: string;
  at: Pt;
  /** Cap height in metres of model space. */
  height: number;
  text: string;
  /** Degrees, counter-clockwise from +x. */
  rotation: number;
  align: TextAlign;
}
export type Entity = PolylineEntity | LineEntity | CircleEntity | TextEntity;

export interface Extents { min: Pt; max: Pt }

export interface Drawing {
  layers: Layer[];
  entities: Entity[];
  extents: Extents;
  units: 'm';
  /** Plot scale denominator (1000 means 1:1000). */
  scale: number;
  /** Intended sheet in paper millimetres, with its margin. Set by the formal sheet builders. */
  page?: { w: number; h: number; margin: number };
  /** Set on a plain plan: how many entities, from the first, are the plan itself, and what they cover. */
  plan?: { entities: number; extents: Extents };
  /** Areas coloured under the lines, on screen and in a PDF. CAD files get the outlines only. `over`: drawn over that many entities instead, as a clear ground for a label. */
  fills?: { polygon: Polygon; color: string; over?: number }[];
}

export const emptyExtents = (): Extents => ({ min: { x: Infinity, y: Infinity }, max: { x: -Infinity, y: -Infinity } });
export const isEmptyExtents = (e: Extents) => !(e.min.x <= e.max.x && e.min.y <= e.max.y);

export function createDrawing(scale: number): Drawing {
  return { layers: [], entities: [], extents: emptyExtents(), units: 'm', scale };
}

function grow(e: Extents, p: Pt): void {
  if (p.x < e.min.x) e.min.x = p.x;
  if (p.y < e.min.y) e.min.y = p.y;
  if (p.x > e.max.x) e.max.x = p.x;
  if (p.y > e.max.y) e.max.y = p.y;
}

export function addLayer(d: Drawing, layer: Layer): void {
  if (!d.layers.some((l) => l.name === layer.name)) d.layers.push({ ...layer });
}

// Helvetica advance widths for ASCII 32 to 126, in 1/1000 em (standard PDF font metrics).
const HELV =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556' +
  ' 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556' +
  ' 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584';
const HELV_W = HELV.split(' ').map(Number);
const HELV_DEFAULT_W = 556;
/** Helvetica cap height as a share of the em square: text `height` is a cap height. */
export const CAP_HEIGHT_RATIO = 0.718;

/** Approximate width of a string of cap height `height`, in the same units as `height`. */
export function textWidth(text: string, height: number): number {
  let em = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    em += (c >= 32 && c <= 126 ? HELV_W[c - 32]! : HELV_DEFAULT_W) / 1000;
  }
  return (em * height) / CAP_HEIGHT_RATIO;
}

export function addPolyline(d: Drawing, layer: string, points: readonly Pt[], closed: boolean): void {
  if (points.length < 2) return;
  d.entities.push({ kind: 'polyline', layer, points: points.map((p) => ({ x: p.x, y: p.y })), closed });
  for (const p of points) grow(d.extents, p);
}

export function addLine(d: Drawing, layer: string, a: Pt, b: Pt): void {
  d.entities.push({ kind: 'line', layer, a: { ...a }, b: { ...b } });
  grow(d.extents, a);
  grow(d.extents, b);
}

export function addCircle(d: Drawing, layer: string, centre: Pt, radius: number, filled = false): void {
  d.entities.push({ kind: 'circle', layer, centre: { ...centre }, radius, ...(filled ? { filled: true as const } : {}) });
  grow(d.extents, { x: centre.x - radius, y: centre.y - radius });
  grow(d.extents, { x: centre.x + radius, y: centre.y + radius });
}

export function addText(
  d: Drawing, layer: string, at: Pt, text: string, height: number,
  o: { rotation?: number; align?: TextAlign } = {},
): void {
  const rotation = o.rotation ?? 0;
  const align = o.align ?? 'left';
  d.entities.push({ kind: 'text', layer, at: { ...at }, height, text, rotation, align });
  const w = textWidth(text, height);
  const x0 = align === 'left' ? 0 : align === 'center' ? -w / 2 : -w;
  const a = (rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  for (const [lx, ly] of [[x0, 0], [x0 + w, 0], [x0, height], [x0 + w, height]] as const) {
    grow(d.extents, { x: at.x + lx * c - ly * s, y: at.y + lx * s + ly * c });
  }
}

/** A polygon: the outer ring and each hole as separate closed polylines. */
export function addPolygon(d: Drawing, layer: string, poly: Polygon): void {
  addPolyline(d, layer, poly.outer, true);
  for (const h of poly.holes) addPolyline(d, layer, h, true);
}

export interface DimensionOptions {
  /** Text height (m). */
  textHeight: number;
  /** Replace the measured length label. */
  text?: string;
  /** Decimal places of the measured length label (rounding happens here, at label time). */
  decimals?: number;
  /** Tick half-length, default 0.6 of the text height. */
  tick?: number;
  /** Gap between the measured point and the extension line start, default 0.3 of the text height. */
  gap?: number;
  /** Extension line overshoot beyond the dimension line, default 0.5 of the text height. */
  overshoot?: number;
}

/**
 * An aligned dimension string made of plain entities: two extension lines,
 * the dimension line, a 45 degree tick at each end and the length text.
 * `offset` is the distance of the dimension line from a to b, positive to
 * the left of the direction a to b. No DIMENSION entity is needed.
 */
export function addDimension(d: Drawing, layer: string, a: Pt, b: Pt, offset: number, o: DimensionOptions): void {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return;
  const u = { x: dx / len, y: dy / len };
  const n = { x: -u.y, y: u.x };
  const sgn = offset < 0 ? -1 : 1;
  const h = o.textHeight;
  const gap = o.gap ?? 0.3 * h;
  const over = o.overshoot ?? 0.5 * h;
  const tick = o.tick ?? 0.6 * h;
  const mv = (p: Pt, v: Pt, k: number): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k });
  const p1 = mv(a, n, offset), p2 = mv(b, n, offset);
  addLine(d, layer, mv(a, n, sgn * gap), mv(p1, n, sgn * over));
  addLine(d, layer, mv(b, n, sgn * gap), mv(p2, n, sgn * over));
  addLine(d, layer, p1, p2);
  const tv = { x: u.x + n.x, y: u.y + n.y };
  const tl = Math.hypot(tv.x, tv.y);
  const t = { x: tv.x / tl, y: tv.y / tl };
  for (const p of [p1, p2]) addLine(d, layer, mv(p, t, -tick), mv(p, t, tick));
  // Text reads left to right or bottom to top, sitting just above the dimension line.
  let ang = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  let tdir = u;
  if (ang > 90 + 1e-9 || ang <= -90 + 1e-9) { ang += 180; tdir = { x: -u.x, y: -u.y }; }
  const up = { x: -tdir.y, y: tdir.x };
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const label = o.text ?? len.toFixed(o.decimals ?? 2);
  addText(d, layer, mv(mid, up, 0.3 * h), label, h, { rotation: ang > 180 ? ang - 360 : ang, align: 'center' });
}

/** Area of a ring by the shoelace formula about its first vertex (stable at UTM-sized coordinates). */
export function ringAreaLocal(r: readonly Pt[]): number {
  if (r.length < 3) return 0;
  const o = r[0]!;
  let s = 0;
  for (let i = 1; i < r.length - 1; i++) {
    const a = r[i]!, b = r[i + 1]!;
    s += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return Math.abs(s) / 2;
}

/** Area of a polygon from its coordinates: the number a label shows and a surveyor can recompute. */
export const coordArea = (p: Polygon): number => ringAreaLocal(p.outer) - p.holes.reduce((s, h) => s + ringAreaLocal(h), 0);

export function ringCentroidLocal(r: Ring): Pt {
  const o = r[0]!;
  let a = 0, cx = 0, cy = 0;
  for (let i = 1; i < r.length - 1; i++) {
    const p = r[i]!, q = r[i + 1]!;
    const px = p.x - o.x, py = p.y - o.y, qx = q.x - o.x, qy = q.y - o.y;
    const cr = px * qy - qx * py;
    a += cr;
    cx += (px + qx) * cr;
    cy += (py + qy) * cr;
  }
  if (Math.abs(a) < 1e-12) return { x: o.x, y: o.y };
  return { x: o.x + cx / (3 * a), y: o.y + cy / (3 * a) };
}
