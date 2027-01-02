/**
 * How plain each lot is, and what each rear lane is used for (SPEC 26.20). Measures only: nothing here chooses a plan, and no
 * figure is a pass or a fail. A lot on a turning circle or between streets that are not square to one another is less plain for
 * a good reason, so a low figure is a question to ask of a plan and not a fault in it.
 *
 * Pure functions, metres.
 */
import { pointInPolygon, polygonArea, pt, signedArea, type Polygon, type Pt } from '../../geometry/index.ts';
import { convexHull } from './cells.ts';

export interface LotForm { id: string; /** The part of the smallest rectangle around the lot that the lot fills: 1 for a plain rectangle, a half for a triangle. */ plain: number; /** The land of that rectangle the lot does not fill (m2). */ short: number }

/** The area of the smallest rectangle, at any angle, that holds the outline (m2). One of its sides lies along the outline's hull. */
export function rectangleAround(ring: readonly Pt[]): number {
  const h = convexHull(ring); let least = Infinity;
  h.forEach((a, i) => {
    const b = h[(i + 1) % h.length]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1e-6) return;
    const u = pt((b.x - a.x) / l, (b.y - a.y) / l), along = h.map((p) => p.x * u.x + p.y * u.y), across = h.map((p) => p.y * u.x - p.x * u.y);
    least = Math.min(least, (Math.max(...along) - Math.min(...along)) * (Math.max(...across) - Math.min(...across)));
  });
  return Number.isFinite(least) ? least : 0;
}
export function lotForm(l: { id: string; polygon: Polygon }): LotForm {
  const around = rectangleAround(l.polygon.outer), area = polygonArea(l.polygon);
  return { id: l.id, plain: around > 0 ? Math.min(1, area / around) : 0, short: Math.max(0, around - area) };
}

/** A front line that bends into the lot by this much (degrees) is on a turning circle or the outside of a bend, where a lot is wider at the back for a good reason: a design setting. */
const PIE = 15;
/** The land the lot is short of a plain rectangle by, where that could be otherwise (m2): none for a pie on a turning circle or round a bend. */
export function wedgeOf(l: { id: string; polygon: Polygon; lines: readonly { a: Pt; b: Pt; role: string }[] }): number {
  const way = signedArea(l.polygon.outer) < 0 ? -1 : 1, front = l.lines.filter((x) => x.role === 'front'); let into = 0;
  for (const x of front) for (const y of front) {
    if (Math.hypot(x.b.x - y.a.x, x.b.y - y.a.y) > 1e-6) continue;
    const ux = x.b.x - x.a.x, uy = x.b.y - x.a.y, vx = y.b.x - y.a.x, vy = y.b.y - y.a.y; into -= (way * Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180) / Math.PI;
  }
  return into > PIE ? 0 : lotForm(l).short;
}

/** What lies beside a lane, for a metre of either side of it. */
export interface LaneUse {
  id: string;
  /** Its land (m2). */ land: number;
  /** The length of its sides, both together, without its ends on a street (m). */ sides: number;
  /** Of that: beside lots with their garage on it. */ served: number;
  /** Beside other lots, which could do without it. */ passed: number;
  /** Beside a development block. */ blocks: number;
  /** Beside anything else, or nothing. */ unused: number;
  /** How many lots have their garage on it. */ lots: number;
}
/** How far apart the sides of a lane are read, and how far past the line (m): readings, not standards. */
const EVERY = 0.25, PAST = 0.3;
export function laneUse(lane: { id: string; polygon: readonly Polygon[] }, row: readonly Polygon[], lots: readonly { polygon: Polygon; lane?: string }[], blocks: readonly Polygon[]): LaneUse {
  const out: LaneUse = { id: lane.id, land: 0, sides: 0, served: 0, passed: 0, blocks: 0, unused: 0, lots: lots.filter((l) => l.lane === lane.id).length };
  for (const p of lane.polygon) {
    out.land += polygonArea(p);
    for (const ring of [p.outer, ...p.holes]) ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!, l = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(l / EVERY)); if (l < 1e-6) return;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, nx = ((b.y - a.y) / l) * PAST, ny = (-(b.x - a.x) / l) * PAST;
        const at = pointInPolygon(pt(x + nx, y + ny), p) ? pt(x - nx, y - ny) : pt(x + nx, y + ny);
        if (row.some((r) => pointInPolygon(at, r)) || lane.polygon.some((q) => q !== p && pointInPolygon(at, q))) continue;
        out.sides += l / n;
        const beside = lots.find((o) => pointInPolygon(at, o.polygon));
        if (beside) out[beside.lane === lane.id ? 'served' : 'passed'] += l / n; else if (blocks.some((q) => pointInPolygon(at, q))) out.blocks += l / n; else out.unused += l / n;
      }
    });
  }
  return out;
}
/** The part of its two sides a lane is used along, by lots with a garage on it and by development blocks. */
export const usedShare = (u: Pick<LaneUse, 'sides' | 'served' | 'blocks'>): number => (u.sides > 0 ? (u.served + u.blocks) / u.sides : 0);
