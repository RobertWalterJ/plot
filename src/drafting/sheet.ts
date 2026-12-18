import type { Polygon, Pt } from '../geometry/index.ts';
import {
  addCircle, addDimension, addLayer, addLine, addPolygon, addPolyline, addText, createDrawing, textWidth,
  type Drawing, type TextAlign,
} from './drawing.ts';
import { toLayer, type LayerKey, type LayerMap } from './layers.ts';

/** Paper text heights in millimetres. Drafting conventions; model heights are mm * scale / 1000. */
export const TEXT_MM = { title: 4, heading: 3, normal: 2.2, small: 1.6, tiny: 1.2 } as const;

/** Table row height as a multiple of the text height (a drafting convention). */
const ROW_LEADING = 2;

export interface TitleFields {
  /** Project title placeholder, shown in the title block. */
  project?: string;
  /** Drawing title, e.g. "DRAFT PLAN OF SUBDIVISION". */
  drawing?: string;
  date?: string;
  sheet?: string;
  drawnBy?: string;
}

/**
 * A drawing plus its layer standard. Entities are added by layer key; the
 * layer is created in the drawing the first time it is used.
 */
export class Sheet {
  readonly drawing: Drawing;
  constructor(readonly scale: number, readonly layers: LayerMap) {
    this.drawing = createDrawing(scale);
  }

  /** Paper millimetres to model metres at this plot scale. */
  mm(n: number): number { return (n * this.scale) / 1000; }

  private use(key: LayerKey): string {
    const def = this.layers[key];
    addLayer(this.drawing, toLayer(def));
    return def.name;
  }

  /** Register a layer without drawing on it (so it always appears in the file). */
  register(key: LayerKey): void { this.use(key); }

  poly(key: LayerKey, points: readonly Pt[], closed: boolean): void { addPolyline(this.drawing, this.use(key), points, closed); }
  polygon(key: LayerKey, p: Polygon): void { addPolygon(this.drawing, this.use(key), p); }
  line(key: LayerKey, a: Pt, b: Pt): void { addLine(this.drawing, this.use(key), a, b); }
  circle(key: LayerKey, c: Pt, r: number): void { addCircle(this.drawing, this.use(key), c, r); }
  text(key: LayerKey, at: Pt, text: string, height: number, o: { rotation?: number; align?: TextAlign } = {}): void {
    addText(this.drawing, this.use(key), at, text, height, o);
  }
  dim(key: LayerKey, a: Pt, b: Pt, offset: number, textHeight: number, text?: string): void {
    addDimension(this.drawing, this.use(key), a, b, offset, { textHeight, text });
  }
  rect(key: LayerKey, x: number, y: number, w: number, h: number): void {
    this.poly(key, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], true);
  }
}

export interface TableColumn { width: number; align?: TextAlign }

/**
 * Draw a table with its top-left corner at `at`. Column widths are paper
 * millimetres. The first `headerRows` rows are drawn with a heavier rule
 * beneath them. Returns the model height used (m).
 */
export function addTable(
  s: Sheet, at: Pt, columns: TableColumn[], rows: string[][],
  o: { textMm?: number; headerRows?: number; title?: string } = {},
): number {
  const th = s.mm(o.textMm ?? TEXT_MM.small);
  const rh = th * ROW_LEADING;
  const pad = th * 0.5;
  const widths = columns.map((c) => s.mm(c.width));
  const total = widths.reduce((a, b) => a + b, 0);
  let y = at.y;
  if (o.title) {
    s.text('tables', { x: at.x, y: y - th * 1.6 }, o.title, s.mm(TEXT_MM.normal));
    y -= s.mm(TEXT_MM.normal) * 2.4;
  }
  const top = y;
  const height = rh * rows.length;
  s.rect('tables', at.x, top - height, total, height);
  for (let r = 1; r < rows.length; r++) s.line('tables', { x: at.x, y: top - rh * r }, { x: at.x + total, y: top - rh * r });
  let x = at.x;
  for (let c = 0; c < columns.length - 1; c++) {
    x += widths[c]!;
    s.line('tables', { x, y: top }, { x, y: top - height });
  }
  if ((o.headerRows ?? 0) > 0) {
    const hy = top - rh * (o.headerRows ?? 0) + th * 0.12;
    s.line('tables', { x: at.x, y: hy }, { x: at.x + total, y: hy });
  }
  for (let r = 0; r < rows.length; r++) {
    x = at.x;
    for (let c = 0; c < columns.length; c++) {
      const text = rows[r]![c] ?? '';
      const align = columns[c]!.align ?? 'left';
      const tx = align === 'left' ? x + pad : align === 'right' ? x + widths[c]! - pad : x + widths[c]! / 2;
      // Shrink text that would overflow its cell rather than spill into the next column.
      const room = widths[c]! - 2 * pad;
      const w = textWidth(text, th);
      const h = w > room && w > 0 ? th * (room / w) : th;
      s.text('tables', { x: tx, y: top - rh * (r + 1) + th * 0.6 }, text, h, { align });
      x += widths[c]!;
    }
  }
  return height + (o.title ? s.mm(TEXT_MM.normal) * 2.4 : 0);
}

/** North arrow with its tip at `at + (0, size)`; grid north is +y. */
export function addNorthArrow(s: Sheet, centre: Pt, sizeMm = 14): void {
  const r = s.mm(sizeMm) / 2;
  s.circle('north', centre, r);
  s.poly('north', [{ x: centre.x, y: centre.y + r }, { x: centre.x + r * 0.35, y: centre.y - r * 0.6 }, { x: centre.x, y: centre.y - r * 0.25 }, { x: centre.x - r * 0.35, y: centre.y - r * 0.6 }], true);
  s.text('north', { x: centre.x, y: centre.y + r + s.mm(1) }, 'N', s.mm(TEXT_MM.heading), { align: 'center' });
}

/** Choose a round scale-bar length (m) that fits within `maxMm` of paper at this scale. */
export function niceBarLength(scale: number, maxMm: number): number {
  const maxM = (maxMm * scale) / 1000;
  const mag = 10 ** Math.floor(Math.log10(maxM));
  for (const k of [5, 2, 1]) if (k * mag <= maxM) return k * mag;
  return mag / 2;
}

/** Scale bar of two equal halves with a tick label at 0, half and full length. */
export function addScaleBar(s: Sheet, at: Pt, maxMm = 60): number {
  const len = niceBarLength(s.scale, maxMm);
  const h = s.mm(2);
  const half = len / 2;
  s.rect('north', at.x, at.y, half, h);
  s.rect('north', at.x + half, at.y, half, h);
  const th = s.mm(TEXT_MM.small);
  for (const [v, x] of [[0, at.x], [half, at.x + half], [len, at.x + len]] as const) {
    s.text('north', { x, y: at.y + h + s.mm(0.8) }, v === len ? `${fmtMetres(v)} m` : fmtMetres(v), th, { align: 'center' });
  }
  s.text('north', { x: at.x, y: at.y - s.mm(3.5) }, `SCALE 1:${s.scale}`, th);
  return len;
}

const fmtMetres = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Title block: stacked label and value rows. Returns the height used (m). */
export function addTitleBlock(s: Sheet, at: Pt, widthMm: number, t: TitleFields): number {
  const rows: string[][] = [
    ['PROJECT', t.project ?? 'PROJECT TITLE'],
    ['DRAWING', t.drawing ?? 'DRAWING TITLE'],
    ['SCALE', `1:${s.scale}`],
    ['DATE', t.date ?? 'YYYY-MM-DD'],
    ['SHEET', t.sheet ?? '1 OF 1'],
    ['DRAWN BY', t.drawnBy ?? 'PLACEHOLDER'],
  ];
  const th = s.mm(TEXT_MM.small);
  const rh = th * ROW_LEADING;
  const w = s.mm(widthMm);
  const labelW = s.mm(widthMm * 0.28);
  const h = rh * rows.length;
  s.rect('titleBlock', at.x, at.y - h, w, h);
  s.line('titleBlock', { x: at.x + labelW, y: at.y }, { x: at.x + labelW, y: at.y - h });
  rows.forEach((r, i) => {
    if (i > 0) s.line('titleBlock', { x: at.x, y: at.y - rh * i }, { x: at.x + w, y: at.y - rh * i });
    s.text('titleBlock', { x: at.x + th * 0.5, y: at.y - rh * (i + 1) + th * 0.6 }, r[0]!, th * 0.85);
    s.text('titleBlock', { x: at.x + labelW + th * 0.5, y: at.y - rh * (i + 1) + th * 0.6 }, r[1]!, i === 1 ? s.mm(TEXT_MM.normal) : th);
  });
  return h;
}

/** Certificate boxes with generic placeholder wording only. Returns the height used (m). */
export function addCertificates(s: Sheet, at: Pt, widthMm: number): number {
  const th = s.mm(TEXT_MM.small);
  const lh = th * 1.7;
  const blocks: { head: string; lines: string[] }[] = [
    {
      head: "OWNER'S CERTIFICATE (PLACEHOLDER)",
      lines: ['I authorize the submission of this draft plan.', '', 'Owner: ______________________   Date: ____________'],
    },
    {
      head: "SURVEYOR'S CERTIFICATE (PLACEHOLDER)",
      lines: ['I certify that the boundaries of the land to be', 'subdivided are shown accurately on this plan.', '', 'Surveyor: ___________________   Date: ____________'],
    },
  ];
  const w = s.mm(widthMm);
  let y = at.y;
  for (const b of blocks) {
    const h = lh * (b.lines.length + 2);
    s.rect('titleBlock', at.x, y - h, w, h);
    s.text('titleBlock', { x: at.x + th * 0.6, y: y - lh * 1.1 }, b.head, th * 0.9);
    b.lines.forEach((l, i) => s.text('titleBlock', { x: at.x + th * 0.6, y: y - lh * (i + 2.1) }, l, th * 0.85));
    y -= h + lh * 0.5;
  }
  return at.y - y;
}
