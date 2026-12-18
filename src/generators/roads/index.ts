/**
 * Road network generator, user-guided (SPEC section 6.2). The user sketches
 * centrelines; this snaps their ends to other centrelines and to the site
 * boundary, builds right-of-way polygons at the width the ruleset gives for
 * each road class, and cuts the site into blocks.
 *
 * Pure function. The snap distance is a drawing tolerance, not a standard.
 */
import {
  bufferLine, closestOnSegment, difference, intersection, lineLength, offset, polygonArea, pt, totalArea, union,
  type Polygon, type Pt,
} from '../../geometry/index.ts';
import { resolve, resolveIfApplicable, type LoadedRuleset, type Requirement, type ResolveOptions, type Violation } from '../../rules/index.ts';

export interface Centreline {
  id: string;
  points: Pt[];
  roadClass: string;
}

export interface RoadInput {
  site: Polygon;
  centrelines: Centreline[];
  rules: LoadedRuleset;
  resolveOptions?: ResolveOptions;
  /** Ends within this distance of another centreline or the site edge snap onto it (m). */
  snapDistance?: number;
  /** Blocks smaller than this are reported as remnants, not blocks (m2). */
  minBlockArea?: number;
  /** Drawing tolerance: block necks narrower than this split off as remnant slivers (m). */
  sliverWidth?: number;
}

export interface RoadSegment {
  id: string;
  roadClass: string;
  width: number;
  requirement: Requirement;
  centreline: Pt[];
  length: number;
  row: Polygon[];
}

export interface Junction {
  at: Pt;
  ids: string[];
  /** Smallest angle between the meeting roads, degrees. */
  angle: number;
}

export interface RoadResult {
  roads: RoadSegment[];
  /** Union of all rights-of-way, clipped to the site. */
  row: Polygon[];
  blocks: Polygon[];
  remnants: Polygon[];
  junctions: Junction[];
  metrics: { siteArea: number; roadArea: number; roadPercent: number; blockArea: number; blocks: number; roadLength: number };
  violations: Violation[];
  notes: string[];
}

export function generateRoads(input: RoadInput): RoadResult {
  const { site, rules } = input;
  const snap = input.snapDistance ?? 2;
  const opts = input.resolveOptions ?? {};
  const notes: string[] = [];
  const violations: Violation[] = [];

  const lines = input.centrelines.filter((c) => c.points.length >= 2).map((c) => ({ ...c, points: c.points.map((p) => pt(p.x, p.y)) }));
  const junctions: Junction[] = [];

  // Snap each end: to another centreline first, then to the site boundary.
  for (const line of lines) {
    for (const end of [0, line.points.length - 1]) {
      const p = line.points[end]!;
      let best: { pt: Pt; dist: number; id: string; dir: Pt } | null = null;
      for (const other of lines) {
        if (other === line) continue;
        for (let i = 0; i + 1 < other.points.length; i++) {
          const a = other.points[i]!, b = other.points[i + 1]!;
          const c = closestOnSegment(p, a, b);
          if (c.dist <= snap && (!best || c.dist < best.dist)) best = { pt: c.pt, dist: c.dist, id: other.id, dir: pt(b.x - a.x, b.y - a.y) };
        }
      }
      if (best) {
        line.points[end] = best.pt;
        const nb = line.points[end === 0 ? 1 : end - 1]!;
        junctions.push({ at: best.pt, ids: [line.id, best.id], angle: angleBetween(pt(nb.x - best.pt.x, nb.y - best.pt.y), best.dir) });
        continue;
      }
      const ring = site.outer;
      let edge: { pt: Pt; dist: number } | null = null;
      for (let i = 0; i < ring.length; i++) {
        const c = closestOnSegment(p, ring[i]!, ring[(i + 1) % ring.length]!);
        if (c.dist <= snap && (!edge || c.dist < edge.dist)) edge = c;
      }
      if (edge) line.points[end] = edge.pt;
    }
  }

  // Crossings in the middle of lines (four-way junctions).
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    for (const x of crossings(lines[i]!.points, lines[j]!.points)) {
      if (!junctions.some((k) => Math.hypot(k.at.x - x.at.x, k.at.y - x.at.y) < 1e-6)) junctions.push({ ...x, ids: [lines[i]!.id, lines[j]!.id] });
    }
  }

  const roads: RoadSegment[] = lines.map((line) => {
    const requirement = resolve(rules, 'road.row.width', { roadClass: line.roadClass }, opts);
    const width = requirement.value;
    // Extend ends that sit on the site boundary so the square-cut end clears an oblique edge.
    const pts = extendBoundaryEnds(line.points, site, width);
    const row = intersection(bufferLine(pts, width / 2), [site]);
    return { id: line.id, roadClass: line.roadClass, width, requirement, centreline: line.points, length: lineLength(line.points), row };
  });

  const rowUnion = union(roads.flatMap((r) => r.row));
  // Open the blocks (shrink, then grow back) so slivers narrower than the
  // drawing tolerance, where a street meets the boundary at a glancing angle,
  // split off as remnants instead of joining blocks together.
  const raw = difference([site], rowUnion);
  const half = (input.sliverWidth ?? 0.5) / 2;
  const pieces = half > 0 ? intersection(offset(offset(raw, -half), half), raw) : raw;
  // Slivers are reported as remnants; specks under 0.01 m2 left by the mitred offsets are dropped.
  const slivers = half > 0 ? difference(raw, pieces).filter((p) => polygonArea(p) >= 0.01) : [];
  const minBlock = input.minBlockArea ?? 0;
  const blocks = pieces.filter((p) => polygonArea(p) >= minBlock);
  const remnants = [...pieces.filter((p) => polygonArea(p) < minBlock), ...slivers];

  // Optional checks, only where the ruleset has them.
  for (const j of rules.rules.has('road.intersection.angle.min') ? junctions : []) {
    const req = resolveIfApplicable(rules, 'road.intersection.angle.min', {}, opts);
    if (req && j.angle < req.value - 1e-9) {
      violations.push({ ruleId: req.ruleId, title: req.title, citation: req.citation, comparator: 'min', unit: 'degrees', required: req.value, provided: j.angle, delta: j.angle - req.value, geometryRef: j.ids.join('+') });
    }
  }
  if (!rules.rules.has('road.intersection.angle.min')) notes.push('No intersection angle standard in the selected rulesets; junction angles are reported, not checked.');
  if (roads.some((r) => r.requirement.status !== 'verified')) notes.push('Right-of-way widths come from rules not yet verified against their source.');

  const siteArea = polygonArea(site), roadArea = totalArea(rowUnion), blockArea = totalArea(blocks);
  return {
    roads, row: rowUnion, blocks, remnants, junctions,
    metrics: { siteArea, roadArea, roadPercent: (roadArea / siteArea) * 100, blockArea, blocks: blocks.length, roadLength: roads.reduce((s, r) => s + r.length, 0) },
    violations, notes,
  };
}

function angleBetween(u: Pt, v: Pt): number {
  const a = Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * (180 / Math.PI);
  return Math.min(a, 180 - a);
}

function crossings(a: Pt[], b: Pt[]): { at: Pt; angle: number }[] {
  const out: { at: Pt; angle: number }[] = [];
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = a[i]!, r = pt(a[i + 1]!.x - p.x, a[i + 1]!.y - p.y);
    const q = b[j]!, s = pt(b[j + 1]!.x - q.x, b[j + 1]!.y - q.y);
    const den = r.x * s.y - r.y * s.x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / den;
    const u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / den;
    if (t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9) out.push({ at: pt(p.x + t * r.x, p.y + t * r.y), angle: angleBetween(r, s) });
  }
  return out;
}

function extendBoundaryEnds(points: Pt[], site: Polygon, width: number): Pt[] {
  const out = [...points];
  const onEdge = (p: Pt) => site.outer.some((a, i) => closestOnSegment(p, a, site.outer[(i + 1) % site.outer.length]!).dist < 1e-6);
  const extend = (end: number, prev: number) => {
    const p = out[end]!, q = out[prev]!;
    const len = Math.hypot(p.x - q.x, p.y - q.y) || 1;
    out[end] = pt(p.x + ((p.x - q.x) / len) * width, p.y + ((p.y - q.y) / len) * width);
  };
  if (onEdge(out[0]!)) extend(0, 1);
  if (onEdge(out[out.length - 1]!)) extend(out.length - 1, out.length - 2);
  return out;
}
