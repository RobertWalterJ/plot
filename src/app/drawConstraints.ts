import { constraintRegion } from '../survey/geom.ts';
import { KIND_LABEL, type ConstraintStatus, type SurveyConstraint } from '../survey/types.ts';
import { ringPath, worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours } from './theme.ts';

export interface ConstraintDrawOptions {
  /** Draw every constraint (the review overlay). Otherwise only the focused one. */
  all: boolean;
  focus: string | null;
}

/**
 * Survey constraints over the plan. Respected ones are red with a light fill,
 * ones that need documentation are dashed orange, ignored ones are a faint
 * dotted line. The focused constraint is heavier and carries its label.
 * Meant to be drawn only while reviewing or when one item is picked.
 */
export function drawConstraints(g: CanvasRenderingContext2D, constraints: readonly SurveyConstraint[], statusOf: (c: SurveyConstraint) => ConstraintStatus, v: View, o: ConstraintDrawOptions): void {
  const C = colours();
  g.save();
  g.lineJoin = 'round';
  let tag: { x: number; y: number; text: string } | null = null;
  for (const c of constraints) {
    const focused = c.id === o.focus;
    if (!c.geometry || (!o.all && !focused)) continue;
    const status = statusOf(c);
    const colour = status === 'respect' ? C.red : status === 'needsDocumentation' ? C.cut : C.faint;
    g.strokeStyle = colour;
    g.fillStyle = colour;
    g.lineWidth = focused ? 3.5 : 1.6;
    g.setLineDash(status === 'respect' ? [] : status === 'needsDocumentation' ? [7, 4] : [2, 4]);
    const region = constraintRegion(c.geometry);
    if (status !== 'ignore') {
      g.globalAlpha = focused ? 0.34 : 0.16;
      g.beginPath();
      for (const p of region) { ringPath(g, p.outer, v); for (const h of p.holes) ringPath(g, h, v); }
      g.fill('evenodd');
    }
    g.globalAlpha = status === 'ignore' && !focused ? 0.7 : 1;
    if (c.geometry.type === 'polygon') {
      g.beginPath();
      ringPath(g, c.geometry.polygon.outer, v);
      for (const h of c.geometry.polygon.holes) ringPath(g, h, v);
      g.stroke();
    } else {
      g.beginPath();
      c.geometry.points.forEach((p, i) => { const s = worldToScreen(p, v); if (i === 0) g.moveTo(s.x, s.y); else g.lineTo(s.x, s.y); });
      g.stroke();
    }
    if (focused) {
      const pts = c.geometry.type === 'polygon' ? c.geometry.polygon.outer : c.geometry.points;
      const mid = worldToScreen(pts[Math.floor(pts.length / 2)]!, v);
      tag = { x: mid.x, y: mid.y, text: `${KIND_LABEL[c.kind]}${c.source.instrument ? `, ${c.source.instrument}` : ''}` };
    }
  }
  g.setLineDash([]);
  g.globalAlpha = 1;
  if (tag) {
    g.font = '600 11px "Space Mono", monospace';
    const w = g.measureText(tag.text).width + 12;
    g.fillStyle = C.bg;
    g.strokeStyle = C.ink;
    g.lineWidth = 1;
    g.fillRect(tag.x + 8, tag.y - 22, w, 20);
    g.strokeRect(tag.x + 8, tag.y - 22, w, 20);
    g.fillStyle = C.ink;
    g.textBaseline = 'middle';
    g.fillText(tag.text, tag.x + 14, tag.y - 12);
  }
  g.restore();
}
