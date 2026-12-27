/**
 * Canvas drawing for access points (SPEC 4.4) and the selected lot's line roles (SPEC 4.5).
 * Confirmed points are filled, numbered discs; suggestions are hollow, dashed and marked "?".
 */
import type { Pt } from '../geometry/index.ts';
import type { LotLine, LotLineRole } from '../generators/lots/index.ts';
import type { AccessSuggestion, SiteAccess } from './access.ts';
import { monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';

export const LINE_ROLE_LABEL: Record<LotLineRole, string> = {
  front: 'Front', secondFront: 'Second front', exteriorSide: 'Exterior side', interiorSide: 'Interior side', rear: 'Rear',
};
export const LINE_ROLE_SHORT: Record<LotLineRole, string> = { front: 'F', secondFront: 'F2', exteriorSide: 'ES', interiorSide: 'IS', rear: 'R' };

interface Ink { ink: string; accent: string; bg: string }

/** The plan label at a future connection's stub. */
export const FUTURE_CONNECTION_LABEL = 'FUTURE CONNECTION';

export function drawAccessPoints(g: CanvasRenderingContext2D, points: readonly SiteAccess[], suggestions: readonly AccessSuggestion[], v: View, c: Ink): void {
  g.save();
  const mark = (at: Pt, filled: boolean, label: string, solid = filled) => {
    const q = worldToScreen(at, v);
    g.beginPath();
    g.arc(q.x, q.y, 7, 0, Math.PI * 2);
    g.setLineDash(solid ? [] : [3, 2]);
    g.lineWidth = 2;
    g.fillStyle = filled ? c.accent : c.bg;
    g.strokeStyle = filled ? c.ink : c.accent;
    g.fill();
    g.stroke();
    g.setLineDash([]);
    g.font = monoFont(10, 700);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = filled ? c.bg : c.accent;
    g.fillText(label, q.x, q.y + 0.5);
  };
  // Filled once the road authority has agreed, an outline until then, and struck through where it has refused.
  points.forEach((p, i) => {
    mark(p.at, p.approval === 'approved', String(i + 1), true);
    if (p.approval !== 'refused') return;
    const q = worldToScreen(p.at, v);
    g.beginPath(); g.moveTo(q.x - 9, q.y + 9); g.lineTo(q.x + 9, q.y - 9); g.lineWidth = 2; g.strokeStyle = c.ink; g.stroke();
  });
  // A future connection is labelled on the plan where its stub meets the boundary (SPEC 4.4).
  for (const p of points.filter((x) => x.movement === 'future-connection' && x.approval !== 'refused')) {
    const q = worldToScreen(p.at, v);
    g.font = monoFont(10, 700);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = c.bg;
    g.strokeText(FUTURE_CONNECTION_LABEL, q.x + 11, q.y);
    g.fillStyle = c.ink;
    g.fillText(FUTURE_CONNECTION_LABEL, q.x + 11, q.y);
  }
  suggestions.forEach((s) => mark(s.at, false, '?'));
  g.restore();
}

/** The role of each line of the selected lot, at the line's middle. */
export function drawLotLineRoles(g: CanvasRenderingContext2D, lines: readonly LotLine[], v: View, c: Omit<Ink, 'accent'>): void {
  g.save();
  g.font = monoFont(10, 700);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of lines) {
    const q = worldToScreen({ x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }, v);
    const t = LINE_ROLE_SHORT[l.role] + (l.role !== l.auto ? '*' : '');
    const w = g.measureText(t).width + 6;
    g.fillStyle = c.bg;
    g.fillRect(q.x - w / 2, q.y - 7, w, 14);
    g.fillStyle = c.ink;
    g.fillText(t, q.x, q.y + 0.5);
  }
  g.restore();
}
