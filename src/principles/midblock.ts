/**
 * Mid-block connections (SPEC section 9): pedestrian walkways cut across blocks. They are placed for three reasons:
 *  1. from each pedestrian access point the person set to the nearest street;
 *  2. where a street face runs longer than the maximum block length, until every face that can be split fits;
 *  3. from the end of a cul-de-sac to the next street or park, where that saves a long walk round;
 *  4. on a site planned as a neighbourhood, where one shortens the walk to the centre or a park for enough lots.
 *
 * A walkway joins two places people walk to (a street, a park or a pedestrian access point), never a bare site edge.
 * It is straight, short and close to square at both ends, and clear of the block's corners, so the lots beside it stay
 * regular. The block length and walkway width are the person's inputs (or a pattern preset's); the other limits are
 * design defaults (rulesets/plot-design-defaults/walkways.json). Pure functions.
 */
import walkwayDefaults from '../../rulesets/plot-design-defaults/walkways.json' with { type: 'json' };
import { bounds, bufferLine, closestOnSegment, difference, intersection, pointInPolygon, polygonArea, pt, union, type Polygon, type Pt, steady } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import { buildGraph, distancesFrom, distanceTo, snapToGraph, type NetLine, type Snap } from './network.ts';

export const WALKWAY_DEFAULTS: LoadedRuleset = loadRuleset(walkwayDefaults);
const limitOf = (id: string) => resolve(WALKWAY_DEFAULTS, id).value;

/** A turning circle: its centre and the radius of its street line. */
export interface CourtEnd { at: Pt; radius: number }

/** What the blocks stand among. Without it every block edge counts as a street. */
export interface WalkwayContext {
  /** Street rights-of-way. */
  row: readonly Polygon[];
  /** Parks and other public open space people walk to. */
  parks?: readonly Polygon[];
  /** Street centrelines, to measure the walk a link saves. */
  streets?: readonly NetLine[];
  /** The turning circles at cul-de-sac ends. */
  courtEnds?: readonly CourtEnd[];
  /** Pedestrian access points on the site boundary. */
  entries?: readonly Pt[];
  /** Places worth a shorter walk, each reached at any of its points: the centre, the parks. Paths through parks belong in `streets`. */
  places?: readonly (readonly Pt[])[];
}

export interface MidblockInput {
  blocks: readonly Polygon[];
  maxBlockLength: number;
  walkwayWidth: number;
  /** Longest walkway (m), where the design default does not suit the blocks. */
  maxRun?: number;
  context?: WalkwayContext;
  /** Consecutive edges turning less than this are one block face (degrees). A drawing tolerance. */
  faceTurn?: number;
  /** Safety stop on the number of connections. */
  maxConnections?: number;
}

/** Why a walkway is there. */
export type WalkwayReason = 'entry' | 'block-length' | 'court-link' | 'place-link' | 'land-edge';

export interface MidblockResult {
  blocks: Polygon[];
  /** For each block, the index of the input block it was cut from. */
  from: number[];
  walkways: { id: string; centreline: Pt[]; polygon: Polygon[]; reason?: WalkwayReason }[];
  /** Walkway centrelines run on to the street centrelines, ready for the pedestrian network. */
  lines: NetLine[];
  /** Street faces still longer than the maximum: no walkway across them would lead anywhere within the limits. */
  unsplit: number;
  /** Pedestrian access points no walkway could be drawn from. */
  unjoined: Pt[];
  metrics: { maxBlockLength: number; faces: number; compliantFaces: number; percentCompliant: number };
}

/** A rounded corner: the block edge turns this much (degrees) within this length (m). A turning circle bends less, a street corner more. Drawing settings. */
const CORNER_TURN = 55, CORNER_RUN = 12;
/** Two corners turn alike when they are within this (degrees). */
const TURN_STEP = 0.1;

/** Block faces: runs of edges that turn gently, as polylines. A corner ends a face whether it is sharp or rounded off. */
export function blockFaces(block: Polygon, faceTurn = 20): Pt[][] {
  const r = block.outer;
  const n = r.length;
  if (n < 3) return [];
  const heading = (i: number) => { const a = r[i]!, b = r[(i + 1) % n]!; return Math.atan2(b.y - a.y, b.x - a.x); };
  const signed = (i: number) => { let d = heading(i) - heading((i - 1 + n) % n); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d * 180 / Math.PI; };
  const turns = r.map((_, i) => signed(i)), edge = r.map((p, i) => Math.hypot(r[(i + 1) % n]!.x - p.x, r[(i + 1) % n]!.y - p.y));
  const sharp = new Set([...Array(n).keys()].filter((i) => Math.abs(turns[i]!) >= faceTurn));
  // The turn over the stretch centred on each corner of the ring; a face ends in the middle of a rounded corner.
  const round = turns.map((t, i) => {
    let sum = t;
    for (let k = (i + 1) % n, s = edge[i]!; s <= CORNER_RUN / 2 && k !== i; s += edge[k]!, k = (k + 1) % n) sum += turns[k]!;
    for (let k = (i - 1 + n) % n, s = edge[k]!; s <= CORNER_RUN / 2 && k !== i; k = (k - 1 + n) % n, s += edge[k]!) sum += turns[k]!;
    return Math.abs(sum);
  });
  const order = [...Array(n).keys()].filter((i) => round[i]! >= CORNER_TURN).sort((a, b) => steady(round[b]!, TURN_STEP) - steady(round[a]!, TURN_STEP) || a - b);
  const taken: number[] = [...sharp];
  const gapTo = (a: number, b: number) => Math.hypot(r[a]!.x - r[b]!.x, r[a]!.y - r[b]!.y);
  for (const i of order) if (!taken.some((k) => gapTo(i, k) < CORNER_RUN)) { taken.push(i); sharp.add(i); }
  const breaks = [...sharp].sort((a, b) => a - b);
  if (!breaks.length) return [[...r, r[0]!]];
  const faces: Pt[][] = [];
  for (let k = 0; k < breaks.length; k++) {
    const s = breaks[k]!, e = breaks[(k + 1) % breaks.length]!;
    const pts: Pt[] = [];
    for (let i = s; ; i = (i + 1) % n) { pts.push(r[i]!); if (i === e && pts.length > 1) break; if (pts.length > n + 1) break; }
    faces.push(pts);
  }
  return faces;
}

const len = (ps: readonly Pt[]) => ps.reduce((s, p, i) => (i ? s + Math.hypot(p.x - ps[i - 1]!.x, p.y - ps[i - 1]!.y) : 0), 0);

/** How near a block edge lies to a street or park to count as on it, and the step between trial positions (m): drawing and search settings. */
const TOUCH = 0.05, STEP = 2;

/** Spacing of the places tried for a path to the centre or a park, and of the points standing for the land it serves (m): search settings. */
const LINK_STEP = 12, LAND_CELL = 30;
/** Points spread evenly over a block, standing for the land in it. */
function landPoints(b: Polygon): Pt[] {
  const o = bounds(b.outer), out: Pt[] = [], from = (v: number) => (Math.floor(v / LAND_CELL) + 0.5) * LAND_CELL;
  for (let x = from(o.minX); x < o.maxX; x += LAND_CELL) for (let y = from(o.minY); y < o.maxY; y += LAND_CELL) if (pointInPolygon(pt(x, y), b)) out.push(pt(x, y));
  return out;
}

const near = (p: Pt, polys: readonly Polygon[]) => polys.some((g) => [g.outer, ...g.holes].some((r) => r.some((a, i) => closestOnSegment(p, a, r[(i + 1) % r.length]!).dist < TOUCH)));

/** The point a distance along a polyline, with the unit direction there. */
function pointAt(ps: readonly Pt[], s: number): { at: Pt; dir: Pt } {
  let rest = s;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1]!, b = ps[i]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    if ((rest <= l || i === ps.length - 1) && l > 0) {
      const t = Math.min(1, rest / l);
      return { at: pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), dir: pt((b.x - a.x) / l, (b.y - a.y) / l) };
    }
    rest -= l;
  }
  return { at: ps[0]!, dir: pt(1, 0) };
}

interface Cut { at: Pt; exit: Pt; run: number; skew: number }

export function insertMidblockConnections(input: MidblockInput): MidblockResult {
  const { maxBlockLength: max, walkwayWidth: w, context: ctx } = input;
  const turnTol = input.faceTurn ?? 20;
  const limit = input.maxConnections ?? 200;
  const maxRun = ctx ? input.maxRun ?? limitOf('design.walkway.maxRun') : Infinity;
  const minCos = Math.cos((limitOf('design.walkway.maxSkew') * Math.PI) / 180);
  const minSaving = limitOf('design.walkway.minSaving');
  const clear = limitOf('design.walkway.cornerClear');
  const targets = ctx ? [...ctx.row, ...(ctx.parks ?? [])] : [];
  const onStreet = (p: Pt) => !ctx || near(p, ctx.row);
  const leads = (p: Pt) => !ctx || near(p, targets);

  let blocks = input.blocks.map((polygon, from) => ({ polygon, from }));
  const walkways: MidblockResult['walkways'] = [];
  /** Block faces that lie on a street (most of three points along them). */
  const streetFaces = (b: Polygon) => blockFaces(b, turnTol).filter((f) => { const l = len(f); return [0.25, 0.5, 0.75].filter((k) => onStreet(pointAt(f, l * k).at)).length >= 2; });
  const original = input.blocks.flatMap((b) => streetFaces(b).map(len));

  /** A straight run from a point on the block's edge along `d` to the far side, if it leads somewhere and meets it near square. */
  const across = (b: Polygon, at: Pt, d: Pt, free = false): Cut | null => {
    const hit = rayExit(b, pt(at.x + d.x * 1e-3, at.y + d.y * 1e-3), d);
    if (!hit || (!free && hit.t > maxRun)) return null;
    const exit = pt(at.x + d.x * (hit.t + 1e-3), at.y + d.y * (hit.t + 1e-3));
    if (!leads(exit)) return null;
    const cos = Math.abs(d.x * hit.edge.y - d.y * hit.edge.x);
    if (!free && cos < minCos) return null;
    // Far enough from the corners of the face it comes out on.
    if (!free) for (const f of blockFaces(b, turnTol)) {
      let s = 0;
      for (let i = 1; i < f.length; i++) {
        const c = closestOnSegment(exit, f[i - 1]!, f[i]!), l = Math.hypot(f[i]!.x - f[i - 1]!.x, f[i]!.y - f[i - 1]!.y);
        if (c.dist < TOUCH / 10) { const k = s + c.t * l; if (Math.min(k, len(f) - k) < clear) return null; break; }
        s += l;
      }
    }
    return { at, exit, run: hit.t, skew: Math.acos(Math.min(1, cos)) };
  };

  /** Cut the walkway out of the block it crosses; false when it would not leave whole blocks beside it. */
  const place = (bi: number, c: Cut, reason: WalkwayReason): boolean => {
    const { polygon: block, from } = blocks[bi]!;
    const d = pt((c.exit.x - c.at.x) / c.run, (c.exit.y - c.at.y) / c.run);
    // From just outside the block to just past the far side.
    const strip = intersection([block], bufferLine([pt(c.at.x - d.x * w, c.at.y - d.y * w), pt(c.exit.x + d.x * w, c.exit.y + d.y * w)], w / 2));
    const cut = difference([block], strip).filter((p) => polygonArea(p) > 1e-6);
    // A scrap the walkway cuts off a block corner (smaller than a square of the walkway width) is part of the
    // walkway block, not a block of its own: it could hold no lot and would have no frontage (SPEC 7.3).
    const scraps = cut.filter((p) => polygonArea(p) < w * w);
    const rest = cut.filter((p) => polygonArea(p) >= w * w);
    // Round a block with a hole (a loop street's outside) one cut opens the ring without splitting it.
    if (!strip.length || rest.length < (block.holes.length ? 1 : 2)) return false;
    walkways.push({ id: `W${walkways.length + 1}`, centreline: [c.at, c.exit], polygon: scraps.length ? union(strip, scraps) : strip, reason });
    blocks = [...blocks.slice(0, bi), ...rest.map((polygon) => ({ polygon, from })), ...blocks.slice(bi + 1)];
    return true;
  };

  // 1. Each pedestrian access point to the street or park inside, straight in where that leads somewhere, else the shortest way.
  const unjoined: Pt[] = [];
  for (const e of ctx?.entries ?? []) {
    if (near(e, targets)) continue;
    let done = false;
    for (let bi = 0; bi < blocks.length && !done; bi++) {
      const b = blocks[bi]!.polygon;
      if (!near(e, [b])) continue;
      const r = b.outer;
      let i = 0;
      r.forEach((a, k) => { if (closestOnSegment(e, a, r[(k + 1) % r.length]!).dist < closestOnSegment(e, r[i]!, r[(i + 1) % r.length]!).dist) i = k; });
      const a = r[i]!, q = r[(i + 1) % r.length]!, l = Math.hypot(q.x - a.x, q.y - a.y);
      const on = closestOnSegment(e, a, q).pt;
      const square = pt(-(q.y - a.y) / l, (q.x - a.x) / l);
      const cuts: Cut[] = [];
      for (let k = -8; k <= 8; k++) {
        const t = (k * Math.PI) / 18, d = pt(square.x * Math.cos(t) - square.y * Math.sin(t), square.x * Math.sin(t) + square.y * Math.cos(t));
        const c = across(b, on, d, true);
        if (c) cuts.push({ ...c, skew: Math.abs(t) + c.skew });
      }
      cuts.sort((x, y) => x.run * (1 + x.skew) - y.run * (1 + y.skew));
      done = cuts.some((c) => place(bi, c, 'entry'));
    }
    if (!done) unjoined.push(e);
  }

  // 2. Street faces longer than the maximum, longest first. A face is split into as few parts as fit.
  const parts = (l: number) => Math.max(1, Math.ceil((l + w) / (max + w) - 1e-9));
  const stuck = new Set<string>();
  const keyOf = (f: readonly Pt[]) => `${f[0]!.x.toFixed(3)},${f[0]!.y.toFixed(3)}|${f[f.length - 1]!.x.toFixed(3)},${f[f.length - 1]!.y.toFixed(3)}|${len(f).toFixed(3)}`;
  for (let guard = 0; max > 0 && guard < limit; guard++) {
    let worst: { bi: number; face: Pt[]; l: number } | null = null;
    blocks.forEach((b, bi) => { for (const f of streetFaces(b.polygon)) { const l = len(f); if (l > max + 1e-9 && (!worst || l > worst.l) && !stuck.has(keyOf(f))) worst = { bi, face: f, l }; } });
    if (!worst) break;
    const { bi, face, l } = worst as { bi: number; face: Pt[]; l: number };
    const n = parts(l), ideal = Array.from({ length: n - 1 }, (_, k) => ((k + 1) * (l + w)) / n - w / 2);
    const tries: { c: Cut; cost: number }[] = [];
    const stations = [...ideal, ...Array.from({ length: Math.max(0, Math.floor((l - 2 * clear) / STEP)) + 1 }, (_, k) => clear + k * STEP)].filter((s) => s >= Math.min(clear, l / 3) && s <= l - Math.min(clear, l / 3));
    for (const s of stations) {
      const { at, dir } = pointAt(face, s);
      if (!onStreet(at)) continue;
      // The block ring is counter-clockwise, so inside is to the left.
      const c = across(blocks[bi]!.polygon, at, pt(-dir.y, dir.x));
      if (!c) continue;
      const left = parts(s - w / 2) + parts(l - s - w / 2);
      const off = Math.min(...ideal.map((x) => Math.abs(x - s)));
      // Fewest walkways first; then the shortest, squarest run, near an even split of the face.
      tries.push({ c, cost: left * l + c.run * (1 + c.skew) + off / 4 });
    }
    tries.sort((a, b) => a.cost - b.cost);
    if (!tries.some((t) => place(bi, t.c, 'block-length'))) stuck.add(keyOf(face));
  }

  const streets = ctx?.streets ?? [];
  /** A walkway's line run on to the street centrelines its ends open onto. */
  const joined = (line: readonly Pt[]): Pt[] => {
    const reach = (p: Pt): Pt[] => {
      if (!ctx || !near(p, ctx.row)) return [];
      let best: { pt: Pt; dist: number } | null = null;
      for (const s of streets) for (let i = 1; i < s.points.length; i++) { const c = closestOnSegment(p, s.points[i - 1]!, s.points[i]!); if (!best || c.dist < best.dist) best = c; }
      return best && best.dist > 1e-6 ? [best.pt] : [];
    };
    return [...reach(line[0]!), ...line, ...reach(line[line.length - 1]!)];
  };
  const lines = () => walkways.map((x) => ({ id: x.id, points: joined(x.centreline), kind: 'walkway' as const }));

  // 3. Court ends to the next street or park, where the walk round is long. Each link shortens the walks after it.
  if (streets.length && ctx?.courtEnds?.length) {
    const open = new Set(ctx.courtEnds);
    for (let guard = 0; guard < limit && open.size; guard++) {
      const graph = buildGraph([...streets, ...lines()]);
      let best: { bi: number; c: Cut; save: number; centre: CourtEnd } | null = null;
      for (const centre of open) {
        const origin = snapToGraph(graph, centre.at);
        if (!origin) continue;
        const dist = distancesFrom(graph, origin);
        let any = false;
        const R = centre.radius, turn = STEP / R, side = clear / 2 / R;
        const on = (t: number, b: Polygon) => near(pt(centre.at.x + R * Math.cos(t), centre.at.y + R * Math.sin(t)), [b]);
        blocks.forEach((b, bi) => {
          for (let t = 0; t < 2 * Math.PI; t += turn) {
            // On the turning circle, with room for a lot between the walkway and the stem.
            if (!on(t, b.polygon) || !on(t - side, b.polygon) || !on(t + side, b.polygon)) continue;
            const d = pt(Math.cos(t), Math.sin(t));
            const c = across(b.polygon, pt(centre.at.x + R * d.x, centre.at.y + R * d.y), d);
            if (!c) continue;
            const to = snapToGraph(graph, c.exit);
            if (!to) continue;
            const save = distanceTo(graph, dist, to, origin) - (R + c.run + to.offset);
            if (save < minSaving) continue;
            any = true;
            const net = save - c.run * (1 + c.skew);
            if (!best || net > best.save) best = { bi, c, save: net, centre };
          }
        });
        if (!any) open.delete(centre);
      }
      const b = best as { bi: number; c: Cut; centre: CourtEnd } | null;
      if (!b) break;
      place(b.bi, b.c, 'court-link');
      // One link a court: the next is measured with this one in place.
      open.delete(b.centre);
    }
  }

  // 4. Paths that shorten the walk to the centre or a park. A path helps only where the walk from one end is longer than
  // from the other by more than its own length, which rules most of them out before any walk is measured again.
  if (streets.length && ctx?.places?.length) {
    const saving = limitOf('design.walkway.link.saving'), least = limitOf('design.walkway.link.land');
    for (let guard = 0; guard < limit; guard++) {
      const graph = buildGraph([...streets, ...lines()]), all = (d: Float64Array, s: Snap) => distanceTo(graph, d, s);
      const fields = ctx.places.map((ps) => ps.map((p) => snapToGraph(graph, p)).filter((s) => s !== null).map((s) => distancesFrom(graph, s)));
      const walkTo = (f: readonly Float64Array[], s: Snap) => Math.min(Infinity, ...f.map((d) => all(d, s)));
      const land = blocks.flatMap((b) => landPoints(b.polygon)).flatMap((p) => { const s = snapToGraph(graph, p); return s ? [{ s, now: fields.map((f) => walkTo(f, s)) }] : []; });
      let best: { bi: number; c: Cut; worth: number } | null = null;
      blocks.forEach((b, bi) => {
        for (const f of streetFaces(b.polygon)) {
          const l = len(f);
          for (let s = clear; s <= l - clear; s += LINK_STEP) {
            const { at, dir } = pointAt(f, s);
            if (!onStreet(at)) continue;
            const c = across(b.polygon, at, pt(-dir.y, dir.x));
            const a = c && snapToGraph(graph, c.at), e = c && snapToGraph(graph, c.exit);
            if (!c || !a || !e) continue;
            const ends = fields.map((x) => [walkTo(x, a), walkTo(x, e)] as const);
            if (!ends.some(([x, y]) => Math.abs(x - y) - c.run >= saving)) continue;
            const da = distancesFrom(graph, a), de = distancesFrom(graph, e);
            let most = 0, sum = 0;
            fields.forEach((_, k) => {
              const [x, y] = ends[k]!;
              let served = 0;
              for (const p of land) { const cut = p.now[k]! - Math.min(all(da, p.s) + c.run + y, all(de, p.s) + c.run + x); if (cut >= saving) { served += LAND_CELL ** 2; sum += cut * LAND_CELL ** 2; } }
              most = Math.max(most, served);
            });
            const worth = sum / (c.run * (1 + c.skew));
            if (most >= least && (!best || worth > best.worth)) best = { bi, c, worth };
          }
        }
      });
      const b = best as { bi: number; c: Cut } | null;
      if (!b || !place(b.bi, b.c, 'place-link')) break;
    }
  }

  const faces = blocks.flatMap((b) => streetFaces(b.polygon).map(len));
  const compliant = faces.filter((l) => l <= max + 1e-9).length;
  return {
    blocks: blocks.map((b) => b.polygon),
    from: blocks.map((b) => b.from),
    walkways,
    lines: lines(),
    unsplit: faces.length - compliant,
    unjoined,
    metrics: {
      maxBlockLength: Math.max(0, ...original),
      faces: faces.length,
      compliantFaces: compliant,
      percentCompliant: faces.length ? (100 * compliant) / faces.length : 100,
    },
  };
}

/** Along a ray from an inside point: how far it first leaves the polygon, and the unit direction of the edge there. */
export function rayExit(poly: Polygon, p: Pt, d: Pt): { t: number; edge: Pt } | null {
  let best: { t: number; edge: Pt } | null = null;
  for (const r of [poly.outer, ...poly.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      const e = pt(b.x - a.x, b.y - a.y);
      const den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
      const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
      const l = Math.hypot(e.x, e.y);
      if (u >= 0 && u <= 1 && t > 1e-9 && l > 0 && (!best || t < best.t)) best = { t, edge: pt(e.x / l, e.y / l) };
    }
  }
  return best;
}
