/**
 * What homes do along each side of the site (SPEC section 6.13). Where a home faces, where its cars come from and where a
 * street may join are separate matters: a home can face a road outside the site and take its cars from a rear lane inside it.
 *
 * - `back`: homes back or side onto the edge, with a street one row in. This is what happens with no choice made.
 * - `face`: front doors face the road outside. Cars come from a rear lane, never from that road.
 * - `street`: a street of the site runs along the edge, and homes face it.
 *
 * Plot does not know what the road authority allows, so every street it runs to a road outside is listed for approval.
 * Pure functions.
 */
import { bounds, bufferLine, difference, lineLength, polygon, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { distToLine } from './curvilinear.ts';

export type EdgeUse = 'back' | 'face' | 'street';
/** A choice for one side of the site: the side nearest the point. */
export interface EdgeChoice { at: Pt; use: Exclude<EdgeUse, 'back'> }

export const EDGE = {
  /** A turn sharper than this ends one side of the site and starts the next (degrees). A drawing setting. */
  corner: 30,
  /** How wide the road outside is taken to be (m). It is only there for lots to face and streets to meet: it is never drawn or measured. */
  outside: 20,
  /** A choice belongs to a side this near it, and a street end this near a side is on it (m). Drawing tolerances. */
  near: 5, on: 0.5,
} as const;

export const EDGE_LABEL: Record<EdgeUse, string> = {
  back: 'Homes back or side onto it',
  face: 'Homes face it, cars from a rear lane',
  street: 'A street runs beside it',
};
export const EDGE_WHY: Record<EdgeUse, string> = {
  back: 'No homes face this side. A street runs one row of lots in, so nothing new meets a road here except at your access points.',
  face: 'Front doors face the road and no driveway opens onto it. Side streets run out to the road, so each needs the road authority’s approval. If it refuses, a street beside the edge gives homes the same outlook.',
  street: 'Homes face the edge from across a street of their own, with driveways or lanes on that street. It takes more land for streets, but needs no new openings on the road outside.',
};

export const sanitiseEdges = (raw: unknown): EdgeChoice[] => (Array.isArray(raw) ? raw : []).flatMap((e: Partial<EdgeChoice> | null) => (e?.at && Number.isFinite(e.at.x) && Number.isFinite(e.at.y) && (e.use === 'face' || e.use === 'street') ? [{ at: pt(e.at.x, e.at.y), use: e.use }] : []));

/** The choices with one side changed. */
export function chooseEdge(ring: readonly Pt[], choices: readonly EdgeChoice[], side: number, use: EdgeUse): EdgeChoice[] {
  return edgeUses(ring, choices).flatMap((o, i) => { const now = i === side ? use : o.use; return now === 'back' ? [] : [{ at: sideMiddle(o.side), use: now }]; });
}

/** The sides of the site, corner to corner, each in the order of the boundary. */
export function siteSides(ring: readonly Pt[]): Pt[][] {
  const n = ring.length;
  if (n < 3) return [];
  const turn = (i: number) => { const a = ring[(i + n - 1) % n]!, b = ring[i]!, c = ring[(i + 1) % n]!, v = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(v), Math.cos(v))); };
  const corners = ring.flatMap((_, i) => (turn(i) > (EDGE.corner * Math.PI) / 180 ? [i] : []));
  if (!corners.length) return [[...ring, ring[0]!]];
  return corners.map((from, k) => { const to = corners[(k + 1) % corners.length]!, count = ((to - from + n - 1) % n) + 1; return Array.from({ length: count + 1 }, (_, j) => ring[(from + j) % n]!); });
}

/** The side one edge of the boundary is on. Edge i runs from node i to the next. */
export function sideOfEdge(ring: readonly Pt[], edge: number): number {
  const a = ring[edge]!, b = ring[(edge + 1) % ring.length]!;
  return Math.max(0, siteSides(ring).findIndex((s) => s.some((p, i) => i > 0 && s[i - 1] === a && p === b)));
}

/** Middle of a side, by length. */
export function sideMiddle(side: readonly Pt[]): Pt {
  let left = lineLength(side) / 2;
  for (let i = 1; i < side.length; i++) { const a = side[i - 1]!, b = side[i]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l >= left && l > 0) return pt(a.x + ((b.x - a.x) * left) / l, a.y + ((b.y - a.y) * left) / l); left -= l; }
  return side[side.length - 1]!;
}

/** The choice made for each side, in the order of `siteSides`. The latest choice for a side counts. */
export function edgeUses(ring: readonly Pt[], choices: readonly EdgeChoice[] = []): { side: Pt[]; use: EdgeUse }[] {
  const out = siteSides(ring).map((side) => ({ side, use: 'back' as EdgeUse }));
  for (const c of choices) {
    const near = out.map((o) => ({ o, d: distToLine(c.at, o.side) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d <= EDGE.near) near.o.use = c.use;
  }
  return out;
}

/** The sides given one use. */
export const sidesFor = (ring: readonly Pt[], choices: readonly EdgeChoice[] | undefined, use: EdgeUse): Pt[][] => (choices?.length ? edgeUses(ring, choices).filter((x) => x.use === use).map((x) => x.side) : []);

/** Sides that follow on from each other as one line, so a street along both turns the corner. */
export function joinedSides(sides: readonly (readonly Pt[])[]): Pt[][] {
  const out: Pt[][] = [], same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
  for (const s of sides) { const last = out[out.length - 1]; if (last && same(last[last.length - 1]!, s[0]!)) last.push(...s.slice(1)); else out.push([...s]); }
  // The last side can run on into the first.
  if (out.length > 1 && same(out[out.length - 1]![out[out.length - 1]!.length - 1]!, out[0]![0]!)) out[0] = [...out.pop()!, ...out[0]!.slice(1)];
  return out;
}

/** The road outside along a side: a line half its width out, for streets to run to. */
export function outsideLine(ring: readonly Pt[], side: readonly Pt[]): Pt[] {
  // The outside is on the right of a boundary that runs counter-clockwise.
  let area = 0;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!; area += a.x * b.y - b.x * a.y; });
  const s = area > 0 ? 1 : -1, by = EDGE.outside / 2;
  const normal = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return pt((s * (b.y - a.y)) / l, (-s * (b.x - a.x)) / l); };
  return side.map((p, i) => {
    const n = [i > 0 ? normal(side[i - 1]!, p) : null, i + 1 < side.length ? normal(p, side[i + 1]!) : null].filter((x): x is Pt => !!x), m = pt(n.reduce((v, q) => v + q.x, 0), n.reduce((v, q) => v + q.y, 0)), l = m.x * n[0]!.x + m.y * n[0]!.y;
    return pt(p.x + (m.x * by) / l, p.y + (m.y * by) / l);
  });
}

/** The land of the roads outside that homes may face, clear of the site. */
export function outsideLand(ring: readonly Pt[], choices: readonly EdgeChoice[] | undefined): Polygon[] {
  const sides = sidesFor(ring, choices, 'face');
  return sides.length ? difference(sides.flatMap((s) => bufferLine(s, EDGE.outside)), [polygon([...ring])]).filter((p) => { const b = bounds(p.outer); return Math.max(b.maxX - b.minX, b.maxY - b.minY) > EDGE.near; }) : [];
}

/** Where streets of the site meet a road outside along the sides that homes face, away from the access points already confirmed. */
export function edgeOpenings(ring: readonly Pt[], choices: readonly EdgeChoice[] | undefined, streets: readonly { id: string; points: readonly Pt[] }[], access: readonly { at: Pt }[]): { street: string; at: Pt }[] {
  const sides = sidesFor(ring, choices, 'face'), out: { street: string; at: Pt }[] = [];
  for (const s of streets) for (const at of [s.points[0]!, s.points[s.points.length - 1]!]) if (sides.some((l) => distToLine(at, l) <= EDGE.on) && !access.some((a) => Math.hypot(a.at.x - at.x, a.at.y - at.y) < EDGE.near)) out.push({ street: s.id, at });
  return out;
}
