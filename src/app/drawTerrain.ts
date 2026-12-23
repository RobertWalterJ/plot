/**
 * The Terrain view on the canvas: hillshade or slope bands, contours with
 * labels, flow paths and ponding spots. Drawn over the plan with low opacity
 * and halos so the plan stays legible. Canvas 2D only; no React.
 */
import { SLOPE_BREAKS, type Grid } from '../terrain/index.ts';
import type { TerrainResult } from './gradeRun.ts';
import { labelBox, monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours, type Colours } from './theme.ts';
import type { TerrainView } from './uiStore.ts';

/**
 * Slope classes (rise over run) for the shaded bands. These are display
 * classes chosen to separate flat, gentle, moderate and steep ground
 * (plot-design-defaults/terrain.json); they are not planning standards. Grading checks come from the rulesets.
 */
export const SLOPE_CLASSES = SLOPE_BREAKS;
export const SLOPE_LABELS: readonly string[] = [...SLOPE_BREAKS, null].map((b, i) => { const lo = Math.round((SLOPE_BREAKS[i - 1] ?? 0) * 100); return b === null ? `Over ${lo}%` : `${lo} to ${Math.round(b * 100)}%`; });

export const slopeClass = (s: number): number => { let k = 0; while (k < SLOPE_CLASSES.length && s >= SLOPE_CLASSES[k]!) k++; return k; };

const rgb = (hex: string): [number, number, number] => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const canvases = new WeakMap<object, Map<string, HTMLCanvasElement>>();

function cached(key: object, tag: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let m = canvases.get(key);
  if (!m) { m = new Map(); canvases.set(key, m); }
  let c = m.get(tag);
  if (!c) { c = make(); m.set(tag, c); }
  return c;
}

/** One pixel per grid cell, row 0 at the north edge. */
function raster(g: Grid, paint: (c: number, out: Uint8ClampedArray, o: number) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = g.nx; cv.height = g.ny;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(g.nx, g.ny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) paint(j * g.nx + i, img.data, ((g.ny - 1 - j) * g.nx + i) * 4);
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** Pixels per grid cell along each axis in the hillshade raster. A display choice: enough that no cell shows as a block. */
const SHADE_UPSAMPLE = 4;
/** Most pixels a hillshade raster may have, so a big grid is not upsampled further. */
const SHADE_MAX_PIXELS = 1_200_000;

/**
 * Hillshade from the north-west at 45 degrees. Vertical exaggeration adapts to
 * the relief so gentle sites still read. The surface gradient is taken on the
 * grid and interpolated bilinearly to a finer raster, so the shading is smooth
 * instead of one flat tone per cell.
 */
export function hillshadeCanvas(g: Grid, slope: Float64Array, dark: boolean, ink: string): HTMLCanvasElement {
  const sorted = Array.from(slope).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
  const p90 = sorted.length ? sorted[Math.floor(sorted.length * 0.9)]! : 0.05;
  const exag = Math.min(20, Math.max(1, 0.25 / Math.max(p90, 1e-3)));
  const az = (315 * Math.PI) / 180, alt = (45 * Math.PI) / 180;
  const lx = Math.cos(alt) * Math.sin(az), ly = Math.cos(alt) * Math.cos(az), lz = Math.sin(alt);
  const [ir, ig, ib] = rgb(ink);
  const at = (i: number, j: number, fallback: number) => {
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return fallback;
    const v = g.z[j * g.nx + i]!;
    return Number.isNaN(v) ? fallback : v;
  };
  // Gradient per cell (NaN where there is no ground).
  const gx = new Float64Array(g.nx * g.ny).fill(NaN), gy = new Float64Array(g.nx * g.ny).fill(NaN);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const z = g.z[j * g.nx + i]!;
    if (Number.isNaN(z)) continue;
    gx[j * g.nx + i] = (at(i + 1, j, z) - at(i - 1, j, z)) / (2 * g.cell);
    gy[j * g.nx + i] = (at(i, j + 1, z) - at(i, j - 1, z)) / (2 * g.cell);
  }
  const u = Math.max(1, Math.min(SHADE_UPSAMPLE, Math.floor(Math.sqrt(SHADE_MAX_PIXELS / Math.max(1, g.nx * g.ny)))));
  const W = g.nx * u, H = g.ny * u;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let J = 0; J < H; J++) {
    // Row 0 of the raster is the north edge. Fractional cell index of the pixel centre.
    const fj = g.ny - 0.5 - (J + 0.5) / u;
    const j0 = Math.max(0, Math.min(g.ny - 1, Math.floor(fj))), j1 = Math.min(g.ny - 1, j0 + 1), tj = Math.min(1, Math.max(0, fj - j0));
    for (let I = 0; I < W; I++) {
      const fi = (I + 0.5) / u - 0.5;
      const i0 = Math.max(0, Math.min(g.nx - 1, Math.floor(fi))), i1 = Math.min(g.nx - 1, i0 + 1), ti = Math.min(1, Math.max(0, fi - i0));
      let sx = 0, sy = 0, sw = 0;
      const tap = (i: number, j: number, w: number) => { const k = j * g.nx + i; if (w > 0 && !Number.isNaN(gx[k]!)) { sx += gx[k]! * w; sy += gy[k]! * w; sw += w; } };
      tap(i0, j0, (1 - ti) * (1 - tj)); tap(i1, j0, ti * (1 - tj)); tap(i0, j1, (1 - ti) * tj); tap(i1, j1, ti * tj);
      if (sw < 0.5) continue;
      const nx = -(sx / sw) * exag, ny = -(sy / sw) * exag, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const rel = Math.max(0, (nx * lx + ny * ly + nz * lz) / len) / lz; // 1 on flat ground
      const d = rel - 1;
      const o = (J * W + I) * 4;
      if (d >= 0) { img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = Math.min(110, d * (dark ? 360 : 260)); }
      else { img.data[o] = ir; img.data[o + 1] = ig; img.data[o + 2] = ib; img.data[o + 3] = Math.min(110, -d * (dark ? 220 : 280)); }
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

export function slopeBandCanvas(g: Grid, slope: Float64Array, bands: readonly string[]): HTMLCanvasElement {
  const cols = bands.map(rgb);
  return raster(g, (c, out, o) => {
    const s = slope[c]!;
    if (Number.isNaN(s)) return;
    const [r, gg, b] = cols[slopeClass(s)]!;
    out[o] = r; out[o + 1] = gg; out[o + 2] = b; out[o + 3] = 255;
  });
}

/** Draw a grid raster over the plan: the canvas covers the grid's cells exactly. */
export function drawRaster(g: CanvasRenderingContext2D, cv: HTMLCanvasElement, grid: Grid, view: View, alpha: number, smooth = false) {
  const tl = worldToScreen({ x: grid.x0 - grid.cell / 2, y: grid.y0 + (grid.ny - 0.5) * grid.cell }, view);
  const w = grid.nx * grid.cell * view.scale, h = grid.ny * grid.cell * view.scale;
  g.save();
  g.globalAlpha *= alpha;
  g.imageSmoothingEnabled = smooth || view.scale * grid.cell <= 3;
  if (g.imageSmoothingEnabled) g.imageSmoothingQuality = 'high';
  g.drawImage(cv, tl.x, tl.y, w, h);
  g.restore();
}

const isDark = (K: Colours) => { const [r, gg, b] = rgb(K.bg); return r + gg + b < 384; };

function shade(g: CanvasRenderingContext2D, t: TerrainResult, view: View, o: TerrainView, K: Colours, dark: boolean) {
  if (o.shade === 'off') return;
  const cv = o.shade === 'hillshade'
    ? cached(t, `hs:${dark ? 'd' : 'l'}:${K.ink}`, () => hillshadeCanvas(t.grid, t.slope, dark, K.ink))
    : cached(t, `sl:${K.slope.join('')}`, () => slopeBandCanvas(t.grid, t.slope, K.slope));
  drawRaster(g, cv, t.grid, view, o.shade === 'hillshade' ? 1 : dark ? 0.5 : 0.55, o.shade === 'hillshade');
}

function lines(g: CanvasRenderingContext2D, t: TerrainResult, view: View, K: Colours) {
  g.save();
  g.lineJoin = 'round';
  g.strokeStyle = K.contour;
  for (const major of [false, true]) {
    g.lineWidth = major ? 1.5 : 0.8;
    g.globalAlpha = major ? 0.95 : 0.65;
    g.beginPath();
    for (const c of t.contours) {
      if (c.major !== major) continue;
      c.points.forEach((p, i) => { const q = worldToScreen(p, view); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      if (c.closed) g.closePath();
    }
    g.stroke();
  }
  g.restore();
  // One label per major contour, on its longest on-screen run.
  g.font = monoFont(10, 700);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const placed: { x: number; y: number }[] = [];
  const decimals = t.contourInterval < 1 ? 2 : t.contourInterval < 10 ? 1 : 0;
  for (const c of t.contours) {
    if (!c.major || c.points.length < 2) continue;
    let best = -1, bi = 0;
    const n = c.closed ? c.points.length : c.points.length - 1;
    for (let i = 0; i < n; i++) {
      const a = worldToScreen(c.points[i]!, view), b = worldToScreen(c.points[(i + 1) % c.points.length]!, view);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > best) { best = len; bi = i; }
    }
    if (best < 24) continue;
    const a = worldToScreen(c.points[bi]!, view), b = worldToScreen(c.points[(bi + 1) % c.points.length]!, view);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (placed.some((p) => Math.hypot(p.x - mx, p.y - my) < 46)) continue;
    placed.push({ x: mx, y: my });
    labelBox(g, c.elevation.toFixed(decimals), mx, my, K.contour, K.bg);
  }
}

function flow(g: CanvasRenderingContext2D, t: TerrainResult, view: View, K: Colours) {
  const f = t.flow;
  if (!f.length) return;
  const cellPx = t.grid.cell * view.scale;
  const stride = Math.max(1, Math.ceil(30 / Math.max(cellPx, 1)));
  g.save();
  g.strokeStyle = K.flow;
  g.fillStyle = K.flow;
  g.lineCap = 'round';
  g.globalAlpha = 0.8;
  for (let k = 0; k < f.length; k += 5) {
    const a = worldToScreen({ x: f[k]!, y: f[k + 1]! }, view), b = worldToScreen({ x: f[k + 2]!, y: f[k + 3]! }, view);
    const acc = f[k + 4]!;
    g.lineWidth = Math.min(3, 0.8 + Math.log2(Math.max(acc, 40) / 40) * 0.35);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    const ci = Math.round((f[k]! - t.grid.x0) / t.grid.cell), cj = Math.round((f[k + 1]! - t.grid.y0) / t.grid.cell);
    if ((ci + cj) % stride === 0 && (a.x !== b.x || a.y !== b.y)) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, s = 4 + g.lineWidth;
      g.beginPath();
      g.moveTo(mx + Math.cos(ang) * s, my + Math.sin(ang) * s);
      g.lineTo(mx + Math.cos(ang + 2.5) * s, my + Math.sin(ang + 2.5) * s);
      g.lineTo(mx + Math.cos(ang - 2.5) * s, my + Math.sin(ang - 2.5) * s);
      g.closePath(); g.fill();
    }
  }
  g.restore();
}

function ponds(g: CanvasRenderingContext2D, t: TerrainResult, view: View, K: Colours) {
  g.save();
  g.font = monoFont(10, 700);
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const p of t.ponds) {
    const c = worldToScreen(p, view);
    const r = Math.max(5, Math.sqrt(p.area / Math.PI) * view.scale);
    g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2);
    g.globalAlpha = 0.25; g.fillStyle = K.pond; g.fill();
    g.globalAlpha = 1; g.strokeStyle = K.pond; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]);
    labelBox(g, `pond ${p.depth.toFixed(2)} m`, c.x, c.y + r + 3, K.pond, K.bg);
  }
  g.restore();
}

/** The Terrain view over the plan. Shading goes under the lines; everything is optional. */
export function drawTerrain(g: CanvasRenderingContext2D, t: TerrainResult, view: View, o: TerrainView): void {
  if (!o.on || t.grid.nx < 2) return;
  const K = colours();
  const dark = isDark(K);
  shade(g, t, view, o, K, dark);
  if (o.contours) lines(g, t, view, K);
  if (o.flow) flow(g, t, view, K);
  if (o.ponds) ponds(g, t, view, K);
}
