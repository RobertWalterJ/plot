import { CAP_HEIGHT_RATIO, isEmptyExtents, textWidth, type Drawing, type Entity, type Extents, type Linetype } from '../drafting/drawing.ts';

/**
 * A minimal hand-written PDF 1.4 writer: one page, vector strokes, Helvetica
 * text. No dependencies. The drawing's model coordinates (metres) map to
 * paper at the chosen scale.
 */

export type SheetSize = 'A1' | 'A2' | 'A3' | 'A4' | 'ARCH-D';
export type Orientation = 'landscape' | 'portrait';

/** Sheet sizes in millimetres, landscape (width, height). ARCH-D is 36 x 24 inches. Drafting conventions. */
export const SHEET_MM: Record<SheetSize, { w: number; h: number }> = {
  A1: { w: 841, h: 594 },
  A2: { w: 594, h: 420 },
  A3: { w: 420, h: 297 },
  A4: { w: 297, h: 210 },
  'ARCH-D': { w: 914.4, h: 609.6 },
};
/** Standard plot scale denominators, largest scale (smallest denominator) first. */
export const STANDARD_SCALES = [200, 250, 500, 750, 1000, 1250, 2000, 2500, 5000] as const;
/** Blank border kept clear on every side of the sheet (mm). */
export const SHEET_MARGIN_MM = 10;

const MM_TO_PT = 72 / 25.4;
/** Stroke width in points for every line. */
const STROKE_PT = 0.5;
/** Dash patterns in paper millimetres. */
const DASH_MM: Record<Linetype, number[]> = { CONTINUOUS: [], DASHED: [2, 1], CENTER: [5, 1, 1, 1] };
/** Bezier control point distance for a quarter circle. */
const KAPPA = 0.5522847498;

/** AutoCAD colour index to RGB for the indexes the layer standard uses; darkened for white paper. Others print black. */
const ACI_RGB: Record<number, [number, number, number]> = {
  1: [255, 0, 0], 2: [190, 160, 0], 3: [0, 150, 0], 4: [0, 150, 160], 5: [0, 0, 255], 6: [200, 0, 200],
  7: [0, 0, 0], 8: [110, 110, 110], 9: [180, 180, 180], 30: [255, 127, 0],
};
export const aciToRgb = (i: number): [number, number, number] => ACI_RGB[i] ?? [0, 0, 0];

export interface PdfOptions {
  sheet: SheetSize;
  orientation?: Orientation;
  /** Scale denominator. If omitted, the largest standard scale at which the extents fit. */
  scale?: number;
}

export interface PdfResult { bytes: Uint8Array; sheet: SheetSize; orientation: Orientation; scale: number; fits: boolean }

export function sheetSize(sheet: SheetSize, orientation: Orientation): { w: number; h: number } {
  const s = SHEET_MM[sheet];
  return orientation === 'landscape' ? s : { w: s.h, h: s.w };
}

/** The largest standard scale at which the extents fit the sheet inside its margins; the smallest scale if none do. */
export function chooseScale(ext: Extents, sheet: SheetSize, orientation: Orientation): { scale: number; fits: boolean } {
  const size = sheetSize(sheet, orientation);
  const availW = size.w - 2 * SHEET_MARGIN_MM, availH = size.h - 2 * SHEET_MARGIN_MM;
  const w = isEmptyExtents(ext) ? 0 : ext.max.x - ext.min.x;
  const h = isEmptyExtents(ext) ? 0 : ext.max.y - ext.min.y;
  for (const sc of STANDARD_SCALES) {
    if ((w * 1000) / sc <= availW && (h * 1000) / sc <= availH) return { scale: sc, fits: true };
  }
  return { scale: STANDARD_SCALES[STANDARD_SCALES.length - 1]!, fits: false };
}

const f = (v: number) => (Math.abs(v) < 5e-4 ? '0' : v.toFixed(3));

/** Text to the single-byte WinAnsi range: Latin-1 passes through, everything else becomes '?'. Then PDF-string escaped. */
function pdfString(text: string): string {
  let s = '';
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    const b = c >= 32 && c <= 255 ? ch : '?';
    s += b === '(' || b === ')' || b === '\\' ? '\\' + b : b;
  }
  return s;
}

export function planPdf(drawing: Drawing, opts: PdfOptions): PdfResult {
  const orientation = opts.orientation ?? 'landscape';
  const size = sheetSize(opts.sheet, orientation);
  const picked = opts.scale ? { scale: opts.scale, fits: true } : chooseScale(drawing.extents, opts.sheet, orientation);
  const scale = picked.scale;
  const bytes = renderPdf(drawing, size, scale, SHEET_MARGIN_MM, true);
  return { bytes: bytes.bytes, sheet: opts.sheet, orientation, scale, fits: bytes.fits };
}

/**
 * Write a drawing at the sheet size and scale it was built for (`drawing.page`
 * and `drawing.scale`), with no extra margin or border: the formal sheet
 * builders draw their own margin line. Falls back to the extents when the
 * drawing carries no page.
 */
export function writePdfExact(source: Drawing, opts: { black?: boolean } = {}): Uint8Array {
  // Layer colours are for CAD; a plan to read prints in black.
  const drawing = opts.black ? { ...source, layers: source.layers.map((l) => ({ ...l, color: 7 })) } : source;
  const ext = drawing.extents;
  const size = drawing.page
    ? { w: drawing.page.w, h: drawing.page.h }
    : { w: ((ext.max.x - ext.min.x) * 1000) / drawing.scale, h: ((ext.max.y - ext.min.y) * 1000) / drawing.scale };
  return renderPdf(drawing, size, drawing.scale, 0, false).bytes;
}

function renderPdf(drawing: Drawing, size: { w: number; h: number }, scale: number, margin: number, border: boolean): { bytes: Uint8Array; fits: boolean } {
  const ext = isEmptyExtents(drawing.extents) ? { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } } : drawing.extents;
  const wMm = ((ext.max.x - ext.min.x) * 1000) / scale, hMm = ((ext.max.y - ext.min.y) * 1000) / scale;
  const fits = wMm <= size.w - 2 * margin + 1e-9 && hMm <= size.h - 2 * margin + 1e-9;
  // Centre the drawing on the sheet.
  const ox = (size.w - wMm) / 2, oy = (size.h - hMm) / 2;
  const mapX = (x: number) => (ox + ((x - ext.min.x) * 1000) / scale) * MM_TO_PT;
  const mapY = (y: number) => (oy + ((y - ext.min.y) * 1000) / scale) * MM_TO_PT;
  const lenPt = (m: number) => ((m * 1000) / scale) * MM_TO_PT;

  const layers = new Map(drawing.layers.map((l) => [l.name, l]));
  const c: string[] = [];
  c.push(`${f(STROKE_PT)} w 1 J 1 j`);
  if (border) {
    // Sheet border inside the margin.
    c.push('0 0 0 RG [] 0 d');
    c.push(`${f(margin * MM_TO_PT)} ${f(margin * MM_TO_PT)} ${f((size.w - 2 * margin) * MM_TO_PT)} ${f((size.h - 2 * margin) * MM_TO_PT)} re S`);
  }

  const paint = (over?: number) => { for (const a of drawing.fills ?? []) {
    if (a.over !== over) continue;
    const rgb = [1, 3, 5].map((i) => f(parseInt(a.color.slice(i, i + 2), 16) / 255)).join(' ');
    c.push(`${rgb} rg ${[a.polygon.outer, ...(a.polygon.holes ?? [])].map((r) => `${r.map((p, i) => `${f(mapX(p.x))} ${f(mapY(p.y))} ${i ? 'l' : 'm'}`).join(' ')} h`).join(' ')} f*`);
  } };
  paint();
  const covers = new Set((drawing.fills ?? []).map((a) => a.over));

  let lastStyle = '';
  const style = (e: Entity) => {
    const l = layers.get(e.layer);
    const [r, g, b] = aciToRgb(l?.color ?? 7);
    const lt = l?.linetype ?? 'CONTINUOUS';
    const wt = l?.weight === undefined ? STROKE_PT : l.weight * MM_TO_PT;
    const key = `${r},${g},${b},${lt},${wt}`;
    if (key === lastStyle) return;
    lastStyle = key;
    const dash = DASH_MM[lt].map((v) => f(v * MM_TO_PT)).join(' ');
    c.push(`${f(wt)} w ${f(r / 255)} ${f(g / 255)} ${f(b / 255)} RG ${f(r / 255)} ${f(g / 255)} ${f(b / 255)} rg [${dash}] 0 d`);
  };

  for (const [i, e] of drawing.entities.entries()) {
    if (covers.has(i)) { paint(i); lastStyle = ''; }
    style(e);
    switch (e.kind) {
      case 'polyline': {
        if (e.points.length < 2) break;
        c.push(e.points.map((p, i) => `${f(mapX(p.x))} ${f(mapY(p.y))} ${i === 0 ? 'm' : 'l'}`).join(' ') + (e.closed ? ' h S' : ' S'));
        break;
      }
      case 'line':
        c.push(`${f(mapX(e.a.x))} ${f(mapY(e.a.y))} m ${f(mapX(e.b.x))} ${f(mapY(e.b.y))} l S`);
        break;
      case 'circle': {
        const cx = mapX(e.centre.x), cy = mapY(e.centre.y), r = lenPt(e.radius), k = r * KAPPA;
        c.push(
          `${f(cx + r)} ${f(cy)} m ` +
          `${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)} c ` +
          `${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} c ` +
          `${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} c ` +
          `${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} c h ${e.filled ? 'B' : 'S'}`,
        );
        break;
      }
      case 'text': {
        const fontPt = lenPt(e.height) / CAP_HEIGHT_RATIO;
        const w = textWidth(e.text, e.height);
        const shift = e.align === 'left' ? 0 : e.align === 'center' ? -w / 2 : -w;
        const a = (e.rotation * Math.PI) / 180;
        const cs = Math.cos(a), sn = Math.sin(a);
        const x = mapX(e.at.x + shift * cs), y = mapY(e.at.y + shift * sn);
        c.push(`BT /F1 ${f(fontPt)} Tf ${cs.toFixed(5)} ${sn.toFixed(5)} ${(-sn).toFixed(5)} ${cs.toFixed(5)} ${f(x)} ${f(y)} Tm (${pdfString(e.text)}) Tj ET`);
        break;
      }
    }
  }

  const stream = c.join('\n') + '\n';
  const pageW = size.w * MM_TO_PT, pageH = size.h * MM_TO_PT;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pageW)} ${f(pageH)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  // One character is one byte: every character written is in the Latin-1 range.
  let body = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i) & 0xff;
  return { bytes, fits };
}

export function writePdf(drawing: Drawing, opts: PdfOptions): Uint8Array {
  return planPdf(drawing, opts).bytes;
}
