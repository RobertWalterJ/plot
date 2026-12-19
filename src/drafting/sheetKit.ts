import { bounds, type Polygon, type Pt } from '../geometry/index.ts';
import { textWidth } from './drawing.ts';
import type { LayerKey } from './layers.ts';
import { Sheet, TEXT_MM } from './sheet.ts';
import type { SheetStyle, TextStyle } from './styles.ts';

/**
 * Shared pieces for the formal sheet builders: paper-space mapping, text
 * blocks, hatching, legends, key plans and the standard notes. Everything is
 * drawn into a `Sheet` by layer key.
 */

/** Paper-space helper: millimetres from the sheet's lower-left corner, mapped into model space. */
export class Paper {
  constructor(readonly s: Sheet, readonly origin: Pt) {}
  x(mm: number): number { return this.origin.x + this.s.mm(mm); }
  y(mm: number): number { return this.origin.y + this.s.mm(mm); }
  pt(xmm: number, ymm: number): Pt { return { x: this.x(xmm), y: this.y(ymm) }; }
}

export const th = (s: Sheet, style: SheetStyle, k: keyof TextStyle) => s.mm(style.text[k]);

/** Greedy word wrap to a width in model metres. */
export function wrap(text: string, width: number, h: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${w}` : w;
      if (line && textWidth(t, h) > width) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Leading (line pitch) as a multiple of text height. */
export const LEADING = 1.55;

/** Wrapped paragraph text with its top-left at `at`. Returns the height used (m). */
export function paragraphs(s: Sheet, key: LayerKey, at: Pt, widthMm: number, paras: string[], h: number): number {
  const width = s.mm(widthMm);
  let y = at.y;
  for (const p of paras) {
    for (const line of wrap(p, width, h)) {
      y -= h * LEADING;
      if (line) s.text(key, { x: at.x, y: y + h * 0.3 }, line, h);
    }
  }
  return at.y - y;
}

export interface BlockOptions {
  layer?: LayerKey;
  /** Heading text height (m); default style heading. */
  headH?: number;
  bodyH?: number;
  /** Draw as a dashed placeholder box. */
  placeholder?: boolean;
}

/** A boxed block: heading plus wrapped paragraphs. Returns the height used (m). */
export function boxedBlock(s: Sheet, style: SheetStyle, at: Pt, widthMm: number, heading: string, paras: string[], o: BlockOptions = {}): number {
  const key = o.layer ?? 'titleBlock';
  const hh = o.headH ?? th(s, style, 'heading') * 0.8;
  const bh = o.bodyH ?? th(s, style, 'note');
  const pad = s.mm(1.5);
  const inner = widthMm - 3;
  let y = at.y - pad;
  y -= hh * 1.2;
  s.text(key, { x: at.x + pad, y }, heading, hh);
  y -= hh * 0.4;
  const used = paragraphs(s, key, { x: at.x + pad, y }, inner, paras, bh);
  y -= used + pad;
  const height = at.y - y;
  s.rect(key === 'notes' ? 'notes' : key, at.x, y, s.mm(widthMm), height);
  return height;
}

/** Hatch a polygon with parallel lines at `angleDeg`, spaced `spacing` apart (m), clipped to the polygon (even-odd across holes). */
export function hatchPolygon(s: Sheet, key: LayerKey, poly: Polygon, spacing: number, angleDeg: number): number {
  const a = (-angleDeg * Math.PI) / 180;
  const c = Math.cos(a), sn = Math.sin(a);
  const rot = (p: Pt): Pt => ({ x: p.x * c - p.y * sn, y: p.x * sn + p.y * c });
  const rings = [poly.outer, ...poly.holes].map((r) => r.map(rot));
  const b = bounds(rings[0]!);
  const ib = (p: Pt): Pt => { const k = (angleDeg * Math.PI) / 180; return { x: p.x * Math.cos(k) - p.y * Math.sin(k), y: p.x * Math.sin(k) + p.y * Math.cos(k) }; };
  let n = 0;
  const first = Math.ceil(b.minY / spacing) * spacing;
  for (let y = first; y < b.maxY; y += spacing) {
    const xs: number[] = [];
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const p = r[i]!, q = r[(i + 1) % r.length]!;
        if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
    }
    xs.sort((m, k) => m - k);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1]! - xs[i]! < spacing * 0.05) continue;
      s.line(key, ib({ x: xs[i]!, y }), ib({ x: xs[i + 1]!, y }));
      n++;
    }
  }
  return n;
}

// ---- legend -------------------------------------------------------------

export type LegendSwatch =
  | { kind: 'line'; layer: LayerKey }
  | { kind: 'hatch'; layer: LayerKey; outline?: LayerKey; angle: number }
  | { kind: 'outline'; layer: LayerKey }
  | { kind: 'symbol'; layer: LayerKey; draw: (s: Sheet, c: Pt, size: number) => void };

export interface LegendEntry { id: string; label: string; swatch: LegendSwatch }

/** Records every symbol, line type and hatch a sheet uses, so the legend is complete by construction. */
export class Legend {
  readonly entries: LegendEntry[] = [];
  add(e: LegendEntry): void { if (!this.entries.some((x) => x.id === e.id)) this.entries.push(e); }
  has(id: string): boolean { return this.entries.some((x) => x.id === id); }

  /** Draw the legend with its top-left at `at`. Returns the height used (m). */
  draw(s: Sheet, style: SheetStyle, at: Pt, widthMm: number, heading = 'LEGEND'): number {
    const hh = th(s, style, 'heading') * 0.8, bh = th(s, style, 'body') * 0.85;
    const row = s.mm(5), pad = s.mm(1.5);
    const sw = s.mm(14);
    let y = at.y - pad - hh * 1.2;
    s.text('legend', { x: at.x + pad, y }, heading, hh);
    y -= hh * 0.6;
    for (const e of this.entries) {
      const top = y;
      const cx = at.x + pad + sw / 2, cy = top - row / 2;
      const w = e.swatch;
      if (w.kind === 'line') s.line(w.layer, { x: at.x + pad, y: cy }, { x: at.x + pad + sw, y: cy });
      else if (w.kind === 'outline') s.rect(w.layer, at.x + pad, top - row * 0.85, sw, row * 0.7);
      else if (w.kind === 'hatch') {
        const r: Polygon = { outer: [{ x: at.x + pad, y: top - row * 0.85 }, { x: at.x + pad + sw, y: top - row * 0.85 }, { x: at.x + pad + sw, y: top - row * 0.15 }, { x: at.x + pad, y: top - row * 0.15 }], holes: [] };
        s.polygon(w.outline ?? w.layer, r);
        hatchPolygon(s, w.layer, r, s.mm(1.2), w.angle);
      } else w.draw(s, { x: cx, y: cy }, row * 0.7);
      s.text('legend', { x: at.x + pad + sw + s.mm(2.5), y: cy - bh * 0.35 }, e.label, bh);
      y -= row;
    }
    const height = at.y - y + pad;
    s.rect('legend', at.x, at.y - height, s.mm(widthMm), height);
    return height;
  }
}

// ---- key plan -----------------------------------------------------------

/** Planning Act s. 51(17)(c): the key plan scale is not less than one centimetre to 100 metres, i.e. 1:10,000 or larger. */
export const KEY_PLAN_MAX_DENOMINATOR = 10000;

export interface ExistingStreet {
  name: string;
  /** Centreline, metres, same CRS as the site. */
  centreline: Pt[];
  /** Right-of-way width (m), if known. */
  width?: number;
  /** Road status label: unopened road allowance, public travelled road, private road or right of way (Ottawa Site Plan Terms of Reference). */
  status?: string;
}

export interface KeyPlanInput {
  /** Denominator; clamped to at most 10,000. */
  scale?: number;
  adjacentOwned?: Polygon[];
  adjacentSubdivisions?: Polygon[];
  streets?: ExistingStreet[];
}

export interface KeyPlanResult { height: number; scale: number; clamped: boolean; siteFits: boolean }

function clipSegment(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): [Pt, Pt] | null {
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [{ x: a.x + t0 * dx, y: a.y + t0 * dy }, { x: a.x + t1 * dx, y: a.y + t1 * dy }];
}

/**
 * A small key plan with its top-left at `at`: the site in its surroundings at
 * 1:10,000 or larger, with adjacent land owned by the applicant, adjacent
 * subdivisions, named streets, and placeholder lot and concession lines
 * (the relationship to the original grant is user information).
 */
export function drawKeyPlan(s: Sheet, style: SheetStyle, at: Pt, widthMm: number, site: Polygon, input: KeyPlanInput = {}): KeyPlanResult {
  const requested = input.scale ?? KEY_PLAN_MAX_DENOMINATOR;
  const K = Math.min(requested, KEY_PLAN_MAX_DENOMINATOR);
  const f = s.scale / K; // model metres on the sheet per real metre
  const w = s.mm(widthMm), h = w * 0.78;
  const hh = th(s, style, 'heading') * 0.8, sm = th(s, style, 'note');
  const top = at.y - hh * 2;
  const x0 = at.x, y1 = top, y0 = top - h, x1 = at.x + w;
  s.text('keyPlan', { x: at.x + s.mm(1.5), y: at.y - hh * 1.3 }, `KEY PLAN, SCALE 1:${K.toLocaleString('en-CA')}`, hh);
  s.rect('keyPlan', x0, y0, w, h);
  const sb = bounds(site.outer);
  const c = { x: (sb.minX + sb.maxX) / 2, y: (sb.minY + sb.maxY) / 2 };
  const cx = x0 + w / 2, cy = y0 + h / 2;
  const M = (p: Pt): Pt => ({ x: cx + (p.x - c.x) * f, y: cy + (p.y - c.y) * f });
  const inside = (p: Pt) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  const siteW = (sb.maxX - sb.minX) * f, siteH = (sb.maxY - sb.minY) * f;
  const siteFits = siteW <= w * 0.9 && siteH <= h * 0.9;

  // Placeholder original-grant lines (lot and concession), outside the site.
  const gx = cx + siteW / 2 + s.mm(9), gy = cy + siteH / 2 + s.mm(8);
  if (gx < x1 - s.mm(2)) {
    s.line('keyPlan', { x: gx, y: y0 }, { x: gx, y: y1 });
    s.text('keyPlan', { x: gx + s.mm(1), y: y0 + s.mm(2) }, 'LOT __', sm * 0.9, { rotation: 90 });
  }
  if (gy < y1 - s.mm(2)) {
    s.line('keyPlan', { x: x0, y: gy }, { x: x1, y: gy });
    s.text('keyPlan', { x: x0 + s.mm(2), y: gy + s.mm(1) }, 'CONCESSION __', sm * 0.9);
  }
  for (const st of input.streets ?? []) {
    for (let i = 0; i < st.centreline.length - 1; i++) {
      const seg = clipSegment(M(st.centreline[i]!), M(st.centreline[i + 1]!), x0, y0, x1, y1);
      if (seg) s.line('keyPlan', seg[0], seg[1]);
    }
    const mid = st.centreline[Math.floor(st.centreline.length / 2)];
    if (mid && inside(M(mid))) s.text('keyPlan', M(mid), st.name, sm * 0.8, { align: 'center' });
  }
  for (const p of input.adjacentSubdivisions ?? []) if (p.outer.every((q) => inside(M(q)))) { s.poly('keyPlan', p.outer.map(M), true); }
  for (const p of input.adjacentOwned ?? []) if (p.outer.every((q) => inside(M(q)))) { s.poly('keyPlan', p.outer.map(M), true); hatchPolygon(s, 'keyPlan', { outer: p.outer.map(M), holes: [] }, s.mm(1.2), 45); }
  s.poly('siteBoundary', site.outer.map(M), true);
  s.text('keyPlan', { x: cx, y: cy - sm * 0.4 }, 'SITE', sm, { align: 'center' });
  // North point and a short legend of what the key plan shows.
  const nx = x1 - s.mm(6), ny = y1 - s.mm(8);
  s.line('keyPlan', { x: nx, y: ny - s.mm(4) }, { x: nx, y: ny + s.mm(4) });
  s.poly('keyPlan', [{ x: nx, y: ny + s.mm(4) }, { x: nx - s.mm(1.2), y: ny + s.mm(1.5) }, { x: nx + s.mm(1.2), y: ny + s.mm(1.5) }], true);
  s.text('keyPlan', { x: nx, y: ny + s.mm(5) }, 'N', sm, { align: 'center' });
  const keyLines = [
    'SITE: heavy outline',
    `ADJACENT OWNED LAND: ${input.adjacentOwned?.length ? 'hatched' : '[TO BE PROVIDED]'}`,
    `ADJACENT SUBDIVISIONS: ${input.adjacentSubdivisions?.length ? 'outlined' : '[TO BE PROVIDED]'}`,
    'LOT AND CONCESSION LINES: placeholders',
  ];
  let ty = y0 - sm * 1.6;
  for (const l of keyLines) { s.text('keyPlan', { x: x0 + s.mm(1), y: ty }, l, sm * 0.85); ty -= sm * 1.4; }
  const height = at.y - (ty + sm * 0.4) + s.mm(1);
  return { height, scale: K, clamped: requested > KEY_PLAN_MAX_DENOMINATOR, siteFits };
}

// ---- tables and shared notes ---------------------------------------------

export const SPECIMEN_DISCLAIMER =
  'Generated by plot. Not a plan of survey. Not certified by an Ontario Land Surveyor. Not for registration, deposit, submission or construction. Dimensions are illustrative.';

export const METRIC_NOTE = 'DISTANCES SHOWN ARE IN METRES AND CAN BE CONVERTED TO FEET BY DIVIDING BY 0.3048.';

export const plotSizeNote = (wMm: number, hMm: number, scale: number) =>
  `The intended plot size of this plan is ${Math.round(wMm)}mm in width by ${Math.round(hMm)}mm in height when plotted at a scale of 1:${scale} .`;

/** Compress sorted integers to ranges: [1,2,3,5] gives "1-3, 5". */
export function ranges(ns: readonly number[]): string {
  const a = [...new Set(ns)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let i = 0; i < a.length; ) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j]! + 1) j++;
    out.push(j > i ? `${a[i]}-${a[j]}` : String(a[i]));
    i = j + 1;
  }
  return out.join(', ');
}

/** Run a panel on a scratch sheet to learn its height (m) before the real sheet is laid out. */
export function measure(s: Sheet, panel: (scratch: Sheet) => number): number {
  return panel(new Sheet(s.scale, s.layers));
}

export { TEXT_MM };

/** Label and value rows in a box (title blocks). Returns the height used (m). */
export function labelValueBlock(s: Sheet, style: SheetStyle, at: Pt, widthMm: number, rows: readonly (readonly [string, string])[], o: { layer?: LayerKey; labelShare?: number; emphasiseRow?: number } = {}): number {
  const key = o.layer ?? 'titleBlock';
  const h = th(s, style, 'body') * 0.85;
  const rh = h * 2.1;
  const w = s.mm(widthMm), lw = w * (o.labelShare ?? 0.26);
  const total = rh * rows.length;
  s.rect(key, at.x, at.y - total, w, total);
  s.line(key, { x: at.x + lw, y: at.y }, { x: at.x + lw, y: at.y - total });
  rows.forEach(([k, v], i) => {
    if (i > 0) s.line(key, { x: at.x, y: at.y - rh * i }, { x: at.x + w, y: at.y - rh * i });
    const base = at.y - rh * (i + 1) + h * 0.6;
    s.text(key, { x: at.x + h * 0.5, y: base }, k, h * 0.85);
    const vh = i === o.emphasiseRow ? h * 1.25 : h;
    const room = w - lw - h;
    const tw = textWidth(v, vh);
    s.text(key, { x: at.x + lw + h * 0.5, y: base }, v, tw > room && tw > 0 ? vh * (room / tw) : vh);
  });
  return total;
}

/** Coordinate reference presets. They are choices offered to the user, never applied silently; no scale factor is assumed. */
export interface CrsPreset { id: string; label: string; note: string }
export const CRS_PRESETS: Record<'ottawa-mtm9' | 'brampton-utm17', CrsPreset> = {
  'ottawa-mtm9': { id: 'ottawa-mtm9', label: 'MTM ZONE 9, NAD83', note: 'Ottawa draft plan preference: coordinated in grid format if possible (Plan of Subdivision Terms of Reference).' },
  'brampton-utm17': { id: 'brampton-utm17', label: 'UTM ZONE 17, NAD83, METRES, UN-SCALED (1:1)', note: 'Brampton CAD file preference for site plan files (Draft Drawing Standards, GIS requirement).' },
};

/** Rotation (degrees, readable) along the longest edge of a polygon: for block labels that follow the block's long axis. */
export function longAxisRotation(poly: Polygon): number {
  const r = poly.outer;
  let best = 0, bl = 0;
  r.forEach((a, i) => { const b = r[(i + 1) % r.length]!; const l = Math.hypot(b.x - a.x, b.y - a.y); if (l > bl) { bl = l; best = Math.atan2(b.y - a.y, b.x - a.x); } });
  let d = (best * 180) / Math.PI;
  while (d > 90 + 1e-9) d -= 180;
  while (d <= -90 + 1e-9) d += 180;
  return d;
}
