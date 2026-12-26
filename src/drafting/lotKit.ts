import { pointInPolygon, type Pt } from '../geometry/index.ts';
import type { Lot } from '../generators/lots/index.ts';
import { coordArea, ringCentroidLocal, textWidth } from './drawing.ts';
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

/** Text steeper than this reads bottom to top whichever way it leans (degrees): a drafting setting. */
const READ_RIGHT = 80;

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
    // Upright text reads from the right-hand side of the sheet, on every lot alike.
    if (rot < -READ_RIGHT) rot += 180;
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
  const across = f.up, along = { x: across.y, y: -across.x };
  const at = (b: number, a = 0): Pt => ({ x: f.c.x + across.x * b + along.x * a, y: f.c.y + across.y * b + along.y * a });
  const put = (b: number, a: number, text: string, h: number) => s.text('lotLabels', at(b, a), text, h, { rotation: f.rot, align: 'center' });
  const number = String(lot.number), H = o.numberH;
  const details = [lotAreaText(lot), ...(o.showDims ? [`${lot.frontage.toFixed(o.dimDecimals)}x${lot.depth.toFixed(o.dimDecimals)}`] : [])];
  // The number sits in the middle of the lot, the rest beside it along the lot. A lot too shallow for that stacks them.
  const top = d * 0.8 + H + (o.tag ? H * 0.35 + d : 0), low = o.showDims ? -d * 2.2 : -d * 0.7;
  const [w0, w1] = chord(f.c, across, lot.polygon.outer), [l0, l1] = chord(f.c, along, lot.polygon.outer);
  const k = (w0 + w1) / 2 - (top + low) / 2;
  const wn = textWidth(number, H), wt = o.tag ? textWidth(o.tag, d) + d : 0, wd = Math.max(...details.map((x) => textWidth(x, d)));
  const inLine = wn + wt + d + wd;
  const m = (w0 + w1) / 2, right = wn / 2 + wt + d + wd + d / 2, centred = right < l1 || right < -l0;
  if (centred || (top - low + d * 0.6 > w1 - w0 && inLine + d < l1 - l0)) {
    const a0 = centred ? 0 : (l0 + l1) / 2 - inLine / 2 + wn / 2, dir = centred && right >= l1 ? -1 : 1;
    put(m - H / 2, a0, number, H);
    if (o.tag) put(m - d / 2, a0 + dir * (wn / 2 + wt / 2), o.tag, d);
    const x = a0 + dir * (wn / 2 + wt + d + wd / 2), n = details.length;
    details.forEach((text, i) => put(m + d * (n * 0.75 - 0.25 - i * 1.5) - d, x, text, d));
  } else {
    put(d * 0.8 + k, 0, number, H);
    if (o.tag) put(d * 0.8 + H * 1.35 + k, 0, o.tag, d);
    details.forEach((text, i) => put(-d * (0.7 + 1.5 * i) + k, 0, text, d));
  }
  if (o.frontDim && f.chain && f.chain.length > 0) {
    // A corner lot's frontage turns the corner, so each street side gets its own dimension.
    const ring = lot.polygon.outer;
    for (const r of straightFronts(ring, f.chain)) s.dim('lotDims', ring[r.from]!, ring[r.to]!, -d * 2.2, d * 0.9, r.length.toFixed(2));
  }
}

/** How far the lot runs each way from a point inside it, along a direction. */
function chord(c: Pt, u: Pt, ring: readonly Pt[]): [number, number] {
  let lo = -Infinity, hi = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, ax = a.x - c.x, ay = a.y - c.y, bx = b.x - c.x, by = b.y - c.y;
    const p = u.x * ay - u.y * ax, q = u.x * by - u.y * bx;
    if (p > 0 === q > 0) return;
    const t = p / (p - q), k = (ax + (bx - ax) * t) * u.x + (ay + (by - ay) * t) * u.y;
    if (k >= 0) hi = Math.min(hi, k); else lo = Math.max(lo, k);
  });
  return [Number.isFinite(lo) ? lo : 0, Number.isFinite(hi) ? hi : 0];
}

/** What counts as turning a corner, not following a curved street: drafting settings. */
const CORNER = { radius: 20, turn: Math.PI / 6, least: 3 } as const;

/** The parts of a lot's street line between corners, each with its length. A lot that turns no corner keeps its one frontage. */
export function straightFronts(ring: readonly Pt[], chain: { from: number; to: number; length: number }): { from: number; to: number; length: number }[] {
  const n = ring.length, edges = ((chain.to - chain.from + n - 1) % n) + 1, P = (i: number) => ring[(chain.from + i) % n]!;
  const len = (i: number) => Math.hypot(P(i + 1).x - P(i).x, P(i + 1).y - P(i).y), dir = (i: number) => Math.atan2(P(i + 1).y - P(i).y, P(i + 1).x - P(i).x);
  const out: { from: number; to: number; length: number }[] = [];
  let start = 0, sum = 0;
  for (let i = 0; i < edges; i++) {
    sum += len(i);
    let corner = i === edges - 1;
    if (!corner) {
      const t = Math.abs(Math.atan2(Math.sin(dir(i + 1) - dir(i)), Math.cos(dir(i + 1) - dir(i))));
      corner = t > CORNER.turn || (t > 0.01 && Math.min(len(i), len(i + 1)) / t < CORNER.radius);
    }
    if (corner) { out.push({ from: (chain.from + start) % n, to: (chain.from + i + 1) % n, length: sum }); start = i + 1; sum = 0; }
  }
  const kept = out.filter((r) => r.length >= CORNER.least);
  return out.length > 1 && kept.length ? kept : [chain];
}
