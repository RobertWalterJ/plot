/**
 * The advisory `design.block.depth` (SPEC 7.3): a street layout should leave whole lot depths between its streets.
 * Land between two streets is two lot depths deep (double-loaded, one shared rear line); land between a street and
 * the site boundary is one. A block face that falls short of that, or runs past the maximum lot depth, forces
 * shallow, through or oversized lots. Plot never moves a street the person drew: it reports each such face with the
 * depth it has, the depth it needs, and how far the street would have to move. Pure module.
 */
import { closestOnSegment, pointInPolygon, pt, type Polygon, type Pt } from '../../geometry/index.ts';
import type { Violation } from '../../rules/index.ts';
import { designCitation, designDefault } from './designDefaults.ts';

export interface BlockDepthInput {
  blocks: readonly { id: string; polygon: Polygon }[];
  streets: readonly { id: string; points: readonly Pt[] }[];
  /** Right-of-way polygons: a block edge beside one fronts a street. */
  row: readonly Polygon[];
  /** The lot depth the fabric aims for (m; designLotDepth). */
  targetDepth: number;
  /** Deepest lot (m); omit for no limit. */
  maxDepth?: number;
}

export const BLOCK_DEPTH_RULE = 'design.block.depth';
const TOLERANCE_RULE = 'design.block.depthTolerance';
/** Share of a face's depth readings that must lie in the band (the quality target for interior lot depth). */
const SHARE_RULE = 'design.quality.depthShare';
/** Spacing of depth readings along a block's frontage and along each ray (m), and the probe distance off an edge (m): measuring settings. */
const SAMPLE_STEP = 4;
const RAY_STEP = 1;
const HALVINGS = 8;
const PROBE = 0.25;
/** Cosine within which another street lies ahead of a depth ray, facing the street the ray starts from: a geometric setting. */
const FACING = Math.SQRT1_2;
/** Length used for the depth ray (m). */
const FAR = 1e4;

/** First crossing of the ray p + t·d (t > 0) with the polygon's rings: the distance, or null. */
function rayExit(poly: Polygon, p: Pt, d: Pt): number | null {
  let best: number | null = null;
  for (const r of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      const e = pt(b.x - a.x, b.y - a.y);
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      if (u >= 0 && u <= 1 && t > 1e-6 && t < FAR && (best === null || t < best)) best = t;
    }
  }
  return best;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/** A street centreline with its bounding box, for quick distance culling. */
interface Line { id: string; points: readonly Pt[]; box: { minX: number; minY: number; maxX: number; maxY: number } }

function lineOf(s: { id: string; points: readonly Pt[] }): Line {
  const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y);
  return { id: s.id, points: s.points, box: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) } };
}

/** Nearest point of a centreline to q, or none when it lies farther than `within`. */
function closest(q: Pt, l: Line, within: number): { dist: number; at: Pt } {
  const b = l.box;
  const dx = Math.max(b.minX - q.x, 0, q.x - b.maxX), dy = Math.max(b.minY - q.y, 0, q.y - b.maxY);
  let best = { dist: Infinity, at: q };
  if (Math.hypot(dx, dy) >= within) return best;
  for (let i = 0; i + 1 < l.points.length; i++) {
    const c = closestOnSegment(q, l.points[i]!, l.points[i + 1]!);
    if (c.dist < best.dist) best = { dist: c.dist, at: c.pt };
  }
  return best;
}

/**
 * One advisory per block and street whose face depth is off whole lot depths by more than the tolerance
 * (design.block.depthTolerance), or deeper than the maximum lot depth allows. The depth a face serves is read along
 * rays square to it: a ray ends where the block ends, or halfway to another street where that street comes nearer
 * than this one (the land beyond fronts the other street), which counts as a block between two streets.
 */
export function blockDepthChecks(input: BlockDepthInput): Violation[] {
  const { targetDepth } = input;
  if (!(targetDepth > 0) || !input.streets.length) return [];
  const tol = designDefault(TOLERANCE_RULE);
  const maxDepth = input.maxDepth ?? Infinity;
  const lines = input.streets.filter((s) => s.points.length >= 2).map(lineOf);
  const inRow = (q: Pt) => input.row.some((r) => pointInPolygon(q, r));
  const nearest = (q: Pt, skip?: string) => {
    let id = '', best = { dist: Infinity, at: q };
    for (const l of lines) {
      if (l.id === skip) continue;
      const c = closest(q, l, best.dist);
      if (c.dist < best.dist) { best = c; id = l.id; }
    }
    return { id, ...best };
  };
  // Rays need not run past the deepest acceptable block.
  const reach = 2 * (Number.isFinite(maxDepth) ? maxDepth : 2 * targetDepth) + 2 * tol;
  const share = designDefault(SHARE_RULE) / 100;
  const ratio = designDefault('design.lot.depthToWidth');
  const advisory = (geometryRef: string, required: number, provided: number, title: string): Violation => ({
    ruleId: BLOCK_DEPTH_RULE, title, citation: designCitation(TOLERANCE_RULE),
    comparator: provided < required ? 'min' : 'max', unit: 'm', required, provided, delta: provided - required, geometryRef,
  });
  const out: Violation[] = [];
  for (const block of input.blocks) {
    const ring = block.polygon.outer;
    const faces = new Map<string, { depth: number; street: boolean }[]>();
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < SAMPLE_STEP) continue;
      const e = pt((b.x - a.x) / L, (b.y - a.y) / L);
      for (let s = SAMPLE_STEP / 2; s < L; s += SAMPLE_STEP) {
        const p = pt(a.x + e.x * s, a.y + e.y * s);
        let n = pt(-e.y, e.x);
        if (!pointInPolygon(pt(p.x + n.x * PROBE, p.y + n.y * PROBE), block.polygon)) n = pt(e.y, -e.x);
        if (!inRow(pt(p.x - n.x * PROBE, p.y - n.y * PROBE))) continue;
        const exit = rayExit(block.polygon, p, n);
        if (exit === null) continue;
        const own = nearest(p);
        const ownLine = lines.find((l) => l.id === own.id)!;
        const end = Math.min(exit, reach);
        let reading: { depth: number; street: boolean } | null | 'side' = null;
        for (let t = RAY_STEP; t < end; t += RAY_STEP) {
          const q = pt(p.x + n.x * t, p.y + n.y * t);
          const other = nearest(q, own.id);
          if (other.dist >= closest(q, ownLine, Infinity).dist) continue;
          // The other street ahead faces this one across the block; one to the side marks a block corner, which the
          // corner lots take, and is no reading of the face's depth.
          const ahead = ((other.at.x - q.x) * n.x + (other.at.y - q.y) * n.y) / (other.dist || 1);
          if (ahead < FACING) { reading = 'side'; break; }
          // The halfway point lies within the last step: found by halving it.
          let lo = t - RAY_STEP, hi = t;
          for (let k = 0; k < HALVINGS; k++) {
            const mid = (lo + hi) / 2, m = pt(p.x + n.x * mid, p.y + n.y * mid);
            if (nearest(m, own.id).dist < closest(m, ownLine, Infinity).dist) hi = mid; else lo = mid;
          }
          reading = { depth: lo + hi, street: true };
          break;
        }
        if (reading === 'side') continue;
        if (!reading) {
          const beyond = pt(p.x + n.x * (exit + PROBE), p.y + n.y * (exit + PROBE));
          reading = { depth: exit, street: exit <= reach && inRow(beyond) };
        }
        faces.set(own.id, [...(faces.get(own.id) ?? []), reading]);
      }
    }
    for (const [street, readings] of faces) {
      // A face shorter than a lot depth is a corner return or a stub, not a block face.
      if (readings.length * SAMPLE_STEP < targetDepth) continue;
      const between = readings.filter((r) => r.street).length * 2 > readings.length;
      const provided = median(readings.filter((r) => r.street === between).map((r) => r.depth));
      const depths = between ? 2 : 1;
      const low = depths * targetDepth - tol, high = depths * maxDepth + tol;
      const what = between ? 'two lot depths between streets' : 'one lot depth to the site boundary';
      const ref = `${block.id}:${street}`;
      if (provided < low || provided > high) {
        const short = provided < low;
        const required = short ? depths * targetDepth : depths * maxDepth;
        out.push(advisory(ref, required, provided, `Block depth behind street ${street}: ${provided.toFixed(1)} m where ${what} need ${required.toFixed(1)} m. Moving the street about ${Math.abs(provided - required).toFixed(1)} m ${short ? 'away from' : 'toward'} the block would fix it (advisory)`));
        continue;
      }
      // The face is right on the whole but its depth runs off the band along part of it (a wedge between streets that
      // are not parallel): reported with the reading farthest out, when too few readings are in the band and those out
      // of it span more than one reading and at least the narrowest lot the depth-to-width ratio allows.
      const depthsRead = readings.filter((r) => r.street === between).map((r) => r.depth);
      const off = depthsRead.filter((d) => d < low || d > high).length;
      if (depthsRead.length - off >= depthsRead.length * share || off < 2 || off * SAMPLE_STEP < targetDepth / ratio) continue;
      const worst = depthsRead.reduce((w, d) => (Math.max(low - d, d - high) > Math.max(low - w, w - high) ? d : w), depthsRead[0]!);
      const short = worst < low;
      const required = short ? depths * targetDepth : depths * maxDepth;
      const lo = Math.min(...depthsRead), hi = Math.max(...depthsRead);
      out.push(advisory(ref, required, worst, `Block depth behind street ${street} runs from ${lo.toFixed(1)} to ${hi.toFixed(1)} m where ${what} need ${required.toFixed(1)} m: the street is not parallel to ${between ? 'the street' : 'the site boundary'} behind the block. Turning it so the depth stays within ${tol} m of that would fix it (advisory)`));
    }
  }
  return out;
}
