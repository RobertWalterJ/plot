/**
 * The Grading view on the canvas: lot drainage symbols and first-floor
 * levels, swales with their fall, proposed spot elevations, and a ground
 * shading of cut and fill or of the inlet catchments. Canvas 2D only.
 */
import { centroid, type Pt } from '../geometry/index.ts';
import type { GradeSiteResult } from '../grading/index.ts';
import { cellAt, type Grid } from '../terrain/index.ts';
import { drawRaster } from './drawTerrain.ts';
import { labelBox, monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours, type Colours } from './theme.ts';
import type { GradingShow } from './uiStore.ts';

/** The spot kinds worth showing on the plan. Lot corners and road centrelines are the rest of the surface. */
export const SPOT_KINDS_SHOWN = new Set(['lot corner', 'swale high point', 'road centreline']);
/** Spots appear from this many pixels per metre, so a zoomed-out plan stays quiet. */
export const SPOT_SCALE = 5;

export interface GradingScene {
  result: GradeSiteResult;
  lots: readonly { id: string; polygon: { outer: Pt[] } }[];
  show: GradingShow;
  selectedLot?: string;
  selectedSpot?: number;
  pinnedLots: ReadonlySet<string>;
  pinnedSpots: readonly { x: number; y: number }[];
}

const rgb = (hex: string): [number, number, number] => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const cache = new WeakMap<object, Map<string, HTMLCanvasElement>>();
function cached(key: object, tag: string, make: () => HTMLCanvasElement) {
  let m = cache.get(key);
  if (!m) { m = new Map(); cache.set(key, m); }
  let c = m.get(tag);
  if (!c) { c = make(); m.set(tag, c); }
  return c;
}

function paint(g: Grid, f: (c: number, out: Uint8ClampedArray, o: number) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = g.nx; cv.height = g.ny;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(g.nx, g.ny);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) f(j * g.nx + i, img.data, ((g.ny - 1 - j) * g.nx + i) * 4);
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** Cut in one hue, fill in another, opacity by depth. Colour-blind safe: orange and blue differ in lightness and hue. */
export function cutFillCanvas(grid: Grid, diff: Float64Array, K: Colours): HTMLCanvasElement {
  const cut = rgb(K.cut), fill = rgb(K.fill);
  return paint(grid, (c, out, o) => {
    const d = diff[c]!;
    if (Number.isNaN(d) || Math.abs(d) < 0.005) return;
    const col = d > 0 ? fill : cut;
    out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2];
    out[o + 3] = Math.round(255 * Math.min(0.8, 0.12 + Math.abs(d) * 0.55));
  });
}

export function catchmentCanvas(r: GradeSiteResult, K: Colours): HTMLCanvasElement {
  const grid = r.proposed.grid, outlet = r.proposed.drainage.outletOf;
  const colourOf = new Map<number, [number, number, number]>();
  r.inlets.forEach((q, k) => { const c = cellAt(r.proposed.burned, q.x, q.y); if (c >= 0) colourOf.set(c, rgb(K.typology[k % K.typology.length]!)); });
  const graded = r.existing.grid;
  return paint(grid, (c, out, o) => {
    const d = r.earthwork.difference[c]!;
    if (Number.isNaN(d) && Number.isNaN(graded.z[c]!)) return;
    const col = colourOf.get(outlet[c]!);
    if (!col || Number.isNaN(d)) return;
    out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 120;
  });
}

function arrow(g: CanvasRenderingContext2D, a: Pt, b: Pt, colour: string, width: number) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x), s = 3.5 + width;
  g.strokeStyle = colour; g.fillStyle = colour; g.lineWidth = width; g.lineCap = 'round';
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  g.beginPath();
  g.moveTo(b.x, b.y);
  g.lineTo(b.x - Math.cos(ang - 0.45) * s * 1.6, b.y - Math.sin(ang - 0.45) * s * 1.6);
  g.lineTo(b.x - Math.cos(ang + 0.45) * s * 1.6, b.y - Math.sin(ang + 0.45) * s * 1.6);
  g.closePath(); g.fill();
}

/** Drainage arrows by lot type, in screen space: `f` points to the front (the street). F: all to the front. FS: split, front and rear. BS: split, mostly to the rear. WO and R: to the rear. */
export function typeArrows(type: string, c: Pt, f: Pt, len: number): [Pt, Pt][] {
  const at = (from: number, to: number): [Pt, Pt] => [{ x: c.x + f.x * from, y: c.y + f.y * from }, { x: c.x + f.x * to, y: c.y + f.y * to }];
  switch (type) {
    case 'F': return [at(-len * 0.5, len * 0.5)];
    case 'FS': return [at(0, len * 0.6), at(0, -len * 0.6)];
    case 'BS': return [at(0, -len * 0.7), at(0, len * 0.35)];
    default: return [at(len * 0.5, -len * 0.5)]; // WO, R
  }
}

function nearestStation(r: GradeSiteResult, p: Pt): Pt | null {
  let best: Pt | null = null, bd = Infinity;
  for (const road of r.roads) for (const s of road.stations) {
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** The spot nearest a world point within a distance (m), or -1. */
export function nearestSpot(r: GradeSiteResult, p: Pt, within: number): number {
  let best = -1, bd = within;
  r.spotElevations.forEach((s, i) => {
    if (!SPOT_KINDS_SHOWN.has(s.kind)) return;
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

export function drawGrading(g: CanvasRenderingContext2D, sc: GradingScene, view: View): void {
  const K = colours();
  const r = sc.result;
  const show = sc.show;
  g.save();
  if (show.ground === 'cutfill') {
    const cv = cached(r.earthwork, `cf:${K.cut}${K.fill}`, () => cutFillCanvas(r.proposed.grid, r.earthwork.difference, K));
    drawRaster(g, cv, r.proposed.grid, view, 0.85);
  } else if (show.ground === 'catchments') {
    const cv = cached(r, `cm:${K.typology.join('')}`, () => catchmentCanvas(r, K));
    drawRaster(g, cv, r.proposed.grid, view, 0.7);
  }

  if (show.swales) {
    g.lineJoin = 'round';
    for (const s of r.swales) {
      if (s.invert.length < 2) continue;
      g.strokeStyle = K.flow; g.lineWidth = 1.6; g.setLineDash([5, 3]);
      g.beginPath();
      s.invert.forEach((p, i) => { const q = worldToScreen(p, view); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      g.stroke(); g.setLineDash([]);
      // An arrow at the middle, pointing downhill.
      const m = Math.floor((s.invert.length - 1) / 2);
      const a = s.invert[m]!, b = s.invert[m + 1]!;
      const from = a.z >= b.z ? a : b, to = a.z >= b.z ? b : a;
      const fa = worldToScreen(from, view), ta = worldToScreen(to, view);
      const len = Math.hypot(ta.x - fa.x, ta.y - fa.y);
      if (len > 6) {
        const mx = (fa.x + ta.x) / 2, my = (fa.y + ta.y) / 2, ux = (ta.x - fa.x) / len, uy = (ta.y - fa.y) / len;
        arrow(g, { x: mx - ux * 5, y: my - uy * 5 }, { x: mx + ux * 5, y: my + uy * 5 }, K.flow, 1.6);
      }
    }
  }

  const px = view.scale;
  const lotsById = new Map(sc.lots.map((l) => [l.id, l]));
  // Labels are placed greedily so neighbours never overprint: selected and pinned lots first, then the rest. Zooming in shows more.
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const free = (x: number, y: number, w: number, h: number) => !placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < (q.h + h) / 2);
  const order = [...r.lots].sort((a, b) => Number(b.lotId === sc.selectedLot || sc.pinnedLots.has(b.lotId)) - Number(a.lotId === sc.selectedLot || sc.pinnedLots.has(a.lotId)));
  for (const lg of order) {
    const lot = lotsById.get(lg.lotId);
    if (!lot) continue;
    const ring = lot.polygon.outer;
    const c = centroid(ring);
    const cs = worldToScreen(c, view);
    const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
    const wpx = (Math.max(...xs) - Math.min(...xs)) * px, hpx = (Math.max(...ys) - Math.min(...ys)) * px;
    const sel = sc.selectedLot === lg.lotId;
    if (sel) {
      g.strokeStyle = K.red; g.lineWidth = 2.5; g.beginPath();
      ring.forEach((p, i) => { const q = worldToScreen(p, view); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      g.closePath(); g.stroke();
    }
    if (Math.min(wpx, hpx) < 22) continue;
    const bw = show.ffe ? 42 : 26, bh = (show.types ? 38 : 0) + (show.ffe ? 14 : 0);
    const important = sel || sc.pinnedLots.has(lg.lotId);
    if (!free(cs.x, cs.y, bw, bh) && !important) continue;
    placed.push({ x: cs.x, y: cs.y, w: bw, h: bh });
    if (show.types) {
      const st = nearestStation(r, c);
      let f: Pt = { x: 0, y: 1 };
      if (st) { const sp = worldToScreen(st, view); const d = Math.hypot(sp.x - cs.x, sp.y - cs.y) || 1; f = { x: (sp.x - cs.x) / d, y: (sp.y - cs.y) / d }; }
      const len = Math.min(26, Math.min(wpx, hpx) * 0.5);
      for (const [a, b] of typeArrows(lg.type, { x: cs.x, y: cs.y - (show.ffe ? 6 : 0) }, f, len)) arrow(g, a, b, K.ink, 1.4);
      g.font = monoFont(9, 700); g.textAlign = 'center'; g.textBaseline = 'middle';
      labelBox(g, lg.type, cs.x, cs.y - (show.ffe ? 6 : 0) - (Math.abs(f.y) > 0.5 ? len * 0.6 + 8 : 12), K.ink, K.bg);
    }
    if (show.ffe && lg.ffe !== null) {
      g.font = monoFont(10, 700); g.textAlign = 'center'; g.textBaseline = 'middle';
      const pinned = sc.pinnedLots.has(lg.lotId);
      const text = lg.ffe.toFixed(2);
      labelBox(g, text, cs.x + (pinned ? 4 : 0), cs.y + 10, K.ink, K.bg);
      if (pinned) { g.fillStyle = K.ink; g.beginPath(); g.arc(cs.x - (text.length * 3) - 3, cs.y + 10, 2.5, 0, Math.PI * 2); g.fill(); }
    }
  }

  if (show.spots && view.scale >= SPOT_SCALE) {
    g.font = monoFont(9, 400); g.textAlign = 'left'; g.textBaseline = 'middle';
    r.spotElevations.forEach((s, i) => {
      if (!SPOT_KINDS_SHOWN.has(s.kind)) return;
      const q = worldToScreen(s, view);
      const sel = sc.selectedSpot === i;
      const pinned = sc.pinnedSpots.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 0.05);
      g.strokeStyle = sel ? K.red : K.ink; g.lineWidth = sel ? 2 : 1;
      g.beginPath(); g.moveTo(q.x - 3, q.y); g.lineTo(q.x + 3, q.y); g.moveTo(q.x, q.y - 3); g.lineTo(q.x, q.y + 3); g.stroke();
      if (pinned) { g.fillStyle = K.ink; g.fillRect(q.x - 2, q.y - 2, 4, 4); }
      labelBox(g, s.z.toFixed(2), q.x + 5, q.y - 5, sel ? K.red : K.ink, K.bg);
    });
  }
  g.restore();
}
