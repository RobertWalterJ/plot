/**
 * Road network generator, user-guided (SPEC section 6.2). The user sketches
 * centrelines; this snaps their ends to other centrelines and to the site
 * boundary, builds right-of-way polygons at the width the ruleset gives for
 * each road class, and cuts the site into blocks.
 *
 * Pure function. The snap distance is a drawing tolerance, not a standard.
 */
import {
  bufferLine, closestOnSegment, despike, difference, halfPlane, intersection, lineLength, offset, polygon, polygonArea, pt, totalArea, union,
  type Polygon, type Pt,
  steady,
} from '../../geometry/index.ts';
import { isLine } from '../../geometry/width.ts';
import { subtractNear } from '../../geometry/spatial.ts';
import { check, resolve, resolveIfApplicable, type LoadedRuleset, type Requirement, type ResolveOptions, type Violation } from '../../rules/index.ts';
import { fillet, leastSampledRadius, minCurveRadius, reverseCurveTangents, sampleAlignment, type Alignment, type ArcElement } from '../../geometry/alignment.ts';
import { backFromEnd, circlePolygon, cornerPieces, sightTriangles, distanceToRing } from './ends.ts';

/** Drawing settings, not standards (OPEN_QUESTIONS Y61): metres along the street for each metre a side narrows, and the most the street may turn there (degrees). */
const TAPER = { run: 15, straight: 25 };
/** A right-of-way piece no larger than this is rounding, not street (m2): the limit the partition tests allow. */
const NO_AREA = 1e-6;
/** Part of a street corner lost to land to keep clear that is worth telling the person about (m2). */
const CORNER_LOST = 1;

export interface Centreline {
  id: string;
  points: Pt[];
  roadClass: string;
  /** Round the corners of `points` with circular curves of this radius (m). Absent or 0 keeps the polyline as drawn. */
  corner?: number;
  /** Its corners are right-angle street bends, held to the bend standard and not to the least curve radius. */
  bend?: boolean;
  /** Give each free (unjoined, off-boundary) end a turning circle sized by the ruleset. */
  culDeSac?: boolean;
  /** The end on the site boundary is a future connection to neighbouring land (SPEC 4.4): it takes a temporary turning area inside the site and a label on the plan. */
  futureConnection?: boolean;
  /** An existing right-of-way kept as a street (SPEC 21.12): its width as surveyed, a survey fact, used in place of the ruleset width. The ruleset requirement is still reported. */
  existingWidth?: number | null;
  /** A width the person set for this street alone (m), in place of the ruleset width. The ruleset requirement is still reported. */
  ownWidth?: number;
}

/** The middle of an arc. */
const alongArc = (e: ArcElement): Pt => { const a = e.start + e.sweep / 2; return pt(e.centre.x + e.radius * Math.cos(a), e.centre.y + e.radius * Math.sin(a)); };

/** A turning circle at a dead end. */
export interface Bulb {
  roadId: string;
  end: 'start' | 'end';
  centre: Pt;
  /** Radii as drawn, before any clipping by the site edge. */
  streetLineRadius: number;
  curbRadius: number;
  /** Radius to the street line that actually fits inside the site. */
  fittedStreetLineRadius: number;
  /** A temporary turning area at a future connection on the site boundary (SPEC 4.4), not a permanent court. */
  temporary?: boolean;
}

/** Standards the generator can check where a ruleset has them. Absent from every ruleset today for Toronto: reported, never passed. */
export const OPTIONAL_STANDARDS: { ruleId: string; title: string }[] = [
  { ruleId: 'road.centreline.radius.min', title: 'Minimum centreline radius' },
  { ruleId: 'road.reverseCurve.tangent.min', title: 'Minimum tangent between reverse curves' },
  { ruleId: 'road.intersection.angle.min', title: 'Minimum intersection angle' },
  { ruleId: 'road.intersection.spacing.min', title: 'Minimum intersection spacing' },
  { ruleId: 'road.culdesac.length.max', title: 'Maximum cul-de-sac length' },
  { ruleId: 'road.culdesac.radius.curb', title: 'Cul-de-sac radius to curb' },
  { ruleId: 'road.curbReturn.radius.min', title: 'Curb return radius' },
];

/** An arc this close to a turning circle touches it (m). */
const TOUCHES = 0.5;

/** Where a municipality states the same thing for each class of street. */
const SAME_AS: Record<string, string> = { 'road.curbReturn.radius.min': 'street.corner.radius', 'road.centreline.radius.min': 'street.curve.radius' };

export interface UncheckedStandard { ruleId: string; title: string; reason: string }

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
  /** Design choice for the right-of-way corner radius at junctions (m); defaults to the ruleset's curb return minimum. */
  curbReturnRadius?: number;
  /** Radius of the street line at corners where the ruleset has neither a sight triangle nor a corner radius (m). Absent leaves them square. */
  streetLineCorner?: number;
  /** Street corners are read so that a hair's difference in the land does not lose one (SPEC 26.17). */
  steady?: boolean;
  /** Street corners are drawn about their own middle (SPEC 26.20): one of the two starts of `allocateAll`. */
  evenCorners?: boolean;
  /**
   * Land that leaves the blocks (SPEC 21.13): conveyed widenings, reserves and daylight triangles, limit-line areas
   * and rights-of-way kept as through-ways. Survey facts, not standards. Reported back as `excluded`.
   */
  exclusions?: Polygon[];
  /** Land no street may enter (no-build areas): corner rounding stops at its edge. A street drawn across it is still drawn: that is the person's choice. */
  keepOut?: Polygon[];
  /** Land to keep clear (natural hazards, protected land), and the classes of street whose right-of-way stops at its edge where the street only ends in it. A street that crosses it, or runs beside it, stays as drawn. */
  stopAt?: { land: Polygon[]; classes: string[] };
}

export interface RoadSegment {
  id: string;
  roadClass: string;
  width: number;
  requirement: Requirement;
  /** The centreline as a polyline, with any corner curves sampled. */
  centreline: Pt[];
  /** Tangents and curves, when the street has corner curves. */
  alignment?: Alignment;
  /** Smallest curve radius, read from the points where the street is stored point by point, or null for a street with no curve. */
  minRadius: number | null;
  /** The tightest right-angle bend: its outside street line radius. */
  bendRadius?: number;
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
  /** The parts of the site taken out by `exclusions` (not right-of-way, not block). Site = row + blocks + remnants + excluded. */
  excluded: Polygon[];
  junctions: Junction[];
  bulbs: Bulb[];
  /** Streets whose right-of-way stops at land to keep clear, short of where the street is drawn to (m2 not taken). */
  stopped?: { roadId: string; at: Pt; area: number }[];
  /** Corners between streets that land to keep clear lies over: the part of the corner left out, so the street line steps in there (SPEC 4.6). */
  blocked?: { at: Pt; roadIds: string[]; land: Polygon[] }[];
  /** Radius used to round the right-of-way at junctions, or null when none was (no standard loaded). */
  cornerRadius: number | null;
  /** Standards no loaded ruleset has: "not checked", never "passed". */
  unchecked: UncheckedStandard[];
  metrics: { siteArea: number; roadArea: number; roadPercent: number; blockArea: number; blocks: number; roadLength: number };
  violations: Violation[];
  notes: string[];
}

/** How far from its end, in street widths, the right-of-way of a street may be cut back at land to keep clear. A drawing tolerance. */
const STOP_REACH = 1.5;

export function generateRoads(input: RoadInput): RoadResult {
  const { site, rules } = input;
  const snap = input.snapDistance ?? 2;
  const opts = input.resolveOptions ?? {};
  const notes: string[] = [];
  const violations: Violation[] = [];

  const alignments = new Map<string, Alignment>();
  const lines = input.centrelines.filter((c) => c.points.length >= 2).map((c) => {
    let points = c.points.map((p) => pt(p.x, p.y));
    if ((c.corner ?? 0) > 0 && points.length >= 3) {
      const al = fillet(points, c.corner!).alignment;
      alignments.set(c.id, al);
      points = sampleAlignment(al);
    }
    return { ...c, points, free: [true, true] as [boolean, boolean], trim: [null, null] as [Pt | null, Pt | null], joined: [false, false] as [boolean, boolean] };
  });
  const junctions: Junction[] = [];
  const entries: Pt[] = [];

  // Snap each end: to another centreline first, then to the site boundary.
  for (const line of lines) {
    for (const end of [0, line.points.length - 1]) {
      const p = line.points[end]!;
      // A street passing through the point comes before one that also ends there: two side streets across from each other
      // both end on the street between them, and are cut back to it, not to each other.
      let best: { pt: Pt; dist: number; id: string; dir: Pt; tip: boolean } | null = null;
      for (const other of lines) {
        if (other === line) continue;
        for (let i = 0; i + 1 < other.points.length; i++) {
          const a = other.points[i]!, b = other.points[i + 1]!;
          const c = closestOnSegment(p, a, b);
          if (c.dist > snap) continue;
          const tip = [other.points[0]!, other.points[other.points.length - 1]!].some((q) => Math.hypot(q.x - c.pt.x, q.y - c.pt.y) <= snap);
          if (!best || (best.tip && !tip) || (best.tip === tip && c.dist < best.dist)) best = { pt: c.pt, dist: c.dist, id: other.id, dir: pt(b.x - a.x, b.y - a.y), tip };
        }
      }
      if (best) {
        // Near the other street's own end, the two ends meet there.
        const o = lines.find((l) => l.id === best!.id && l !== line)!, tip = [o.points[0]!, o.points[o.points.length - 1]!].find((q) => Math.hypot(q.x - best!.pt.x, q.y - best!.pt.y) <= snap && Math.hypot(q.x - p.x, q.y - p.y) <= snap);
        if (tip) best.pt = pt(tip.x, tip.y);
        line.points[end] = best.pt;
        line.free[end === 0 ? 0 : 1] = false;
        line.joined[end === 0 ? 0 : 1] = true;
        line.trim[end === 0 ? 0 : 1] = best.dir;
        const nb = line.points[end === 0 ? 1 : end - 1]!;
        junctions.push({ at: best.pt, ids: [line.id, best.id], angle: angleBetween(pt(nb.x - best.pt.x, nb.y - best.pt.y), best.dir) });
        entries.push(best.pt);
        continue;
      }
      const ring = site.outer;
      let edge: { pt: Pt; dist: number } | null = null;
      for (let i = 0; i < ring.length; i++) {
        const c = closestOnSegment(p, ring[i]!, ring[(i + 1) % ring.length]!);
        if (c.dist <= snap && (!edge || c.dist < edge.dist)) edge = c;
      }
      if (edge) { line.points[end] = edge.pt; line.free[end === 0 ? 0 : 1] = false; entries.push(edge.pt); }
    }
  }

  // Ends that meet each other with no street passing through are not a T: neither is trimmed at the other's centreline,
  // and the outside of the corner between the two straightest is filled in. Only two ends is a bend, not a junction.
  const bends: { at: Pt; a: number; b: number; from: Pt; to: Pt }[] = [];
  const atEnd = (l: { points: Pt[] }, p: Pt) => ([0, l.points.length - 1] as const).filter((k) => Math.hypot(l.points[k]!.x - p.x, l.points[k]!.y - p.y) < SAME_JUNCTION);
  for (const j of [...junctions]) {
    const ends = lines.flatMap((l, i) => atEnd(l, j.at).map((k) => ({ i, k, next: l.points[k === 0 ? 1 : k - 1]! })));
    if (ends.length < 2 || legsAt(j.at, lines) !== ends.length) continue;
    for (const e of ends) lines[e.i]!.trim[e.k === 0 ? 0 : 1] = null;
    if (!bends.some((b) => Math.hypot(b.at.x - j.at.x, b.at.y - j.at.y) < SAME_JUNCTION)) {
      let pick: { x: (typeof ends)[number]; y: (typeof ends)[number]; cos: number } | null = null;
      for (const [n, x] of ends.entries()) for (const y of ends.slice(n + 1)) {
        const u = pt(x.next.x - j.at.x, x.next.y - j.at.y), v = pt(y.next.x - j.at.x, y.next.y - j.at.y);
        const cos = steady((u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1));
        if (!pick || cos < pick.cos) pick = { x, y, cos };
      }
      bends.push({ at: j.at, a: pick!.x.i, b: pick!.y.i, from: pick!.x.next, to: pick!.y.next });
    }
    if (ends.length === 2) junctions.splice(junctions.indexOf(j), 1);
  }

  // Crossings in the middle of lines (four-way junctions).
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    for (const x of crossings(lines[i]!.points, lines[j]!.points)) {
      if (!junctions.some((k) => Math.hypot(k.at.x - x.at.x, k.at.y - x.at.y) < 1e-6)) junctions.push({ ...x, ids: [lines[i]!.id, lines[j]!.id] });
    }
  }

  // Turning circles at free ends.
  const bulbs: Bulb[] = [];
  const bulbRow = new Map<string, Polygon[]>();
  const has = (id: string) => rules.rules.has(id);
  const wantsBulb = lines.some((l) => l.culDeSac);
  const bulbRules = has('road.culdesac.radius.streetline') && has('road.culdesac.radius.curb') && has('road.culdesac.boulevard.width');
  if (wantsBulb && !bulbRules) notes.push('Cul-de-sac ends need a turning circle standard (street line radius, curb radius, boulevard); none is loaded, so those ends are left square. Pick road standards that include one, such as Toronto DIPS.');

  const stopped: NonNullable<RoadResult['stopped']> = [];
  /** Room round a point: to the site edge, or to land cut out of the site. */
  const clearOf = (p: Pt) => Math.min(...[site.outer, ...site.holes].map((r) => distanceToRing(p, r)));
  const roads: RoadSegment[] = lines.map((line) => {
    const requirement = resolve(rules, 'road.row.width', { roadClass: line.roadClass }, opts);
    const width = line.existingWidth && line.existingWidth > 0 ? line.existingWidth : line.ownWidth && line.ownWidth > 0 ? line.ownWidth : requirement.value;
    const circle = !bulbRules ? null : ['streetline', 'curb'].map((k) => resolveIfApplicable(rules, `road.culdesac.radius.${k}`, { roadClass: line.roadClass }, opts)).every((x) => x) && resolveIfApplicable(rules, 'road.culdesac.boulevard.width', { roadClass: line.roadClass }, opts);
    if (bulbRules && !circle && (line.culDeSac || line.futureConnection)) notes.push(`These road standards have no turning circle for a street of class ${line.roadClass}, so its end is left square.`);
    let pts = line.points;
    const extra: Polygon[] = [];
    if (line.culDeSac && circle) {
      const R = resolve(rules, 'road.culdesac.radius.streetline', { roadClass: line.roadClass }, opts);
      const C = resolve(rules, 'road.culdesac.radius.curb', { roadClass: line.roadClass }, opts);
      const B = resolve(rules, 'road.culdesac.boulevard.width', { roadClass: line.roadClass }, opts);
      (['start', 'end'] as const).forEach((which, k) => {
        if (!line.free[k]) return;
        const cut = backFromEnd(pts, R.value, which);
        const fitted = Math.min(R.value, clearOf(cut.at));
        bulbs.push({ roadId: line.id, end: which, centre: cut.at, streetLineRadius: R.value, curbRadius: C.value, fittedStreetLineRadius: fitted });
        extra.push(...intersection([circlePolygon(cut.at, R.value)], [site]));
        pts = cut.kept.length >= 2 ? cut.kept : pts;
        const fit = fitted - 0; // street line radius that fits
        const vS = check(R, fit, `${line.id}:${which}`); if (vS) violations.push(vS);
        const vC = check(C, fit - B.value, `${line.id}:${which}`); if (vC) violations.push(vC);
      });
    }
    // A future connection: the end on the site boundary keeps running to it, with a temporary turning area inside the site.
    if (line.futureConnection && (circle || (bulbRules && has('road.culdesac.temporary.radius.streetline')))) {
      // A temporary circle has its own radii where the ruleset gives them.
      const own = (id: string) => (has(`road.culdesac.temporary.radius.${id}`) ? `road.culdesac.temporary.radius.${id}` : `road.culdesac.radius.${id}`);
      const R = resolve(rules, own('streetline'), { roadClass: line.roadClass }, opts);
      const C = resolve(rules, own('curb'), { roadClass: line.roadClass }, opts);
      (['start', 'end'] as const).forEach((which, k) => {
        if (line.free[k] || line.joined[k]) return;
        const cut = backFromEnd(pts, R.value, which);
        bulbs.push({ roadId: line.id, end: which, centre: cut.at, streetLineRadius: R.value, curbRadius: C.value, fittedStreetLineRadius: Math.min(R.value, clearOf(cut.at)), temporary: true });
        extra.push(...intersection([circlePolygon(cut.at, R.value)], [site]));
      });
    }
    if (line.futureConnection && !bulbRules) notes.push('A future connection needs a turning circle standard for its temporary turning area; none is loaded, so the end is left square.');
    // Extend ends that sit on the site boundary so the square-cut end clears an oblique edge.
    pts = extendBoundaryEnds(pts, site, width);
    let body = bufferLine(pts, width / 2);
    // A street that ends on another street stops at that street's centreline, so a skewed end cannot poke out of the far side.
    ([0, 1] as const).forEach((k) => {
      const dir = line.trim[k];
      if (!dir) return;
      const at = k === 0 ? line.points[0]! : line.points[line.points.length - 1]!;
      const nb = k === 0 ? line.points[1]! : line.points[line.points.length - 2]!;
      const left = dir.x * (nb.y - at.y) - dir.y * (nb.x - at.x) > 0;
      const far = pt(at.x + dir.x, at.y + dir.y);
      // Only near this end: a half-plane reaching across the site would also cut the far arm of a street that loops back (a crescent).
      const beyond = intersection([left ? halfPlane(far, at) : halfPlane(at, far)], [circlePolygon(at, 2 * width)]);
      body = difference(body, beyond);
    });
    let row = intersection(union(body, extra), [site]);
    if (input.stopAt?.land.length && input.stopAt.classes.includes(line.roadClass)) for (const over of intersection(row, input.stopAt.land)) {
      const end = [line.points[0]!, line.points[line.points.length - 1]!].find((e) => over.outer.every((q) => Math.hypot(q.x - e.x, q.y - e.y) <= STOP_REACH * width));
      if (!end || polygonArea(over) < 0.01) continue;
      const left = difference(row, [over]).filter((q) => polygonArea(q) > 0.01);
      // Taken off only where the street still runs in one piece: otherwise it crosses the land.
      if (left.length !== 1) continue;
      row = left;
      stopped.push({ roadId: line.id, at: end, area: polygonArea(over) });
    }
    if (extra.length) bulbRow.set(line.id, extra);
    const al = alignments.get(line.id);
    return { id: line.id, roadClass: line.roadClass, width, requirement, centreline: line.points, alignment: al, minRadius: al && !line.bend ? minCurveRadius(al) : !al && !line.bend ? leastSampledRadius(line.points) : null, ...(al && line.bend && minCurveRadius(al) !== null ? { bendRadius: minCurveRadius(al)! + width / 2 } : {}), length: lineLength(line.points), row };
  });

  // The corner where two ends meet, as one street of the narrower width running a street's width each way.
  const cornerOf = (b: (typeof bends)[number]): Polygon[] => {
    const w = Math.min(roads[b.a]!.width, roads[b.b]!.width);
    const toward = (q: Pt) => { const l = Math.hypot(q.x - b.at.x, q.y - b.at.y) || 1, f = Math.min(1, w / l); return pt(b.at.x + (q.x - b.at.x) * f, b.at.y + (q.y - b.at.y) * f); };
    return intersection([...bufferLine([toward(b.from), b.at, toward(b.to)], w / 2), ...outerCorner(b, roads[b.a]!.width / 2, roads[b.b]!.width / 2)], [site]);
  };
  const corners = bends.flatMap(cornerOf);
  // One street in two classes: the wider right-of-way narrows over a short length past the point where they meet, so the
  // street line has no step in it for a lot to run into.
  const taperOf = (b: (typeof bends)[number]): Polygon[] => {
    const [wide, thin] = roads[b.a]!.width >= roads[b.b]!.width ? [b.a, b.b] : [b.b, b.a], more = (roads[wide]!.width - roads[thin]!.width) / 2;
    const u = wide === b.a ? b.from : b.to, v = wide === b.a ? b.to : b.from, turn = angleBetween(pt(b.at.x - u.x, b.at.y - u.y), pt(v.x - b.at.x, v.y - b.at.y));
    if (more <= 0 || turn > TAPER.straight || (v.x - b.at.x) * (b.at.x - u.x) + (v.y - b.at.y) * (b.at.y - u.y) <= 0) return [];
    const line = lines[thin]!.points, path = Math.hypot(line[0]!.x - b.at.x, line[0]!.y - b.at.y) < SAME_JUNCTION ? line : [...line].reverse();
    // It ends before the street turns, so a corner keeps its own shape.
    let ahead = 0;
    for (let i = 0; i + 1 < path.length && angleBetween(pt(v.x - b.at.x, v.y - b.at.y), pt(path[i + 1]!.x - path[i]!.x, path[i + 1]!.y - path[i]!.y)) <= TAPER.straight; i++) ahead += Math.hypot(path[i + 1]!.x - path[i]!.x, path[i + 1]!.y - path[i]!.y);
    const long = Math.min(more * TAPER.run, ahead / 2);
    // Along a curve the taper follows the street: its edges turn where the street does, so the street line has no step.
    // It keeps the full width past the square end of the wider street, on the inside of the turn, before it narrows.
    const hold = Math.min(long / 2, roads[wide]!.width * Math.tan((turn * Math.PI) / 360));
    const at: { p: Pt; s: number }[] = [{ p: path[0]!, s: 0 }];
    for (let i = 0; i + 1 < path.length && at[at.length - 1]!.s < long - SAME_JUNCTION; i++) {
      const p = path[i]!, q = path[i + 1]!, l = Math.hypot(q.x - p.x, q.y - p.y), gone = at[at.length - 1]!.s;
      if (l < SAME_JUNCTION) continue;
      const run = Math.min(l, long - gone);
      if (hold > gone + SAME_JUNCTION && hold < gone + run - SAME_JUNCTION) at.push({ p: pt(p.x + ((q.x - p.x) / l) * (hold - gone), p.y + ((q.y - p.y) / l) * (hold - gone)), s: hold });
      at.push({ p: pt(p.x + ((q.x - p.x) / l) * run, p.y + ((q.y - p.y) / l) * run), s: gone + run });
    }
    if (at.length < 2 || long <= 0) return [];
    const dirs = at.slice(1).map((q, i) => { const o = at[i]!, l = q.s - o.s; return pt((q.p.x - o.p.x) / l, (q.p.y - o.p.y) / l); });
    // It starts a little way back along the wider street, so nothing is left open where the two meet at a slight angle.
    const l0 = Math.hypot(b.at.x - u.x, b.at.y - u.y), into = pt((b.at.x - u.x) / l0, (b.at.y - u.y) / l0), h0 = roads[wide]!.width / 2, back = Math.min(h0, l0);
    const start = (side: 1 | -1) => pt(b.at.x - into.x * back + into.y * h0 * side, b.at.y - into.y * back - into.x * h0 * side);
    dirs.unshift(into);
    const edge = (side: 1 | -1) => at.map(({ p, s }, i) => {
      const a = dirs[i]!, b = dirs[Math.min(dirs.length - 1, i + 1)]!, mitre = (1 + a.x * b.x + a.y * b.y) / 2, h = ((roads[thin]!.width / 2 + more * Math.min(1, (long - s) / (long - hold))) * side) / mitre;
      return pt(p.x + ((a.y + b.y) / 2) * h, p.y - ((a.x + b.x) / 2) * h);
    });
    const out = [polygon([start(1), ...edge(1), ...edge(-1).reverse(), start(-1)])];
    return intersection(out, [site]);
  };
  const tapers = bends.flatMap(taperOf);
  // What is added to the streets where they meet stays off land to keep clear: the tapers and corners here, the rounding below.
  const keepOut = (input.keepOut ?? []).filter((p) => p.outer.length >= 3);
  const added = [...corners, ...tapers], streets0 = keepOut.length ? union(roads.flatMap((r) => r.row)) : [];
  const blocked = keepOut.length ? bends.flatMap((b) => {
    const land = difference(intersection([...cornerOf(b), ...taperOf(b)], keepOut), streets0).filter((q) => polygonArea(q) > CORNER_LOST);
    return land.length ? [{ at: b.at, roadIds: [roads[b.a]!.id, roads[b.b]!.id], land }] : [];
  }) : [];
  let rowUnion = union(roads.flatMap((r) => r.row), keepOut.length && added.length ? difference(added, keepOut) : added);

  // Round the right-of-way at junctions with the curb return radius (design choice held within the ruleset's range).
  const rounded = (pieces: Polygon[]) => { const own = keepOut.length ? difference(pieces, keepOut) : pieces; if (own.length) rowUnion = union(rowUnion, own); };
  let cornerRadius: number | null = null;
  // The inside of a right-angle bend is a corner too.
  const elbows = lines.filter((l) => l.bend).flatMap((l) => (alignments.get(l.id)?.elements ?? []).flatMap((e) => (e.kind === 'arc' ? [alongArc(e)] : [])));
  if (has('road.sightTriangle.leg')) {
    // A sight triangle at each corner, by the classes of the two streets. At the edge of the site the street met is taken as one of the same class.
    const classOf = new Map(roads.map((r) => [r.id, r.roadClass])), widest = Math.max(0, ...roads.map((r) => r.width)), legs = new Map<number, Pt[]>();
    const want = (at: Pt, a: string, b: string) => { const leg = resolveIfApplicable(rules, 'road.sightTriangle.leg', { roadClass: a, other: b }, opts)?.value; if (leg) legs.set(leg, [...(legs.get(leg) ?? []), at]); };
    for (const j of junctions) want(j.at, classOf.get(j.ids[0]!) ?? '', classOf.get(j.ids[1] ?? j.ids[0]!) ?? '');
    for (const at of entries) if (!junctions.some((j) => Math.hypot(j.at.x - at.x, j.at.y - at.y) < 1e-6)) { const r = roads.find((x) => [x.centreline[0]!, x.centreline[x.centreline.length - 1]!].some((q) => Math.hypot(q.x - at.x, q.y - at.y) < snap)); if (r) want(at, r.roadClass, r.roadClass); }
    for (const at of elbows) if (input.streetLineCorner) { const reach = widest + 2 * input.streetLineCorner; rounded(cornerPieces(site, rowUnion, [at], input.streetLineCorner, reach, input.steady, input.evenCorners).filter((q) => !junctions.some((j) => q.outer.some((v) => Math.hypot(v.x - j.at.x, v.y - j.at.y) < widest)))); }
    for (const [leg, at] of legs) rounded(sightTriangles(site, rowUnion, at, leg, widest + 2 * leg));
    cornerRadius = legs.size ? Math.max(...legs.keys()) : null;
  } else if (has('road.curbReturn.radius.min')) {
    const minReq = resolve(rules, 'road.curbReturn.radius.min', {}, opts);
    const maxReq = has('road.curbReturn.radius.max') ? resolve(rules, 'road.curbReturn.radius.max', {}, opts) : null;
    cornerRadius = input.curbReturnRadius ?? minReq.value;
    const vMin = check(minReq, cornerRadius, 'junctions'); if (vMin) violations.push(vMin);
    const vMax = maxReq ? check(maxReq, cornerRadius, 'junctions') : null; if (vMax) violations.push(vMax);
    const widest = Math.max(0, ...roads.map((r) => r.width));
    rounded(cornerPieces(site, rowUnion, [...junctions.map((j) => j.at), ...entries, ...elbows], cornerRadius, widest + 2 * cornerRadius, input.steady, input.evenCorners));
  } else if (input.streetLineCorner) {
    cornerRadius = input.streetLineCorner;
    rounded(cornerPieces(site, rowUnion, [...junctions.map((j) => j.at), ...entries, ...elbows], cornerRadius, Math.max(0, ...roads.map((r) => r.width)) + 2 * cornerRadius, input.steady, input.evenCorners));
  }
  // Where the street line widens into a turning circle: an arc touching both (so a corner that does not reach the circle is not one of these), of the ruleset's radius (Toronto DIPS-5), or the corner radius where it gives none.
  const shoulder = has('road.culdesac.transition.radius.streetline') ? resolve(rules, 'road.culdesac.transition.radius.streetline', {}, opts).value : cornerRadius;
  if (shoulder && bulbs.length) {
    const wide = Math.max(...bulbs.map((b) => b.streetLineRadius)), centres = bulbs.map((b) => b.centre), sight = has('road.sightTriangle.leg');
    // An arc piece can run on along the street line as a hair, as far as the next corner. Corners cut as sight triangles must stay straight, so there only the part near its circle is taken.
    const arcs = cornerPieces(site, rowUnion, centres, shoulder, sight ? wide + TOUCHES : wide + 2 * shoulder, input.steady, input.evenCorners);
    if (arcs.length) rounded(sight ? intersection(arcs, union(centres.map((c, i) => circlePolygon(c, bulbs[i]!.streetLineRadius + 2 * shoulder)))) : arcs);
  }
  // Open the blocks (shrink, then grow back) so slivers narrower than the
  // drawing tolerance, where a street meets the boundary at a glancing angle,
  // split off as remnants instead of joining blocks together.
  const raw = difference([site], rowUnion);
  const half = (input.sliverWidth ?? 0.5) / 2;
  // What rounding leaves along a boundary is no piece of land: it goes to the street beside it.
  const pieces = (half > 0 ? intersection(offset(offset(raw, -half), half), raw) : raw).filter((p) => !isLine(p));
  // Slivers are reported as remnants; specks under 0.01 m2 left by the mitred offsets are dropped.
  const cut = half > 0 ? difference(raw, pieces) : [];
  const slivers = cut.filter((p) => polygonArea(p) >= 0.01);
  // The right-of-way is then taken as what blocks and remnants leave of the site, so the three tile it exactly (specks included).
  // That can leave a spike of no width along the site boundary, or a piece of no area, which would read as street frontage.
  rowUnion = difference([site], [...pieces, ...slivers]).map(despike).filter((p) => p.outer.length >= 3 && polygonArea(p) > NO_AREA);
  const minBlock = input.minBlockArea ?? 0;
  // Exclusions leave the blocks: each piece loses the excluded land near it.
  const ex = (input.exclusions ?? []).filter((p) => p.outer.length >= 3);
  const kept = ex.length ? subtractNear(pieces, ex).filter((p) => polygonArea(p) >= 0.01) : pieces;
  const excluded = ex.length ? difference(pieces, kept) : [];
  if (ex.length && totalArea(excluded) > 0.01) notes.push(`${(totalArea(excluded)).toFixed(0)} m\u00b2 of conveyed land, limit areas and kept through-ways is left out of the blocks.`);
  const blocks = kept.filter((p) => polygonArea(p) >= minBlock);
  const remnants = [...kept.filter((p) => polygonArea(p) < minBlock), ...slivers];

  const strips = remnants.filter((p) => polygonArea(p) > 1);
  if (strips.length) notes.push(`${strips.length} narrow piece${strips.length === 1 ? '' : 's'} of land beside the streets, ${Math.round(totalArea(strips))} m\u00b2 together, ${strips.length === 1 ? 'is' : 'are'} too small for a block and in no lot. Add the land to the street or to a neighbouring lot, or move the street.`);

  // Optional checks, only where the ruleset has them.
  for (const j of rules.rules.has('road.intersection.angle.min') ? junctions : []) {
    const req = resolveIfApplicable(rules, 'road.intersection.angle.min', {}, opts);
    if (req && j.angle < req.value - 1e-9) {
      violations.push({ ruleId: req.ruleId, title: req.title, citation: req.citation, comparator: 'min', unit: 'degrees', required: req.value, provided: j.angle, delta: j.angle - req.value, geometryRef: j.ids.join('+') });
    }
  }
  // Every four-way intersection is flagged for a traffic control review; no warrant threshold is applied (SPEC 6.3, OPEN_QUESTIONS Y4).
  violations.push(...trafficControlChecks(lines, junctions));
  // Standards that only some rulesets carry. Where none is loaded the result says so, rather than passing.
  const unchecked: UncheckedStandard[] = OPTIONAL_STANDARDS.filter((o) => !has(o.ruleId) && !has(SAME_AS[o.ruleId] ?? '')).map((o) => ({ ...o, reason: 'not checked: no standard loaded' }));
  for (const r of roads) {
    if (has('road.centreline.radius.min') && r.minRadius !== null) {
      const req = resolveIfApplicable(rules, 'road.centreline.radius.min', { roadClass: r.roadClass }, opts);
      const v = req && check(req, r.minRadius, r.id); if (v) violations.push(v);
    }
    if (has('road.reverseCurve.tangent.min') && r.alignment) {
      const req = resolveIfApplicable(rules, 'road.reverseCurve.tangent.min', { roadClass: r.roadClass }, opts);
      for (const t of req ? reverseCurveTangents(r.alignment) : []) { const v = check(req!, t.length, r.id); if (v) violations.push(v); }
    }
    if (has('road.culdesac.length.max') && bulbs.some((b) => b.roadId === r.id) && junctions.some((j) => j.ids.includes(r.id))) {
      const req = resolveIfApplicable(rules, 'road.culdesac.length.max', { roadClass: r.roadClass }, opts);
      const v = req && check(req, r.length, r.id); if (v) violations.push(v);
    }
  }
  if (has('road.intersection.spacing.min')) {
    for (const r of roads) {
      const req = resolveIfApplicable(rules, 'road.intersection.spacing.min', { roadClass: r.roadClass }, opts);
      if (!req) continue;
      const stations = junctions.filter((j) => j.ids.includes(r.id)).map((j) => stationOf(r.centreline, j.at)).sort((a, b) => a - b);
      for (let i = 1; i < stations.length; i++) { const v = check(req, stations[i]! - stations[i - 1]!, r.id); if (v) violations.push(v); }
    }
  }
  if (unchecked.length) notes.push(`Not checked, no standard loaded: ${unchecked.map((u) => u.title.toLowerCase()).join('; ')}.`);
  for (const x of stopped) notes.push(`Needs a decision: street ${x.roadId} is drawn to its end across land to keep clear. Its right-of-way stops at the edge of that land, ${Math.max(1, Math.round(x.area))} m\u00b2 short, so it is not joined there. Joining it needs the approval of the authority for that land, or move the end of the street.`);
  if (roads.some((r) => r.requirement.status !== 'verified')) notes.push('Right-of-way widths come from rules not yet verified against their source.');

  const siteArea = polygonArea(site), roadArea = totalArea(rowUnion), blockArea = totalArea(blocks);
  return {
    roads, row: rowUnion, blocks, remnants, excluded, junctions, bulbs, ...(stopped.length ? { stopped } : {}), ...(blocked.length ? { blocked } : {}), cornerRadius, unchecked,
    metrics: { siteArea, roadArea, roadPercent: (roadArea / siteArea) * 100, blockArea, blocks: blocks.length, roadLength: roads.reduce((s, r) => s + r.length, 0) },
    violations, notes,
  };
}

/** Distance along a polyline to the point nearest `p`. */
/** The outside of a corner between two streets, whatever their widths: out to where their own two street lines meet, so neither stops in a step. */
function outerCorner(b: { at: Pt; from: Pt; to: Pt }, ha: number, hb: number): Polygon[] {
  const unit = (p: Pt) => { const l = Math.hypot(p.x - b.at.x, p.y - b.at.y) || 1; return pt((p.x - b.at.x) / l, (p.y - b.at.y) / l); };
  const u = unit(b.from), v = unit(b.to), sin = u.x * v.y - u.y * v.x, cos = u.x * v.x + u.y * v.y;
  // A street with no length there has no side.
  if (Math.hypot(u.x, u.y) < 0.5 || Math.hypot(v.x, v.y) < 0.5) return [];
  // Near enough straight, the wider one narrows past the point instead. Doubling back, the lines meet too far off to be a corner.
  if (angleBetween(u, v) <= TAPER.straight || (cos > 0 && Math.abs(sin) < Math.SQRT1_2)) return [];
  // The outside of the corner is the side away from both streets.
  const side = sin > 0 ? 1 : -1, na = pt(u.y * side, -u.x * side), nb = pt(-v.y * side, v.x * side);
  const a = pt(b.at.x + na.x * ha, b.at.y + na.y * ha), z = pt(b.at.x + nb.x * hb, b.at.y + nb.y * hb), t = ((z.x - a.x) * v.y - (z.y - a.y) * v.x) / sin;
  const ring = [b.at, a, pt(a.x + u.x * t, a.y + u.y * t), z];
  return [polygon(side > 0 ? ring.reverse() : ring)];
}

function stationOf(points: readonly Pt[], p: Pt): number {
  let best = { d: Infinity, s: 0 }, run = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, b = points[i + 1]!, c = closestOnSegment(p, a, b);
    if (c.dist < best.d) best = { d: c.dist, s: run + Math.hypot(c.pt.x - a.x, c.pt.y - a.y) };
    run += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return best.s;
}

function angleBetween(u: Pt, v: Pt): number {
  const a = Math.abs(Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y)) * (180 / Math.PI);
  return Math.min(a, 180 - a);
}

export const TRAFFIC_CONTROL_CITATION = {
  document: 'Plot SPEC.md',
  clause: '6.3; OPEN_QUESTIONS Y4',
  text: 'Each four-way intersection is flagged for review of traffic control (all-way stop or signal warrant). No warrant threshold is applied.',
};
export const TRAFFIC_CONTROL_MESSAGE = 'Four-way intersection: traffic control to be reviewed (all-way stop or signal warrant)';
/** Junctions closer than this are one intersection (m): a drawing tolerance, not a standard. */
const SAME_JUNCTION = 1e-3;

/** Street legs that meet at a point: two for a line passing through it, one for a line ending on it. */
function legsAt(p: Pt, lines: readonly { points: Pt[] }[]): number {
  let n = 0;
  for (const l of lines) {
    const a = l.points[0]!, b = l.points[l.points.length - 1]!;
    if (Math.hypot(a.x - p.x, a.y - p.y) < SAME_JUNCTION || Math.hypot(b.x - p.x, b.y - p.y) < SAME_JUNCTION) { n += 1; continue; }
    for (let i = 0; i + 1 < l.points.length; i++) if (closestOnSegment(p, l.points[i]!, l.points[i + 1]!).dist < SAME_JUNCTION) { n += 2; break; }
  }
  return n;
}

/** The advisory `design.junction.trafficControl` on each intersection where four or more legs meet. */
export function trafficControlChecks(lines: readonly { id: string; points: Pt[] }[], junctions: readonly Junction[]): Violation[] {
  const seen: Pt[] = [], out: Violation[] = [];
  for (const j of junctions) {
    if (seen.some((q) => Math.hypot(q.x - j.at.x, q.y - j.at.y) < SAME_JUNCTION)) continue;
    seen.push(j.at);
    const legs = legsAt(j.at, lines);
    if (legs < 4) continue;
    const ids = lines.filter((l) => legsAt(j.at, [l]) > 0).map((l) => l.id);
    out.push({
      ruleId: 'design.junction.trafficControl', title: TRAFFIC_CONTROL_MESSAGE, citation: TRAFFIC_CONTROL_CITATION,
      comparator: 'max', unit: 'count', required: 3, provided: legs, delta: legs - 3, geometryRef: ids.join('+'),
    });
  }
  return out;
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
