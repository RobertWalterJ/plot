/**
 * The plain form of a formal plan: the drawing by itself, with one line under
 * it for the scale, north and what the plan is not. No frame, title block,
 * tables or certificates. The full sheet stays available as an option.
 */
import type { Drawing } from './drawing.ts';
import { TEXT_MM, Sheet, addNorthArrow, addScaleBar } from './sheet.ts';
import { wrap, type Legend } from './sheetKit.ts';
import { styledLayers, type SheetStyle } from './styles.ts';

/** Paper spacing round a plain plan (mm). Drafting choices, not standards. */
export const PLAIN = { marginMm: 10, stripMm: 16, minWidthMm: 160, arrowMm: 10 } as const;

/** Close a sheet that has only its body drawn: the strip under it, the page and `plan`, the part the canvas shows. */
export function finishPlain(s: Sheet, note: string, more: readonly string[] = []): { drawing: Drawing; sheetMm: { w: number; h: number } } {
  const d = s.drawing, body = { min: { ...d.extents.min }, max: { ...d.extents.max } };
  d.plan = { entities: d.entities.length, extents: body };
  const mm = (v: number) => s.mm(v), th = mm(TEXT_MM.small);
  const width = Math.max(body.max.x - body.min.x, mm(PLAIN.minWidthMm)), x0 = (body.min.x + body.max.x - width) / 2;
  const top = body.min.y - mm(PLAIN.stripMm);
  addScaleBar(s, { x: x0 + mm(2), y: top }, 50);
  addNorthArrow(s, { x: x0 + width - mm(PLAIN.arrowMm), y: top }, PLAIN.arrowMm);
  const left = x0 + mm(64), room = width - mm(64 + 2 * PLAIN.arrowMm);
  const lines = [note, ...more].flatMap((t) => wrap(t, room, th));
  lines.forEach((t, i) => s.text('notes', { x: left, y: top - th * 1.7 * i }, t, th));
  const foot = Math.min(top - mm(8), top - th * 1.7 * lines.length), m = mm(PLAIN.marginMm);
  d.extents = { min: { x: x0 - m, y: foot - m }, max: { x: x0 + width + m, y: body.max.y + m } };
  const sheetMm = { w: ((d.extents.max.x - d.extents.min.x) * 1000) / s.scale, h: ((d.extents.max.y - d.extents.min.y) * 1000) / s.scale };
  d.page = { ...sheetMm, margin: PLAIN.marginMm };
  return { drawing: d, sheetMm };
}

/** A legend as a drawing of its own, for a panel beside the plan. */
export function legendDrawing(key: Legend, style: SheetStyle): Drawing {
  const s = new Sheet(500, styledLayers(style));
  key.draw(s, style, { x: 0, y: 0 }, 80, '');
  const d = s.drawing;
  d.entities = d.entities.slice(1, -1); // without the heading and the box round it
  const top = Math.max(...d.entities.map((e) => (e.kind === 'text' ? e.at.y + e.height : -Infinity))) + s.mm(3);
  d.extents = { min: d.extents.min, max: { x: s.mm(100), y: top } };
  d.page = { w: 100, h: ((top - d.extents.min.y) * 1000) / s.scale, margin: 0 };
  return d;
}

/** The plan alone, for the screen, where Plot shows its own scale bar and controls. The whole sheet when it has no plain form. */
export const planOnly = (d: Drawing): Drawing => (d.plan ? { ...d, entities: d.entities.slice(0, d.plan.entities), extents: d.plan.extents } : d);
