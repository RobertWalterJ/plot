/**
 * Rear lanes on the plan sheets (SPEC 7.5): the lane's limits, its centreline, and a label with its width. A lane is public
 * right-of-way, so it is drawn as the streets are and counts with them. Pure.
 */
import { lineLength, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import { placeAlong } from './cogo.ts';
import type { Sheet } from './sheet.ts';

export interface PlanLane { id: string; centreline: readonly Pt[]; polygon: readonly Polygon[]; width: number }

const metres = (v: number) => `${Number(v.toFixed(2))} m`;

export function drawLanes(s: Sheet, lanes: readonly PlanLane[] | undefined, height: number): void {
  for (const l of lanes ?? []) {
    for (const p of l.polygon) s.polygon('roadRow', p);
    s.poly('roadCentre', [...l.centreline], false);
    const c = l.centreline, long = c.slice(1).reduce((k, p, i) => (Math.hypot(p.x - c[i]!.x, p.y - c[i]!.y) > Math.hypot(c[k + 1]!.x - c[k]!.x, c[k + 1]!.y - c[k]!.y) ? i : k), 0);
    // Set between the centreline and the lane's edge, so it never runs onto a lot.
    const h = Math.min(height, l.width * 0.3), at = placeAlong(c[long]!, c[long + 1]!, { side: 'above', gap: (l.width / 2 - h) / 2, height: h, t: 0.5 });
    s.text('roadLabels', at.at, `LANE (${metres(l.width)})`, h, { rotation: at.rotation, align: 'center' });
  }
}

/** The land use row for the lanes: how many, how wide and how long, and their area. */
export function laneRow(lanes: readonly PlanLane[] | undefined): { label: string; count: number; area: number; length: number } | null {
  if (!lanes?.length) return null;
  const widths = [...new Set(lanes.map((l) => metres(l.width)))].join(', '), length = lanes.reduce((t, l) => t + lineLength(l.centreline), 0);
  return { label: `Lanes (${widths} wide, ${Math.round(length)} m long)`, count: lanes.length, length, area: lanes.reduce((t, l) => t + l.polygon.reduce((a, p) => a + polygonArea(p), 0), 0) };
}
