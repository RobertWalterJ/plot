/** The real surroundings, quiet and under the plan: open land, streets with their names, buildings as footprints, transit stops. */
import type { Pt } from '../geometry/index.ts';
import type { StreetKind, Surroundings } from '../geo/surroundings.ts';
import { monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours } from './theme.ts';

/** Drawn pavement width by class (m). OpenStreetMap gives a centreline, so this is a symbol. */
const WIDE: Record<StreetKind, number> = { arterial: 14, collector: 10, local: 8, lane: 5, path: 1.5 };
const LAND = { water: '#7fc4c9', park: '#7dbb8c', wood: '#5f9f70', school: '#7fb0dd', wetland: '#8fb8a0' } as const;

export function drawSurroundings(g: CanvasRenderingContext2D, s: Surroundings, v: View, overMap: boolean): void {
  const C = colours(), trace = (l: readonly Pt[], close: boolean) => { g.beginPath(); l.forEach((p, i) => { const q = worldToScreen(p, v); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (close) g.closePath(); };
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.globalAlpha = 0.3;
  for (const a of s.areas) { trace(a.ring, true); g.fillStyle = LAND[a.kind]; g.fill(); }
  g.globalAlpha = 0.9; g.strokeStyle = LAND.water; g.lineWidth = Math.max(1.5, 3 * v.scale);
  for (const r of s.streams) { trace(r.points, false); g.stroke(); }
  // Over an air photo the pavement is already there to see.
  g.globalAlpha = overMap ? 0.25 : 1;
  for (const [grow, paint] of [[2, C.faint], [0, C.bg]] as const) for (const r of s.streets) {
    if (r.kind === 'path') continue;
    trace(r.points, false); g.strokeStyle = paint; g.lineWidth = Math.max(1, WIDE[r.kind] * v.scale) + grow; g.stroke();
  }
  g.globalAlpha = 0.6; g.setLineDash([4, 3]); g.strokeStyle = C.faint; g.lineWidth = 1;
  for (const r of s.streets) if (r.kind === 'path') { trace(r.points, false); g.stroke(); }
  g.setLineDash([]);
  for (const b of s.buildings) {
    trace(b.ring, true);
    g.globalAlpha = b.use === 'house' ? 0.22 : 0.38; g.fillStyle = C.ink; g.fill();
    g.globalAlpha = 0.55; g.strokeStyle = C.ink; g.lineWidth = 0.75; g.stroke();
  }
  // Each street is named once, on its longest straight part, where the name fits.
  g.globalAlpha = 1; g.font = monoFont(10); g.textAlign = 'center'; g.textBaseline = 'middle';
  const best = new Map<string, { a: Pt; b: Pt; l: number }>();
  for (const r of s.streets) if (r.name && r.kind !== 'path') for (let i = 0; i + 1 < r.points.length; i++) { const a = worldToScreen(r.points[i]!, v), b = worldToScreen(r.points[i + 1]!, v), l = Math.hypot(b.x - a.x, b.y - a.y); if (l > (best.get(r.name)?.l ?? 0)) best.set(r.name, { a, b, l }); }
  for (const [name, { a, b, l }] of best) {
    if (g.measureText(name).width > l) continue;
    let t = Math.atan2(b.y - a.y, b.x - a.x); if (t > Math.PI / 2) t -= Math.PI; if (t <= -Math.PI / 2) t += Math.PI;
    g.save(); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2); g.rotate(t); g.lineWidth = 3; g.strokeStyle = C.bg; g.fillStyle = C.ink; g.strokeText(name, 0, 0); g.fillText(name, 0, 0); g.restore();
  }
  for (const p of s.places) {
    if (p.kind !== 'stop') continue;
    const q = worldToScreen(p.at, v); g.beginPath(); g.arc(q.x, q.y, 5, 0, Math.PI * 2); g.fillStyle = C.ink; g.fill(); g.fillStyle = C.bg; g.font = monoFont(7); g.fillText('T', q.x, q.y + 0.5);
  }
  g.restore();
}
