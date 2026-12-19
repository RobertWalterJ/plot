import { bounds, rotatePolygon, type Polygon } from '../geometry/index.ts';
import { coordArea } from './drawing.ts';
import { distToSeg, type Seg } from './subdivisionPlan.ts';

/**
 * Non-blocking park block advisories for a draft plan: size band, frontage
 * share on abutting streets and, for types that call for it, rectangular
 * shape. They are notes for a reviewer, never errors.
 *
 * The guideline values are planning standards, so this module holds none:
 * the caller supplies a table (type, band, preferred frontage share, citation)
 * from a ruleset or from its own data. Without a table no advisory is made.
 */
export interface ParkGuideline {
  type: string;
  label: string;
  /** Hectares. */
  minHa?: number;
  maxHa?: number;
  /** Preferred minimum share of the block perimeter on abutting streets, 0 to 1. */
  minFrontageShare?: number;
  /** The type is to be rectangular. */
  rectangular?: boolean;
  /** Where the value comes from, printed with each advisory. */
  citation: string;
}

/** Heuristic: a block counts as rectangular when its area is at least this share of its oriented bounding box. A drawing tolerance, not a planning standard. */
export const RECTANGULAR_FILL_MIN = 0.95;
/** A block edge this close to a street edge is on the street (m). A drawing tolerance. */
const ON_STREET_TOL = 0.01;

export interface ParkAdvisory { number: number; type: string; messages: string[]; areaHa: number; frontageShare: number; rectangularity: number }

function rectangularity(poly: Polygon): number {
  const r = poly.outer;
  let best = 0, bl = 0;
  r.forEach((a, i) => { const b = r[(i + 1) % r.length]!; const l = Math.hypot(b.x - a.x, b.y - a.y); if (l > bl) { bl = l; best = Math.atan2(b.y - a.y, b.x - a.x); } });
  const rot = rotatePolygon(poly, -best);
  const bb = bounds(rot.outer);
  const box = (bb.maxX - bb.minX) * (bb.maxY - bb.minY);
  return box > 0 ? coordArea(poly) / box : 0;
}

export function parkAdvisories(
  blocks: readonly { number: number; poly: Polygon; type: string }[],
  row: readonly Seg[],
  guidelines: readonly ParkGuideline[],
): ParkAdvisory[] {
  const out: ParkAdvisory[] = [];
  for (const b of blocks) {
    const g = guidelines.find((x) => x.type === b.type);
    const ring = b.poly.outer;
    let per = 0, onStreet = 0;
    ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(c.x - a.x, c.y - a.y);
      per += l;
      const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      if (row.some((s) => distToSeg(m, s) <= ON_STREET_TOL)) onStreet += l;
    });
    const share = per > 0 ? onStreet / per : 0;
    const ha = coordArea(b.poly) / 10000;
    const rect = rectangularity(b.poly);
    const messages: string[] = [];
    if (!g) {
      messages.push(`BLOCK ${b.number}: NO GUIDELINE SUPPLIED FOR PARK TYPE "${b.type.toUpperCase()}".`);
    } else {
      const tag = `BLOCK ${b.number} (${g.label.toUpperCase()})`;
      if (g.minHa !== undefined && ha < g.minHa) messages.push(`${tag}: AREA ${ha.toFixed(4)} ha IS BELOW THE ${g.minHa} ha GUIDELINE MINIMUM. ${g.citation}`);
      if (g.maxHa !== undefined && ha > g.maxHa) messages.push(`${tag}: AREA ${ha.toFixed(4)} ha IS ABOVE THE ${g.maxHa} ha GUIDELINE MAXIMUM. ${g.citation}`);
      if (g.minFrontageShare !== undefined && share < g.minFrontageShare) messages.push(`${tag}: STREET FRONTAGE IS ${(share * 100).toFixed(0)}% OF THE PERIMETER, BELOW THE PREFERRED ${(g.minFrontageShare * 100).toFixed(0)}%. ${g.citation}`);
      if (g.rectangular && rect < RECTANGULAR_FILL_MIN) messages.push(`${tag}: SHAPE IS NOT RECTANGULAR (FILL ${(rect * 100).toFixed(0)}% OF ITS BOUNDING BOX). ${g.citation}`);
    }
    out.push({ number: b.number, type: b.type, messages, areaHa: ha, frontageShare: share, rectangularity: rect });
  }
  return out;
}
