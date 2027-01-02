/**
 * Street ends and corners: turning circles at dead ends, and rounding of the
 * right-of-way where streets meet. Pure geometry; every radius is an input
 * that the road generator reads from a ruleset.
 */
import { difference, intersection, offset, offsetRound, polygonArea, pt, signedArea, totalArea, type Polygon, type Pt } from '../../geometry/index.ts';

/** A circle as a polygon whose chords stay within `sagitta` of the true circle. */
export function circlePolygon(centre: Pt, radius: number, sagitta = 0.02): Polygon {
  const step = 2 * Math.acos(Math.max(-1, 1 - sagitta / radius));
  const n = Math.max(16, Math.ceil((Math.PI * 2) / step));
  const outer: Pt[] = [];
  for (let i = 0; i < n; i++) { const a = (Math.PI * 2 * i) / n; outer.push(pt(centre.x + radius * Math.cos(a), centre.y + radius * Math.sin(a))); }
  return { outer, holes: [] };
}

/** The point `back` metres from the end of a polyline, walking toward its start, and the polyline up to there. */
export function backFromEnd(points: readonly Pt[], back: number, end: 'start' | 'end'): { at: Pt; kept: Pt[]; dir: Pt } {
  const p = end === 'end' ? [...points] : [...points].reverse();
  let rest = back;
  for (let i = p.length - 1; i > 0; i--) {
    const a = p[i]!, b = p[i - 1]!;
    const l = Math.hypot(a.x - b.x, a.y - b.y);
    if (rest <= l || i === 1) {
      const f = l > 0 ? Math.min(1, rest / l) : 0;
      const at = pt(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
      const kept = [...p.slice(0, i), at];
      const dir = l > 0 ? pt((a.x - b.x) / l, (a.y - b.y) / l) : pt(1, 0);
      return { at, kept: end === 'end' ? kept : kept.reverse(), dir };
    }
    rest -= l;
  }
  return { at: p[0]!, kept: [p[0]!], dir: pt(1, 0) };
}

/** Distance from a point to the nearest edge of a ring. */
export function distanceToRing(p: Pt, ring: readonly Pt[]): number {
  let best = Infinity, x = Infinity, y = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const u = p.x - (a.x + t * dx), v = p.y - (a.y + t * dy), q = u * u + v * v;
    if (q < best) { best = q; x = u; y = v; }
  }
  return Math.hypot(x, y);
}

/** A street line is rounded where it turns by at least this much (degrees). */
const CORNER_ROUND = 15;

/** Half the width of a sliver that is rounding and no land (m): a drawing tolerance. */
const HAIR = 1e-3;

/**
 * The extra right-of-way that rounds the block corners where streets meet.
 * Blocks are opened (shrunk, then grown with round corners) by `radius`; what
 * that removes near a junction is returned, to be added to the right-of-way.
 * Corners at the site's own vertices, and pieces far from any junction, are
 * left alone. Because the pieces are added to the right-of-way and the blocks
 * are then recomputed from it, blocks and right-of-way still tile the site.
 * `steady`: a corner tied to the site's own by a hair is still a corner (SPEC 26.17).
 */
export function cornerPieces(site: Polygon, row: readonly Polygon[], at: readonly Pt[], radius: number, reach: number, steady = false, /** Each corner drawn about its own middle. */ even = false): Polygon[] {
  if (!(radius > 0) || !at.length) return [];
  const raw = difference([site], row);
  const opened = intersection(offsetRound(offsetRound(raw, -radius), radius), raw);
  const removed = difference(raw, opened).filter((p) => polygonArea(p) > 1e-4);
  // A corner remnant is at most the square of the radius times a factor that grows as the angle sharpens; anything much bigger is a narrow block, not a corner.
  const cap = 12 * radius * radius;
  // Nor is the joint of two chords of a curve a corner: rounding those leaves hairs along the street line.
  const half = (CORNER_ROUND * Math.PI) / 360, least = radius * radius * (Math.tan(half) - half);
  const own = (p: Polygon) => site.outer.some((c) => p.outer.some((v) => Math.hypot(v.x - c.x, v.y - c.y) < 1e-4));
  // Along an edge of the site that is not square, rounding can leave a hair that ties a street's corner to the site's own. They
  // are taken apart, each with the whole of its tip, so that the street keeps its corner.
  const tip = 2 * Math.sqrt(2 * radius * HAIR), apart = (p: Polygon) => offset([p], -HAIR).flatMap((c) => intersection([p], offset([c], tip)));
  const nearJunction = (p: Polygon) => p.outer.some((v) => at.some((j) => Math.hypot(v.x - j.x, v.y - j.y) <= reach));
  return removed.flatMap((p) => (steady && own(p) ? apart(p) : [p])).filter((p) => {
    if (polygonArea(p) > cap || polygonArea(p) < least) return false;
    return nearJunction(p) && !own(p);
  }).flatMap((p) => (even ? evenCorners(p, raw, radius) : [p])).filter((p) => polygonArea(p) >= least && nearJunction(p));
}

/** How far the chords of a corner may lie inside its arc (m): the drawing tolerance `offsetRound` rounds with. */
const SAG = 0.01;

/**
 * Rounded corners drawn about their own middles, each in an even number of equal steps. Rounding by offset goes round a corner
 * from one end and leaves a short step at the other, so the middle of the corner, where the two street lines part, sat to one
 * side: a block the same both ways was cut two ways, and a millimetre could change which (SPEC 26.20). Along a street that is not
 * square to the axes a hair can tie two corners into one piece; they are drawn apart. A corner whose street lines are not straight
 * for the length of its rounding is left as it is.
 */
function evenCorners(piece: Polygon, raw: readonly Polygon[], radius: number): Polygon[] {
  const made: Polygon[] = [];
  for (const { outer: r } of raw) for (let i = 0; i < r.length; i++) {
    const c = r[i]!; if (!piece.outer.some((v) => Math.hypot(v.x - c.x, v.y - c.y) < 1e-4)) continue;
    const m = evenCorner(r, i, radius); if (m && totalArea(difference([m], [piece])) <= SAG * radius * Math.PI) made.push(m);
  }
  return made.length ? [...made, ...difference([piece], offset(made, 2 * SAG))] : [piece];
}
/** The corner of a ring at one vertex, rounded. Null where the street lines turn too little there or are too short for it. */
function evenCorner(r: readonly Pt[], i: number, radius: number): Polygon | null {
  const c = r[i]!, n = r.length;
  /** The way along a street line from the corner, and how far it runs straight. */
  const leg = (step: 1 | -1) => {
    const at = (k: number) => r[(i + step * k + n) % n]!, l = Math.hypot(at(1).x - c.x, at(1).y - c.y), u = { x: (at(1).x - c.x) / l, y: (at(1).y - c.y) / l }; let long = l;
    for (let k = 2; k < n - 1; k++) { const x = at(k).x - c.x, y = at(k).y - c.y, on = x * u.x + y * u.y; if (Math.abs(x * u.y - y * u.x) > 1e-5 || on <= long) break; long = on; }
    return { u, long };
  };
  const a = leg(-1), b = leg(1), inside = Math.acos(Math.max(-1, Math.min(1, a.u.x * b.u.x + a.u.y * b.u.y))), turn = Math.PI - inside, t = radius / Math.tan(inside / 2);
  if (turn < (CORNER_ROUND * Math.PI) / 180 || t > a.long || t > b.long) return null;
  const mid = Math.hypot(a.u.x + b.u.x, a.u.y + b.u.y), d = radius / Math.sin(inside / 2), o = pt(c.x + ((a.u.x + b.u.x) / mid) * d, c.y + ((a.u.y + b.u.y) / mid) * d);
  const half = Math.max(1, Math.ceil(turn / (4 * Math.acos(1 - Math.min(SAG / radius, 1))))), from = Math.atan2(c.y - o.y, c.x - o.x), way = Math.sign(a.u.x * b.u.y - a.u.y * b.u.x);
  const arc = Array.from({ length: 2 * half + 1 }, (_, k) => { const w = from + (way * turn * (k - half)) / (2 * half); return pt(o.x + radius * Math.cos(w), o.y + radius * Math.sin(w)); });
  const ring = [c, ...arc]; return { outer: signedArea(ring) < 0 ? ring.reverse() : ring, holes: [] };
}

/** A street line turns at a corner where it turns by at least this much (degrees); less is a bend. */
const CORNER_TURN = 30;

/**
 * Sight triangles: at each corner of a block within `reach` of a junction, the land between the corner and the points `leg`
 * metres back from it along each street line. Corners at the site's own vertices are left alone. The pieces lie inside the
 * blocks, so blocks and right-of-way still tile the site once they are added to the right-of-way.
 */
export function sightTriangles(site: Polygon, row: readonly Polygon[], at: readonly Pt[], leg: number, reach: number): Polygon[] {
  if (!(leg > 0) || !at.length) return [];
  const raw = difference([site], row), out: Polygon[] = [];
  for (const { outer: ring } of raw) for (let i = 0; i < ring.length; i++) {
    const c = ring[i]!, n = ring.length, before = ring[(i + n - 1) % n]!, after = ring[(i + 1) % n]!;
    const ax = c.x - before.x, ay = c.y - before.y, bx = after.x - c.x, by = after.y - c.y;
    // Rings run counter-clockwise, so a corner that sticks out turns left.
    if ((Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI < CORNER_TURN) continue;
    if (!at.some((j) => Math.hypot(c.x - j.x, c.y - j.y) <= reach) || site.outer.some((v) => Math.hypot(v.x - c.x, v.y - c.y) < 1e-4)) continue;
    /** The street line from the corner, one way round, `leg` metres long. */
    const back = (step: number): Pt[] => {
      const line: Pt[] = [];
      for (let k = i, left = leg, m = 0; m < n; m++, k = (k + step + n) % n) {
        const p = ring[k]!, q = ring[(k + step + n) % n]!, l = Math.hypot(q.x - p.x, q.y - p.y);
        if (l >= left) { line.push(pt(p.x + ((q.x - p.x) * left) / l, p.y + ((q.y - p.y) * left) / l)); break; }
        line.push(q);
        left -= l;
      }
      return line;
    };
    out.push({ outer: [...back(-1).reverse(), c, ...back(1)], holes: [] });
  }
  return out.length ? intersection(out, raw) : [];
}
