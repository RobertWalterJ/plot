/**
 * The Grading view on the canvas: lot drainage symbols and first-floor
 * levels, swales with their fall, proposed spot elevations, and a ground
 * shading of cut and fill or of the inlet catchments. Canvas 2D only.
 */
import { centroid, pointInRing, type Pt } from '../geometry/index.ts';
import type { GradeSiteResult } from '../grading/index.ts';
import { cellAt, type Grid } from '../terrain/index.ts';
import { drawRaster } from './drawTerrain.ts';
import { labelBox, monoFont, worldToScreen } from './draw.ts';
import type { View } from './store.ts';
import { colours, type Colours } from './theme.ts';
import type { GradingShow } from './uiStore.ts';

/** The spot kinds worth showing on the plan. Lot corners and road centrelines are the rest of the surface. */
export const SPOT_KINDS_SHOWN = new Set(['lot corner', 'swale high point', 'road centreline', 'park', 'berm top', 'catch basin']);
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
  /** The canvas size, so the selection card's footprint can be kept clear. */
  viewport?: { w: number; h: number };
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Width of the selection card (px), as in the stylesheet. */
export const CARD_WIDTH = 232;

/**
 * Where the selection card sits for a selection anchored at a screen point:
 * to its right, clamped inside the canvas. `tall` is the grading lot and spot
 * card. SelectionCard and the Grading view share this so labels stay clear of it.
 */
export function cardRect(anchor: Pt, viewport: { w: number; h: number }, tall: boolean): Rect {
  const h = tall ? 500 : 220;
  const x = Math.min(Math.max(8, anchor.x + 16), Math.max(8, viewport.w - 248));
  const y = Math.min(Math.max(8, anchor.y - 24), Math.max(8, viewport.h - h));
  return { x, y, w: CARD_WIDTH, h };
}

/** Greedy label placement: a label is kept only if its box is clear of the ones already placed and of any keep-out areas. Pure. */
export class LabelPlacer {
  private boxes: Rect[] = [];
  constructor(private readonly keepOut: readonly Rect[] = [], private readonly margin = 2) {}
  /** Whether a box centred at (x, y) fits. */
  fits(x: number, y: number, w: number, h: number): boolean {
    const m = this.margin;
    for (const k of this.keepOut) if (x + w / 2 + m > k.x && x - w / 2 - m < k.x + k.w && y + h / 2 + m > k.y && y - h / 2 - m < k.y + k.h) return false;
    return !this.boxes.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + m && Math.abs(q.y - y) < (q.h + h) / 2 + m);
  }
  /** Place a box if it fits (or `force`, which still avoids nothing but is recorded). */
  place(x: number, y: number, w: number, h: number, force = false): boolean {
    if (!force && !this.fits(x, y, w, h)) return false;
    this.boxes.push({ x, y, w, h });
    return true;
  }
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

/** Spot kinds in the order they win a place when labels collide. */
const SPOT_PRIORITY = ['catch basin', 'berm top', 'swale high point', 'park', 'road centreline', 'lot corner'];

export function drawGrading(g: CanvasRenderingContext2D, sc: GradingScene, view: View): void {
  const K = colours();
  const r = sc.result;
  const show = sc.show;
  g.save();
  if (show.ground === 'cutfill') {
    const cv = cached(r.earthwork, `cf:${K.cut}${K.fill}`, () => cutFillCanvas(r.proposed.grid, r.earthwork.difference, K));
    drawRaster(g, cv, r.proposed.grid, view, 0.85, true);
  } else if (show.ground === 'catchments') {
    const cv = cached(r, `cm:${K.typology.join('')}`, () => catchmentCanvas(r, K));
    drawRaster(g, cv, r.proposed.grid, view, 0.7);
  }

  // The finished ground of each park: a line every contour, heavier each metre, and its catch basins.
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = K.contour;
  for (const k of r.parks) {
    for (const c of k.contours) {
      const whole = Math.abs(c.elevation - Math.round(c.elevation)) < 1e-6;
      g.lineWidth = whole ? 1.4 : 0.7; g.globalAlpha = whole ? 0.95 : 0.7;
      g.beginPath(); c.points.forEach((p, i) => { const q = worldToScreen(p, view); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); }); g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = K.bg; g.lineWidth = 1.2;
    for (const p of k.basins) { const q = worldToScreen(p, view); g.fillRect(q.x - 3.5, q.y - 3.5, 7, 7); g.strokeRect(q.x - 3.5, q.y - 3.5, 7, 7); g.beginPath(); g.moveTo(q.x - 3.5, q.y - 3.5); g.lineTo(q.x + 3.5, q.y + 3.5); g.moveTo(q.x + 3.5, q.y - 3.5); g.lineTo(q.x - 3.5, q.y + 3.5); g.stroke(); }
  }
  g.restore();

  // The selection card is HTML over the canvas: keep labels out from under it.
  const lotsById = new Map(sc.lots.map((l) => [l.id, l]));
  const keepOut: Rect[] = [];
  if (sc.viewport) {
    const lot = sc.selectedSpot === undefined && sc.selectedLot ? lotsById.get(sc.selectedLot) : undefined;
    const anchor = sc.selectedSpot !== undefined ? r.spotElevations[sc.selectedSpot] : lot ? centroid(lot.polygon.outer) : undefined;
    if (anchor) keepOut.push(cardRect(worldToScreen(anchor, view), sc.viewport, true));
  }
  const placer = new LabelPlacer(keepOut);
  const arrowSpots = new LabelPlacer();

  // Swales: one thin dashed line each. Arrows come after the lot labels, a few and well apart.
  if (show.swales) {
    g.save();
    g.lineJoin = 'round'; g.globalAlpha *= 0.8;
    g.strokeStyle = K.flow; g.lineWidth = 1; g.setLineDash([4, 3]);
    for (const s of r.swales) {
      if (s.invert.length < 2) continue;
      g.beginPath();
      s.invert.forEach((p, i) => { const q = worldToScreen(p, view); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
      g.stroke();
    }
    g.setLineDash([]);
    g.restore();
  }

  const px = view.scale;
  // Labels are placed greedily so neighbours never overprint: selected and pinned lots first, then the rest. Zooming in shows more.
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
    if (Math.min(wpx, hpx) < 20) continue;
    const important = sel || sc.pinnedLots.has(lg.lotId);
    const pinned = sc.pinnedLots.has(lg.lotId);
    // Levels and drainage types are for the selected (or pinned) lot; the toggles show every lot.
    const showFfe = show.ffe || important, showType = show.types || sel;
    const ffeText = showFfe && lg.ffe !== null ? lg.ffe.toFixed(2) : '';
    g.font = monoFont(10, 700);
    const ffeW = ffeText ? g.measureText(ffeText).width + 6 : 0;
    g.font = monoFont(9, 700);
    const typeW = showType ? g.measureText(lg.type).width : 0;
    const len = Math.min(18, Math.min(wpx, hpx) * 0.4);
    const symW = showType ? len * 0.9 + 6 + typeW : 0;
    const bw = Math.max(symW, ffeW) + 2, rows = (showType ? 1 : 0) + (ffeText ? 1 : 0);
    const bh = rows * 14;
    if (bh === 0) continue;
    if (!placer.place(cs.x, cs.y, bw, bh, false)) { if (!important || !placer.place(cs.x, cs.y, bw, bh, true)) continue; }
    let y = cs.y - bh / 2 + 7;
    if (showType) {
      const st = nearestStation(r, c);
      let f: Pt = { x: 0, y: 1 };
      if (st) { const sp = worldToScreen(st, view); const d = Math.hypot(sp.x - cs.x, sp.y - cs.y) || 1; f = { x: (sp.x - cs.x) / d, y: (sp.y - cs.y) / d }; }
      const ax = cs.x - symW / 2 + len * 0.45;
      for (const [a, b] of typeArrows(lg.type, { x: ax, y }, f, len)) arrow(g, a, b, K.ink, 1.2);
      g.font = monoFont(9, 700); g.textAlign = 'left'; g.textBaseline = 'middle';
      labelBox(g, lg.type, cs.x - symW / 2 + len * 0.9 + 6, y, K.ink, K.bg);
      y += 14;
    }
    if (ffeText) {
      g.font = monoFont(10, 700); g.textAlign = 'center'; g.textBaseline = 'middle';
      labelBox(g, ffeText, cs.x + (pinned ? 4 : 0), y, K.ink, K.bg);
      if (pinned) { g.fillStyle = K.ink; g.beginPath(); g.arc(cs.x - ffeW / 2 + 1, y, 2.5, 0, Math.PI * 2); g.fill(); }
    }
  }

  // A few arrows on the swales, each on a swale long enough to carry one, none near a label or another arrow.
  if (show.swales) {
    const biggest = [...r.swales].sort((a, b) => b.length - a.length);
    for (const s of biggest) {
      if (s.invert.length < 2) continue;
      const m = Math.floor((s.invert.length - 1) / 2);
      const a = s.invert[m]!, b = s.invert[m + 1]!;
      const from = a.z >= b.z ? a : b, to = a.z >= b.z ? b : a;
      const fa = worldToScreen(from, view), ta = worldToScreen(to, view);
      const len = Math.hypot(ta.x - fa.x, ta.y - fa.y);
      if (len < 30) continue;
      const mx = (fa.x + ta.x) / 2, my = (fa.y + ta.y) / 2, ux = (ta.x - fa.x) / len, uy = (ta.y - fa.y) / len;
      // The arrow reserves a wide area so arrows stay well apart (about 110 px).
      if (!placer.fits(mx, my, 14, 14) || !arrowSpots.fits(mx, my, 110, 110)) continue;
      placer.place(mx, my, 14, 14); arrowSpots.place(mx, my, 110, 110);
      arrow(g, { x: mx - ux * 5, y: my - uy * 5 }, { x: mx + ux * 5, y: my + uy * 5 }, K.flow, 1.4);
    }
  }

  // Spot heights: every one when asked for, otherwise just those inside the selected lot.
  const selRing = sc.selectedLot ? lotsById.get(sc.selectedLot)?.polygon.outer : undefined;
  if ((show.spots || selRing || sc.selectedSpot !== undefined) && view.scale >= SPOT_SCALE) {
    g.font = monoFont(9, 400); g.textAlign = 'left'; g.textBaseline = 'middle';
    const idx = r.spotElevations.map((s, i) => i).filter((i) => SPOT_KINDS_SHOWN.has(r.spotElevations[i]!.kind) && (show.spots || sc.selectedSpot === i || (!!selRing && pointInRing(r.spotElevations[i]!, selRing))));
    const rank = (i: number) => {
      const s = r.spotElevations[i]!;
      if (sc.selectedSpot === i) return -2;
      if (sc.pinnedSpots.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 0.05)) return -1;
      return SPOT_PRIORITY.indexOf(s.kind);
    };
    idx.sort((a, b) => rank(a) - rank(b));
    for (const i of idx) {
      const s = r.spotElevations[i]!;
      const q = worldToScreen(s, view);
      if (q.x < -20 || q.y < -20 || (sc.viewport && (q.x > sc.viewport.w + 20 || q.y > sc.viewport.h + 20))) continue;
      const text = s.z.toFixed(2);
      const w = g.measureText(text).width + 12;
      const sel = sc.selectedSpot === i;
      const pinned = sc.pinnedSpots.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 0.05);
      if (!placer.place(q.x + w / 2 - 2, q.y - 3, w, 13, sel || pinned)) continue;
      g.strokeStyle = sel ? K.red : K.ink; g.lineWidth = sel ? 2 : 1;
      g.beginPath(); g.moveTo(q.x - 3, q.y); g.lineTo(q.x + 3, q.y); g.moveTo(q.x, q.y - 3); g.lineTo(q.x, q.y + 3); g.stroke();
      if (pinned) { g.fillStyle = K.ink; g.fillRect(q.x - 2, q.y - 2, 4, 4); }
      labelBox(g, text, q.x + 5, q.y - 5, sel ? K.red : K.ink, K.bg);
    }
  }
  g.restore();
}
