/** Natural hazards and heritage over the plan: the mapped features, the line to stay behind, and quiet lines round the permit and study areas. */
import type { Polygon, Pt } from '../geometry/index.ts';
import type { HazardKind, HazardPlan } from '../principles/naturalHazards.ts';
import { worldToScreen } from './draw.ts';
import type { View } from './store.ts';

export const HAZARD_PAINT: Record<HazardKind, string> = { floodplain: '#2f7fb8', bank: '#8a5a2b', slope: '#b07a3c', watercourse: '#1f6fb0', drain: '#2a8f8f', wetland: '#4f9a86', wetlandSignificant: '#2f7a66', woodland: '#4d8a4d', habitat: '#7a9a2f', regulated: '#a03a9a', wellhead: '#6a6ad0' };
export const LINES = { keep: '#2e6b2e', permit: HAZARD_PAINT.regulated, study: '#8a9a3a' } as const;

export function drawHazards(g: CanvasRenderingContext2D, p: HazardPlan, v: View): void {
  const path = (l: readonly Pt[], close: boolean) => { l.forEach((q, i) => { const s = worldToScreen(q, v); if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); }); if (close) g.closePath(); };
  const area = (ps: readonly Polygon[]) => { g.beginPath(); for (const q of ps) { path(q.outer, true); for (const h of q.holes) path(h, true); } };
  g.save(); g.lineJoin = 'round';
  for (const { feature: f } of p.items) {
    if (f.kind === 'wellhead') continue;
    g.globalAlpha = f.off ? 0.35 : 1; g.strokeStyle = g.fillStyle = HAZARD_PAINT[f.kind]; g.setLineDash(f.off ? [2, 4] : []);
    g.beginPath(); path(f.ring ?? f.line!, !!f.ring);
    if (f.ring && f.kind !== 'regulated') { g.globalAlpha *= 0.18; g.fill('evenodd'); g.globalAlpha = f.off ? 0.35 : 0.9; g.lineWidth = 1; g.stroke(); } else if (f.line) { g.lineWidth = 2; g.stroke(); }
  }
  g.globalAlpha = 1;
  g.setLineDash([2, 5]); g.lineWidth = 1; g.strokeStyle = LINES.study; area(p.study); g.stroke();
  g.setLineDash([8, 3, 2, 3]); g.lineWidth = 1.2; g.strokeStyle = LINES.permit; area(p.permit); g.stroke();
  g.setLineDash([]); g.lineWidth = 2; g.strokeStyle = LINES.keep; area(p.keep); g.stroke();
  g.restore();
}
