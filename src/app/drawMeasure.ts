import { centroid, type Pt } from '../geometry/index.ts';
import { worldToScreen } from './draw.ts';
import { areaText, measureResult, metres, type MeasureSnap, type MeasureState } from './measure.ts';
import type { View } from './store.ts';

/** The measurement over the plan: its legs with their lengths, the area once closed, and the point the next click takes. */
export function drawMeasure(g: CanvasRenderingContext2D, m: MeasureState, aim: MeasureSnap | null, v: View, c: { ink: string; accent: string; bg: string }): void {
  const run = { points: aim ? [...m.points, aim.pt] : m.points, closed: m.closed };
  const at = run.points.map((p) => worldToScreen(p, v)), r = measureResult(run);
  g.save();
  g.strokeStyle = c.accent; g.fillStyle = c.accent; g.lineWidth = 2; g.lineJoin = 'round';
  if (at.length > 1) {
    g.beginPath(); at.forEach((p, i) => { if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); });
    if (m.closed) { g.closePath(); g.globalAlpha = 0.12; g.fill(); g.globalAlpha = 1; }
    g.stroke();
  }
  at.slice(0, m.points.length).forEach((p) => { g.beginPath(); g.arc(p.x, p.y, 3.5, 0, Math.PI * 2); g.fill(); });
  g.font = '700 11px "Space Mono", ui-monospace, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const tag = (text: string, x: number, y: number) => {
    const w = g.measureText(text).width + 8;
    g.fillStyle = c.bg; g.fillRect(x - w / 2, y - 8, w, 16);
    g.fillStyle = c.accent; g.fillText(text, x, y + 0.5);
  };
  const mid = r.area !== null ? worldToScreen(centroid(m.points as Pt[]), v) : null;
  r.lengths.forEach((l, i) => {
    const a = at[i]!, b = at[(i + 1) % at.length]!, d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 28) return;
    // Beside the leg, on the side that is up (or right of a steep one), so the line under it stays readable.
    let nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
    // Round an area, the outside.
    if (mid ? nx * ((a.x + b.x) / 2 - mid.x) + ny * ((a.y + b.y) / 2 - mid.y) < 0 : ny > 0 || (Math.abs(ny) < 1e-6 && nx < 0)) { nx = -nx; ny = -ny; }
    const text = metres(l), off = 6 + (Math.abs(nx) * (g.measureText(text).width + 8)) / 2 + Math.abs(ny) * 8;
    tag(text, (a.x + b.x) / 2 + nx * off, (a.y + b.y) / 2 + ny * off);
  });
  if (r.area !== null && mid) tag(areaText(r.area), mid.x, mid.y);
  if (aim) {
    const p = worldToScreen(aim.pt, v);
    g.strokeStyle = aim.kind === 'none' ? c.ink : c.accent; g.lineWidth = 1.5; g.beginPath();
    if (aim.kind === 'corner') g.rect(p.x - 5, p.y - 5, 10, 10);
    else if (aim.kind === 'square') { g.moveTo(p.x - 6, p.y - 6); g.lineTo(p.x - 6, p.y + 6); g.lineTo(p.x + 6, p.y + 6); g.moveTo(p.x - 6, p.y); g.lineTo(p.x, p.y); g.lineTo(p.x, p.y + 6); }
    else g.arc(p.x, p.y, 4, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}
