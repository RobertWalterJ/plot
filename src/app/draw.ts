import type { Polygon, Pt, Ring } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import { DEFAULTS } from './defaults.ts';
import { lengthM } from './edges.ts';
import { gridStepFor } from './snap.ts';
import type { View } from './store.ts';
import { colours } from './theme.ts';

export const MONO = '"Space Mono", ui-monospace, monospace';
export const monoFont = (px: number, weight = 400) => `${weight} ${px}px ${MONO}`;

/** #rgb written out as #rrggbb: the build shortens colours such as #ffffff. */
const long = (c: string) => c.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');

/** Mix two #rrggbb or #rgb colours (t = 0 gives a, 1 gives b). Other colour formats come back unchanged. */
export function mixHex(a0: string, b0: string, t: number): string {
  const a = long(a0), b = long(b0);
  const m = /^#([0-9a-f]{6})$/i;
  if (!m.test(a) || !m.test(b)) return a;
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (sh: number) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return `#${[16, 8, 0].map((sh) => ch(sh).toString(16).padStart(2, '0')).join('')}`;
}

/** Fill polygons at a given opacity. */
export function fillAlpha(g: CanvasRenderingContext2D, polys: readonly Polygon[], v: View, colour: string, alpha: number) {
  const prev = g.globalAlpha;
  g.globalAlpha = prev * alpha;
  fillPolys(g, polys, v, colour);
  g.globalAlpha = prev;
}

/** Text in ink with a 3 px halo in the surface colour, so it reads over any fill. */
export function labelBox(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, bg: string) {
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = bg;
  g.strokeText(text, x, y);
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

export const worldToScreen = (p: Pt, v: View): Pt => ({ x: v.ox + p.x * v.scale, y: v.oy - p.y * v.scale });
export const screenToWorld = (p: Pt, v: View): Pt => ({ x: (p.x - v.ox) / v.scale, y: (v.oy - p.y) / v.scale });

const patterns = new Map<string, CanvasPattern>();
/** Diagonal hatch in a colour over a transparent ground; `cross` adds the other diagonal. `alpha` fades the lines. */
export function hatchPattern(g: CanvasRenderingContext2D, colour: string, ground?: string, o: { cross?: boolean; alpha?: number } = {}): CanvasPattern | string {
  const key = `${colour}|${ground ?? ''}|${o.cross ? 'x' : ''}|${o.alpha ?? 1}`;
  const hit = patterns.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const h = c.getContext('2d')!;
  if (ground) { h.fillStyle = ground; h.fillRect(0, 0, 8, 8); }
  h.globalAlpha = o.alpha ?? 1;
  h.strokeStyle = colour;
  h.lineWidth = 1.2;
  h.beginPath();
  h.moveTo(-2, 10); h.lineTo(10, -2);
  h.moveTo(-2, 2); h.lineTo(2, -2);
  h.moveTo(6, 10); h.lineTo(10, 6);
  if (o.cross) {
    h.moveTo(-2, -2); h.lineTo(10, 10);
    h.moveTo(6, -2); h.lineTo(10, 2);
    h.moveTo(-2, 6); h.lineTo(2, 10);
  }
  h.stroke();
  const p = g.createPattern(c, 'repeat');
  if (p) patterns.set(key, p);
  return p ?? colour;
}
export const resetPatterns = () => patterns.clear();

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


/** Stalls, aisles, islands and landscape of one parking layout. Stalls in `violatedIds` get the relief cross-hatch. */
export function drawLayout(g: CanvasRenderingContext2D, L: ParkingLayout, v: View, violatedIds: Set<string>, selectedStall?: string) {
  const C = colours();
  const prev = g.globalAlpha;
  g.globalAlpha = prev * 0.55;
  fillPolys(g, L.landscape, v, C.open);
  g.globalAlpha = prev;
  fillPolys(g, L.aisles, v, C.road);
  fillPolys(g, L.accessAisles, v, hatchPattern(g, C.outline, C.access));
  fillPolys(g, L.islands, v, C.open);

  g.lineWidth = Math.max(0.5, Math.min(1.1, v.scale * 0.07));
  g.strokeStyle = C.outline;
  for (const st of L.stalls) {
    g.beginPath();
    ringPath(g, st.ring, v);
    g.fillStyle = st.kind === 'standard' ? C.bg : C.access;
    g.fill();
    g.stroke();
  }
  // Relief: cross-hatch in ink and a heavier outline. Red stays for focus and selection.
  if (violatedIds.size) {
    for (const st of L.stalls) {
      if (!violatedIds.has(st.id)) continue;
      g.beginPath();
      ringPath(g, st.ring, v);
      g.fillStyle = hatchPattern(g, C.ink, undefined, { cross: true, alpha: 0.5 });
      g.fill();
      g.lineWidth = 1.8;
      g.strokeStyle = C.ink;
      g.stroke();
    }
  }
  const sel = selectedStall ? L.stalls.find((x) => x.id === selectedStall) : undefined;
  if (sel) {
    g.beginPath();
    ringPath(g, sel.ring, v);
    g.lineWidth = 2.5;
    g.strokeStyle = C.red;
    g.stroke();
  }
  if (v.scale >= DEFAULTS.labelScale) {
    g.font = monoFont(Math.min(13, v.scale * 1.05), 700);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = C.ink;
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
  selectedStall?: string;
  /** Draw the site fill see-through and skip the grid: a basemap is under the drawing. */
  underMap?: boolean;
  /** Street centrelines (world metres) that edge labels keep clear of. */
  avoid?: readonly (readonly Pt[])[];
  showEdgeLabels: boolean;
  /** Which boundary edges get a length label (all of them when absent). */
  edgeLabelFilter?: (edge: number) => boolean;
  /** Drawn after the layout and before the boundary outline (subdivision scene). */
  overlay?: (g: CanvasRenderingContext2D) => void;
}

/** Draw the grid, the site, the layout and edge lengths in screen space. */
export function drawScene(s: SceneInput) {
  const { g, w, h, view: v } = s;
  const C = colours();
  // Grid
  const step = gridStepFor(v.scale, DEFAULTS.gridTargetPx);
  const x0 = Math.floor((0 - v.ox) / v.scale / step) * step;
  const x1 = Math.ceil((w - v.ox) / v.scale / step) * step;
  const y1 = Math.ceil(v.oy / v.scale / step) * step;
  const y0 = Math.floor((v.oy - h) / v.scale / step) * step;
  g.lineWidth = 1;
  g.beginPath();
  g.strokeStyle = C.grid;
  if (!s.underMap) {
    for (let x = x0; x <= x1; x += step) {
      const sx = Math.round(v.ox + x * v.scale) + 0.5;
      g.moveTo(sx, 0); g.lineTo(sx, h);
    }
    for (let y = y0; y <= y1; y += step) {
      const sy = Math.round(v.oy - y * v.scale) + 0.5;
      g.moveTo(0, sy); g.lineTo(w, sy);
    }
    g.stroke();
  }

  if (s.ring.length >= 3) {
    g.beginPath();
    ringPath(g, s.ring, v);
    g.fillStyle = C.block;
    g.globalAlpha = s.underMap ? 0.55 : 1;
    g.fill();
    g.globalAlpha = 1;
  }

  if (s.layout) drawLayout(g, s.layout, v, s.violatedIds, s.selectedStall);
  s.overlay?.(g);

  if (s.ring.length >= 2) {
    g.beginPath();
    ringPath(g, s.ring, v);
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.strokeStyle = C.ink;
    g.stroke();
  }

  if (s.showEdgeLabels && s.ring.length >= 3) drawEdgeLabels(g, s.ring, v, s.avoid ?? [], s.edgeLabelFilter);
}

/** Distance in pixels from a point to a segment. */
function distToSegPx(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Edge lengths, set outside the boundary and clear of street centrelines.
 * Each label tries a few places along its edge and takes the first that is
 * at least `CLEAR_PX` from every street; it never sits on a line.
 */
export function drawEdgeLabels(g: CanvasRenderingContext2D, ring: Ring, v: View, avoid: readonly (readonly Pt[])[], only?: (edge: number) => boolean) {
  const C = colours();
  const area = ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]!; return sum + (p.x * q.y - q.x * p.y); }, 0);
  const sign = area >= 0 ? 1 : -1; // counter-clockwise rings (in world, y up) have their outside on the right of each edge; on screen that is (-dy, dx)
  const OUT_PX = 15, CLEAR_PX = 30;
  g.font = monoFont(11);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const streets: [Pt, Pt][] = [];
  for (const line of avoid) for (let i = 0; i + 1 < line.length; i++) streets.push([worldToScreen(line[i]!, v), worldToScreen(line[i + 1]!, v)]);
  ring.forEach((a, i) => {
    if (only && !only(i)) return;
    const b = ring[(i + 1) % ring.length]!;
    const sa = worldToScreen(a, v), sb = worldToScreen(b, v);
    const len = Math.hypot(sb.x - sa.x, sb.y - sa.y);
    if (len < (only ? 40 : 70)) return;
    // Outward normal in screen space.
    const nx = (-(sb.y - sa.y) / len) * sign, ny = ((sb.x - sa.x) / len) * sign;
    const text = `${lengthM(a, b).toFixed(1)} m`;
    // Far enough out that the text box, not just its centre, clears the line.
    const off = OUT_PX - 7 + (g.measureText(text).width / 2) * Math.abs(nx) + 7 * Math.abs(ny);
    for (const t of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const p = { x: sa.x + (sb.x - sa.x) * t + nx * off, y: sa.y + (sb.y - sa.y) * t + ny * off };
      if (streets.some(([x, y]) => distToSegPx(p, x, y) < CLEAR_PX)) continue;
      labelBox(g, text, p.x, p.y, C.ink, C.bg);
      return;
    }
  });
}

/** A faint dashed example site with a label, shown before there is a site, so the empty canvas says what it is for. */
export function drawGhostSite(g: CanvasRenderingContext2D, ring: Ring, v: View) {
  const C = colours();
  g.save();
  g.beginPath();
  ringPath(g, ring, v);
  g.globalAlpha = 0.5;
  g.fillStyle = C.block;
  g.fill();
  g.setLineDash([6, 5]);
  g.lineWidth = 1.5;
  g.strokeStyle = C.faint;
  g.stroke();
  g.setLineDash([]);
  g.globalAlpha = 1;
  const c = ring.reduce((a, p) => ({ x: a.x + p.x / ring.length, y: a.y + p.y / ring.length }), { x: 0, y: 0 });
  const sc = worldToScreen(c, v);
  g.font = monoFont(11);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = C.faint;
  g.fillText('EXAMPLE SITE', sc.x, sc.y);
  g.restore();
}
