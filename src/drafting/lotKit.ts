import { pointInPolygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { coordArea, ringCentroidLocal } from './drawing.ts';
import { readableRotation } from './cogo.ts';
import { frontChain, type Seg } from './subdivisionPlan.ts';
import type { Sheet } from './sheet.ts';

export interface LotLabelOptions {
  /** Number and detail text heights (m). */
  numberH: number;
  detailH: number;
  /** Second detail line: frontage x depth. */
  showDims: boolean;
  dimDecimals: number;
  /** Frontage dimension string on the street side (needs a front chain). */
  frontDim: boolean;
  /** Small text above the number, e.g. a tag for affordable housing units. */
  tag?: string;
}

export const lotAreaText = (lot: Lot) => `${coordArea(lot.polygon).toFixed(2)} m\u00b2`;

/** Where a lot's label sits: inside the lot, with text running along its depth. */
export function lotLabelFrame(lot: Lot, row: readonly Seg[]): { c: Pt; rot: number; up: Pt; chain: ReturnType<typeof frontChain> } {
  const ring = lot.polygon.outer;
  const chain = frontChain(ring, row);
  let c = ringCentroidLocal(ring);
  if (!pointInPolygon(c, lot.polygon)) c = { x: ring.reduce((a, p) => a + p.x, 0) / ring.length, y: ring.reduce((a, p) => a + p.y, 0) / ring.length };
  let rot = 0;
  if (chain && chain.length > 0) {
    const a = ring[chain.from]!, b = ring[chain.to]!;
    const ux = b.x - a.x, uy = b.y - a.y;
    if (Math.hypot(ux, uy) > 1e-9) rot = readableRotation((Math.atan2(ux, -uy) * 180) / Math.PI);
  }
  const r = (rot * Math.PI) / 180;
  return { c, rot, up: { x: -Math.sin(r), y: Math.cos(r) }, chain };
}

/** Lot number, area and (optionally) frontage by depth, stacked across the lot. */
/** Grid steps across a lot when its labels do not fit round the centroid: a search setting. */
const LABEL_GRID = 12;

/** The point inside the ring farthest from its edges, read on a coarse grid. */
export function roomiest(ring: readonly Pt[], inside: (p: Pt) => boolean): Pt | null {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const edge = (p: Pt) => Math.min(...ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }));
  let best: Pt | null = null, room = -1;
  for (let i = 1; i < LABEL_GRID; i++) for (let j = 1; j < LABEL_GRID; j++) {
    const p = { x: x0 + ((x1 - x0) * i) / LABEL_GRID, y: y0 + ((y1 - y0) * j) / LABEL_GRID };
    if (!inside(p)) continue;
    const r = edge(p);
    if (r > room) { room = r; best = p; }
  }
  return best;
}

export function drawLotLabels(s: Sheet, lot: Lot, row: readonly Seg[], o: LotLabelOptions): void {
  const f = lotLabelFrame(lot, row);
  const d = o.detailH;
  // A narrow or bent lot whose centroid sits near its edge: the labels move to the roomiest point inside it, so none
  // falls in the lot next door.
  const fits = (c: Pt) => [d * 0.8, -d * 0.7].every((b) => pointInPolygon({ x: c.x + f.up.x * b, y: c.y + f.up.y * b }, lot.polygon));
  if (!fits(f.c)) { const r = roomiest(lot.polygon.outer, (p) => pointInPolygon(p, lot.polygon)); if (r) f.c = r; }
  const at = (b: number): Pt => ({ x: f.c.x + f.up.x * b, y: f.c.y + f.up.y * b });
  s.text('lotLabels', at(d * 0.8), String(lot.number), o.numberH, { rotation: f.rot, align: 'center' });
  if (o.tag) s.text('lotLabels', at(d * 0.8 + o.numberH * 1.35), o.tag, d, { rotation: f.rot, align: 'center' });
  s.text('lotLabels', at(-d * 0.7), lotAreaText(lot), d, { rotation: f.rot, align: 'center' });
  if (o.showDims) s.text('lotLabels', at(-d * 2.2), `${lot.frontage.toFixed(o.dimDecimals)}x${lot.depth.toFixed(o.dimDecimals)}`, d, { rotation: f.rot, align: 'center' });
  if (o.frontDim && f.chain && f.chain.length > 0) {
    const ring = lot.polygon.outer;
    s.dim('lotDims', ring[f.chain.from]!, ring[f.chain.to]!, -d * 2.2, d * 0.9, f.chain.length.toFixed(2));
  }
}
