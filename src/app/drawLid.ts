/** Low impact development on the canvas (SPEC 19.7): sized features to scale, unsized ones as a dashed ring, and suggested places as lettered dashed discs. */
import type { Pt } from '../geometry/index.ts';
import { lidRing, type LidItem, type LidPlace } from '../stormwater/lid.ts';
import { monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';

/** The letter a suggested place goes by, on the plan and in the list. */
export const placeLetter = (i: number): string => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');

export function drawLid(g: CanvasRenderingContext2D, items: readonly LidItem[], places: readonly LidPlace[], v: View, c: { ink: string; bg: string; water: string }): void {
  g.save();
  g.font = monoFont(10, 700); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 1.5;
  const tag = (q: Pt, t: string) => { const w = g.measureText(t).width + 6; g.fillStyle = c.bg; g.fillRect(q.x - w / 2, q.y - 7, w, 14); g.fillStyle = c.ink; g.fillText(t, q.x, q.y + 0.5); };
  items.forEach((f, i) => {
    if (!f.at) return;
    const ring = lidRing(f), q = worldToScreen(f.at, v);
    g.strokeStyle = c.water; g.fillStyle = c.water;
    if (ring) {
      g.beginPath();
      ring.forEach((p, k) => { const a = worldToScreen(p, v); if (k) g.lineTo(a.x, a.y); else g.moveTo(a.x, a.y); });
      g.closePath(); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1; g.stroke();
      tag({ x: q.x, y: q.y - 14 }, `LID ${i + 1}`);
    } else {
      g.setLineDash([3, 2]); g.beginPath(); g.arc(q.x, q.y, 9, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      tag({ x: q.x, y: q.y - 18 }, `LID ${i + 1}`);
    }
  });
  places.forEach((p, i) => {
    const q = worldToScreen(p.at, v);
    g.beginPath(); g.arc(q.x, q.y, 9, 0, Math.PI * 2); g.setLineDash([3, 2]); g.fillStyle = c.bg; g.strokeStyle = c.water; g.fill(); g.stroke(); g.setLineDash([]);
    g.fillStyle = c.ink; g.fillText(placeLetter(i), q.x, q.y + 0.5);
  });
  g.restore();
}
