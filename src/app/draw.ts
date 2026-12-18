import type { Polygon, Pt, Ring } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import { DEFAULTS } from './defaults.ts';
import { lengthM } from './edges.ts';
import { gridStepFor } from './snap.ts';
import type { View } from './store.ts';

export const COLOURS = {
  boundary: '#111111',
  site: '#fbfbf8',
  aisle: '#a3a8ae',
  stallFill: '#ffffff',
  stallLine: '#2e3338',
  accessible: '#2f7be5',
  accessAisle: '#cfe2fb',
  accessAisleLine: '#2f7be5',
  landscape: '#cfe8c4',
  island: '#6fb36a',
  violation: '#e5484d',
  grid: '#e4e6e8',
  gridAxis: '#c3c7cb',
  label: '#444a50',
};

export const worldToScreen = (p: Pt, v: View): Pt => ({ x: v.ox + p.x * v.scale, y: v.oy - p.y * v.scale });
export const screenToWorld = (p: Pt, v: View): Pt => ({ x: (p.x - v.ox) / v.scale, y: (v.oy - p.y) / v.scale });

let hatch: CanvasPattern | null = null;
function hatchPattern(g: CanvasRenderingContext2D): CanvasPattern | string {
  if (hatch) return hatch;
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const h = c.getContext('2d')!;
  h.fillStyle = COLOURS.accessAisle;
  h.fillRect(0, 0, 8, 8);
  h.strokeStyle = COLOURS.accessAisleLine;
  h.lineWidth = 1;
  h.beginPath();
  h.moveTo(-2, 10); h.lineTo(10, -2);
  h.moveTo(-2, 2); h.lineTo(2, -2);
  h.moveTo(6, 10); h.lineTo(10, 6);
  h.stroke();
  hatch = g.createPattern(c, 'repeat');
  return hatch ?? COLOURS.accessAisle;
}

export function ringPath(g: CanvasRenderingContext2D, r: Ring, v: View) {
  r.forEach((p, i) => {
    const s = worldToScreen(p, v);
    if (i === 0) g.moveTo(s.x, s.y); else g.lineTo(s.x, s.y);
  });
  g.closePath();
}

export function fillPolys(g: CanvasRenderingContext2D, polys: readonly Polygon[], v: View, fill: string | CanvasPattern) {
  if (polys.length === 0) return;
  g.beginPath();
  for (const p of polys) {
    ringPath(g, p.outer, v);
    for (const h of p.holes) ringPath(g, h, v);
  }
  g.fillStyle = fill;
  g.fill('evenodd');
}


/** Stalls, aisles, islands and landscape of one parking layout. */
export function drawLayout(g: CanvasRenderingContext2D, L: ParkingLayout, v: View, violatedIds: Set<string>) {
  fillPolys(g, L.landscape, v, COLOURS.landscape);
  fillPolys(g, L.aisles, v, COLOURS.aisle);
  fillPolys(g, L.accessAisles, v, hatchPattern(g));
  fillPolys(g, L.islands, v, COLOURS.island);

  const lineW = Math.max(0.5, Math.min(1.2, v.scale * 0.08));
  g.lineWidth = lineW;
  g.strokeStyle = COLOURS.stallLine;
  for (const st of L.stalls) {
    g.beginPath();
    ringPath(g, st.ring, v);
    g.fillStyle = violatedIds.has(st.id) ? COLOURS.violation : st.kind === 'standard' ? COLOURS.stallFill : COLOURS.accessible;
    g.fill();
    g.stroke();
  }
  if (v.scale >= DEFAULTS.labelScale) {
    g.font = `600 ${Math.min(14, v.scale * 1.1)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    for (const st of L.stalls) {
      if (st.kind === 'standard') continue;
      const c = st.ring.reduce((a, p) => ({ x: a.x + p.x / st.ring.length, y: a.y + p.y / st.ring.length }), { x: 0, y: 0 });
      const sc = worldToScreen(c, v);
      g.fillText(st.kind === 'accessible-a' ? 'A' : 'B', sc.x, sc.y);
    }
  }
}

export interface SceneInput {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
  view: View;
  gridOn: boolean;
  ring: Ring;
  layout: ParkingLayout | null;
  violatedIds: Set<string>;
  showEdgeLabels: boolean;
  /** Drawn after the layout and before the boundary outline (subdivision scene). */
  overlay?: (g: CanvasRenderingContext2D) => void;
}

/** Draw the grid, the site, the layout and edge lengths in screen space. */
export function drawScene(s: SceneInput) {
  const { g, w, h, view: v } = s;
  // Grid
  const step = gridStepFor(v.scale, DEFAULTS.gridTargetPx);
  const x0 = Math.floor((0 - v.ox) / v.scale / step) * step;
  const x1 = Math.ceil((w - v.ox) / v.scale / step) * step;
  const y1 = Math.ceil(v.oy / v.scale / step) * step;
  const y0 = Math.floor((v.oy - h) / v.scale / step) * step;
  g.lineWidth = 1;
  g.beginPath();
  g.strokeStyle = COLOURS.grid;
  for (let x = x0; x <= x1; x += step) {
    const sx = Math.round(v.ox + x * v.scale) + 0.5;
    g.moveTo(sx, 0); g.lineTo(sx, h);
  }
  for (let y = y0; y <= y1; y += step) {
    const sy = Math.round(v.oy - y * v.scale) + 0.5;
    g.moveTo(0, sy); g.lineTo(w, sy);
  }
  g.stroke();

  if (s.ring.length >= 3) {
    g.beginPath();
    ringPath(g, s.ring, v);
    g.fillStyle = COLOURS.site;
    g.fill();
  }

  if (s.layout) drawLayout(g, s.layout, v, s.violatedIds);
  s.overlay?.(g);

  if (s.ring.length >= 2) {
    g.beginPath();
    ringPath(g, s.ring, v);
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.strokeStyle = COLOURS.boundary;
    g.stroke();
  }

  if (s.showEdgeLabels && s.ring.length >= 3) {
    g.font = '11px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    s.ring.forEach((a, i) => {
      const b = s.ring[(i + 1) % s.ring.length]!;
      const sa = worldToScreen(a, v), sb = worldToScreen(b, v);
      if (Math.hypot(sb.x - sa.x, sb.y - sa.y) < 60) return;
      const m = { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 };
      const t = `${lengthM(a, b).toFixed(1)} m`;
      const tw = g.measureText(t).width + 8;
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillRect(m.x - tw / 2, m.y - 8, tw, 16);
      g.fillStyle = COLOURS.label;
      g.fillText(t, m.x, m.y);
    });
  }
}
