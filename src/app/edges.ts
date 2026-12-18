import type { Pt, Ring } from '../geometry/index.ts';

/** Compass bearing in degrees clockwise from north (+y), 0 to 360. */
export function bearingDeg(a: Pt, b: Pt): number {
  const d = (Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI;
  return (d + 360) % 360;
}

export const lengthM = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

/** Point at a distance and compass bearing from a start point. */
export function pointAt(a: Pt, length: number, bearing: number): Pt {
  const r = (bearing * Math.PI) / 180;
  return { x: a.x + length * Math.sin(r), y: a.y + length * Math.cos(r) };
}

/** Edge i runs from node i to node i+1 (wrapping). Moves that end node. */
export function setEdge(ring: Ring, i: number, length: number, bearing: number): Ring {
  const j = (i + 1) % ring.length;
  const out = ring.slice();
  out[j] = pointAt(ring[i]!, length, bearing);
  return out;
}

/** Closest point on segment ab to p, and the parameter t in 0..1. */
export function closestOnSegment(p: Pt, a: Pt, b: Pt): { pt: Pt; t: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { pt: { x: a.x + t * dx, y: a.y + t * dy }, t };
}

export function insertNode(ring: Ring, edge: number, at: Pt): Ring {
  const out = ring.slice();
  out.splice(edge + 1, 0, at);
  return out;
}

/** Remove node i; refuses if that would leave fewer than three nodes. */
export function removeNode(ring: Ring, i: number): Ring {
  if (ring.length <= 3) return ring;
  return ring.filter((_, k) => k !== i);
}
