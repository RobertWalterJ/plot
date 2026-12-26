/**
 * Streets round the ones the person keeps (SPEC 6.8). Kept streets and blocks stay exactly as they are given
 * (fitBlocks.ts adjusts the blocks first where that lets the streets meet properly). The land between
 * them falls into areas; each takes one row of lots facing the kept streets, and the land behind that row is laid out in
 * the chosen style as a site of its own, its ways in standing on the kept streets. Ways in on opposite sides of a kept
 * street line up or keep the junction spacing. One area can be laid out again with the others left alone.
 *
 * Pure functions. Sizes come from the caller; the values in KEPT are search settings and drawing tolerances.
 */
import { bufferLine, closestOnSegment, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { circlePolygon } from '../generators/roads/ends.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { isLarge, placeBlocks, type BlockAsk, type PlacedBlock } from './blocks.ts';
import { accessGate } from './boundary.ts';
import { alongLine, distToLine, servedShare, type AccessPoint } from './curvilinear.ts';
import { HIERARCHY, proposeStreetLayout, shapeOf, withRadius, type StreetLayout, type StreetLayoutInput } from './hierarchy.ts';
import { entriesOf, roadRank } from './mainStreets.ts';
import { classByTraffic } from './streetClasses.ts';
import { badMeetings, type BadMeeting, type MeetingLine } from './streetMeetings.ts';

export const KEPT = {
  /** Step between the places tried for a way in along a kept street (m). */
  step: 2,
  /** How far the row's back edge may lie from where the lot depth puts it (m), as it does on a curve or by a corner. */
  slack: 1,
  /** A block this near a street line fronts it (m), over at least `front` metres. */
  touch: 1,
  front: 6,
  /** A street end this near another street or the site edge meets it (m). */
  join: 2,
  /** A block on the site edge is read this much smaller, so a street can be laid along its other sides (m). */
  shrink: 0.5,
  /** Share of an area curved streets should reach before a grid is tried there. */
  reach: 0.95,
  /** Land a layout may leave out of reach to be rid of one bad meeting (m2). */
  badMeeting: 5000,
  /** Two streets side by side count as one more bad meeting for every this many metres. */
  beside: 50,
} as const;

/** A street that stays as it is, with its right-of-way width. */
export interface KeptStreet extends Centreline { width: number }

export interface KeptInput {
  /** Streets the person keeps. They divide the site into areas. */
  streets: readonly KeptStreet[];
  /** Blocks the person drew or fixed in place. */
  blocks: readonly Polygon[];
  /** The design distance between ways in along one side of a kept street (m). */
  between: number;
  /** Lay out only the area this point is in. The rest of the network, given as `others`, stays. */
  only?: Pt;
  others?: readonly KeptStreet[];
  /** New streets that carry on from the end of a kept one. They divide the land as kept streets do. */
  runOn?: readonly KeptStreet[];
}

export interface KeptLayout extends StreetLayout {
  /** The area laid out again, where one was asked for. */
  area?: Polygon;
}

interface Line extends KeptStreet { shape: Pt[] }
interface Way { at: Pt; foot: Pt; line: number; s: number; side: number }

const sub = (a: Pt, b: Pt) => pt(a.x - b.x, a.y - b.y);
const len = (v: Pt) => Math.hypot(v.x, v.y);
const go = (p: Pt, v: Pt, d: number) => pt(p.x + v.x * d, p.y + v.y * d);
const shaped = (s: KeptStreet): Line => ({ ...s, shape: filletPolyline([...s.points], s.corner ?? 0) });

/** The right-of-way of a street, `more` metres wider each side, with its turning circle. */
const rowOf = (l: Line, bulb: number, more = 0): Polygon[] => [
  ...bufferLine(l.shape, l.width / 2 + more),
  ...(l.culDeSac && bulb > 0 ? [circlePolygon(alongLine(l.shape, Math.max(0, lineLength(l.shape) - bulb)).at, bulb + more, 0.5)] : []),
];

function stationOf(line: readonly Pt[], p: Pt): { s: number; d: number } {
  let best = { s: 0, d: Infinity }, run = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.dist < best.d) best = { d: c.dist, s: run + len(sub(c.pt, line[i]!)) };
    run += len(sub(line[i + 1]!, line[i]!));
  }
  return best;
}

/** Stations along a line where it meets the others. */
function meetings(l: Line, all: readonly Line[]): number[] {
  const out: number[] = [];
  for (const o of all) if (o !== l) {
    for (const e of [o.shape[0]!, o.shape[o.shape.length - 1]!]) { const at = stationOf(l.shape, e); if (at.d < KEPT.join) out.push(at.s); }
    let run = 0;
    for (let i = 0; i + 1 < l.shape.length; i++) {
      const a = l.shape[i]!, u = sub(l.shape[i + 1]!, a), n = len(u);
      for (let j = 0; j + 1 < o.shape.length; j++) {
        const c = o.shape[j]!, v = sub(o.shape[j + 1]!, c), den = u.x * v.y - u.y * v.x;
        if (Math.abs(den) < 1e-12) continue;
        const w = sub(c, a), t = (w.x * v.y - w.y * v.x) / den, k = (w.x * u.y - w.y * u.x) / den;
        if (t >= 0 && t <= 1 && k >= 0 && k <= 1) out.push(run + t * n);
      }
      run += n;
    }
  }
  return out;
}

/** How far straight out from a point the edge of an area is. */
function edgeAlong(p: Polygon, at: Pt, n: Pt): number {
  let best = Infinity;
  for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i++) {
    const a = r[i]!, e = sub(r[(i + 1) % r.length]!, a), den = n.x * e.y - n.y * e.x;
    if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, at), t = (w.x * e.y - w.y * e.x) / den, u = (w.x * n.y - w.y * n.x) / den;
    if (t > 1e-6 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

const onRing = (p: Polygon, q: Pt) => Math.min(...[p.outer, ...p.holes].map((r) => distToLine(q, [...r, r[0]!])));
const segments = (p: Polygon): [Pt, Pt][] => [p.outer, ...p.holes].flatMap((r) => r.map((q, i): [Pt, Pt] => [q, r[(i + 1) % r.length]!]));
const corridor = (a: Pt, b: Pt, half: number) => bufferLine([a, b], half);

/** Is a block on a street already? */
const fronts = (b: Polygon, rows: readonly Polygon[]) => totalArea(intersection(offset([b], KEPT.touch), rows)) >= KEPT.touch * KEPT.front;

/** The areas kept streets, no-build land and blocks divide a site into, largest first. */
export function keptAreas(site: Polygon, streets: readonly KeptStreet[], out: readonly Polygon[] = [], bulb = 0): Polygon[] {
  const row = streets.map(shaped).flatMap((l) => rowOf(l, bulb));
  return difference([site], [...row, ...out]).sort((a, b) => polygonArea(b) - polygonArea(a));
}

/**
 * The streets round the kept ones. A kept street that stops partway across the land leaves an area that wraps round its
 * end, which no style fits well. Where the streets there meet badly, the kept street is also carried on across the land,
 * and the plan that reaches more, less what its bad meetings cost, is the one used.
 */
export function layoutAroundKept(given: StreetLayoutInput, kept: KeptInput): KeptLayout {
  const first = around(given, kept);
  if (!first.centrelines.length) return first;
  const score = (r: KeptLayout) => {
    const mine = r.centrelines.map((c, i) => meetingLine({ ...c, id: `+${i}` }, given)), rest = [...kept.streets, ...(kept.others ?? [])].map(shaped);
    const bad = weightOf(badMeetings([...rest, ...mine], given.minAngle));
    const land = r.area ?? given.site, out = [...(given.noBuild ?? []), ...(given.reserved ?? []), ...kept.blocks];
    return { bad, worth: 1 - totalArea(difference(servedShare({ site: land, lotDepth: given.lotDepth, bulbRadius: given.bulbRadius, local: given.local, collector: given.collector }, [...rest, ...r.centrelines]).unserved, out)) / polygonArea(land) - (KEPT.badMeeting * bad) / polygonArea(land) };
  };
  const now = score(first), runOn = now.bad ? carriedOn(given, kept) : [];
  if (!runOn.length) return first;
  const next = around(given, { ...kept, runOn });
  return next.centrelines.length > runOn.length && score(next).worth > now.worth + 1e-6 ? next : first;
}

/** With one street left out, do the others still hang together, end on a street where they did, and reach the ways in? */
function joinedUp(rest: readonly Pt[][], all: readonly Pt[][], ways: readonly Pt[]): boolean {
  const meets = (q: Pt, lines: readonly Pt[][], not?: Pt[]) => lines.some((l) => l !== not && distToLine(q, l) < KEPT.join), ends = (l: Pt[]) => [l[0]!, l[l.length - 1]!];
  if (ways.some((w) => meets(w, all) && !meets(w, rest)) || rest.some((l) => ends(l).some((q) => meets(q, all, l) && !meets(q, rest, l)))) return false;
  return connected(rest, KEPT.join);
}

/** Do the lines make one network, each reached from the first along the others? */
function connected(lines: readonly (readonly Pt[])[], join: number): boolean {
  if (!lines.length) return true;
  const ends = (l: readonly Pt[]) => [l[0]!, l[l.length - 1]!], seen = new Set([lines[0]!]), next = [lines[0]!];
  while (next.length) {
    const l = next.pop()!;
    for (const o of lines) if (!seen.has(o) && (ends(l).some((q) => distToLine(q, o) < join) || ends(o).some((q) => distToLine(q, l) < join) || l.some((q, i) => i > 0 && o.some((v, k) => k > 0 && crossing(l[i - 1]!, q, o[k - 1]!, v))))) { seen.add(o); next.push(o); }
  }
  return seen.size === lines.length;
}

const crossing = (a: Pt, b: Pt, c: Pt, d: Pt) => { const o = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };

/** How badly the streets marked as new meet: one for each place, more where they run side by side. */
const weightOf = (ms: readonly BadMeeting[]) => ms.filter((m) => m.ids.some((id) => id.startsWith('+'))).reduce((sum, m) => sum + 1 + (m.kind === 'overlap' ? m.length / KEPT.beside : 0), 0);

const meetingLine = (c: Centreline, input: Pick<StreetLayoutInput, 'local' | 'collector'>): MeetingLine => ({ id: c.id, points: c.points, shape: shapeOf(c), width: c.roadClass === input.collector.roadClass ? input.collector.width : input.local.width });

/** Each kept street that stops on open land, carried straight on to one row of lots short of what lies ahead. */
function carriedOn(given: StreetLayoutInput, kept: KeptInput): KeptStreet[] {
  const lines = kept.streets.map(shaped), all = [...lines, ...(kept.others ?? []).map(shaped)], out: KeptStreet[] = [], d = given.lotDepth, bulb = given.bulbRadius;
  const open = difference([given.site], [...all.flatMap((l) => rowOf(l, bulb)), ...(given.noBuild ?? []), ...(given.reserved ?? []), ...kept.blocks]);
  for (const l of lines) if (!l.culDeSac) for (const last of [true, false]) {
    const total = lineLength(l.shape), end = last ? l.shape[l.shape.length - 1]! : l.shape[0]!, dir = alongLine(l.shape, last ? total : 0).dir, u = last ? dir : pt(-dir.x, -dir.y);
    if (!pointInPolygon(end, given.site) || onRing(given.site, end) < KEPT.join || all.some((o) => o !== l && distToLine(end, o.shape) < KEPT.join)) continue;
    const from = go(end, u, KEPT.join), cell = open.find((p) => pointInPolygon(from, p));
    const ahead = cell ? edgeAlong(cell, from, u) + KEPT.join - d - bulb : 0;
    if (ahead < 2 * d) continue;
    out.push({ id: `on${out.length}`, points: [end, go(end, u, ahead)], roadClass: given.local.roadClass, width: given.local.width, ...(bulb > 0 ? { culDeSac: true } : {}) });
  }
  return out;
}

function around(given: StreetLayoutInput, kept: KeptInput): KeptLayout {
  const { noBuild = [], blocks: asks = [], load, ...input } = given, { site, lotDepth: d, bulbRadius: bulb } = input;
  const reserved = input.reserved ?? [], points = input.accessPoints ?? [], local = input.local.width;
  const none: KeptLayout = { centrelines: [], notes: [], openSpace: reserved.map((p) => ({ polygon: p, use: 'park' as const })), tiers: { through: 0, crescents: 0, courts: 0 }, blocks: [], missed: [...asks] };
  const gate = accessGate(points);
  if (gate) return { ...none, notes: [gate] };
  const runOn = kept.runOn ?? [], lines = [...kept.streets, ...runOn].map(shaped), others = (kept.others ?? []).map(shaped), all = [...lines, ...others];
  const row = union(lines.flatMap((l) => rowOf(l, bulb)));
  const facing = kept.blocks.filter((b) => fronts(b, row)), inner = kept.blocks.filter((b) => !facing.includes(b));
  const area = kept.only && keptAreas(site, kept.streets, [], bulb).find((p) => pointInPolygon(kept.only!, p));
  if (kept.only && !area) return { ...none, notes: ['Point to land between the streets you kept.'] };
  const ground = area ? [area] : [site], notes: string[] = [], made: Centreline[] = [];
  for (const { width: _, ...c } of runOn) made.push(c);

  // Shops, and blocks too large for the land between two side streets, go on the kept streets first.
  let free = difference(ground, [...row, ...noBuild, ...kept.blocks, ...reserved]);
  const main = lines.some((l) => roadRank(l.roadClass) > 0), first = asks.filter((a) => isLarge(a, d) || a.core === 'centre');
  const front = lines.length && first.length ? placeBlocks({
    site, streets: lines.map((l) => ({ line: l.shape, width: l.width, main: !main || roadRank(l.roadClass) > 0 })), entries: entriesOf(input).map((e) => e.at), free, parks: reserved, lotDepth: d,
    ...(input.low?.length ? { low: input.low } : input.ground?.low?.length ? { low: input.ground.low } : {}), ...(input.houses?.length ? { houses: input.houses } : {}),
  }, first) : { placed: [], missed: first };
  const placed: PlacedBlock[] = [...front.placed];
  let missed: BlockAsk[] = [...front.missed, ...asks.filter((a) => !first.includes(a))];
  const taken = [...facing, ...placed.map((b) => b.polygon)];
  free = difference(ground, [...row, ...noBuild, ...taken]);

  // The land behind the row of lots along each kept street. Land too narrow for a row of its own goes to the lots.
  const behind = difference(free, lines.flatMap((l) => rowOf(l, bulb, d)));
  const cells = offset(offset(behind, -d / 2), d / 2).flatMap((p) => intersection([p], behind)).filter((p) => polygonArea(p) >= d * d).sort((a, b) => polygonArea(b) - polygonArea(a));
  const areaAt = (at: Pt) => cells.map((c) => ({ c, d: pointInPolygon(at, c) ? 0 : onRing(c, at) })).sort((a, b) => a.d - b.d)[0]?.c;
  const used = new Set<AccessPoint>(), stations = lines.map((l) => meetings(l, all).map((s) => ({ s, side: 0 })));
  const openSpace = [...none.openSpace], tiers = { ...none.tiers };

  /** A way in from a kept street, `s` metres along it. */
  const wayAt = (cell: Polygon, line: number, s: number, side: number): Way | null => {
    const l = lines[line]!, { at: foot, dir } = alongLine(l.shape, s), n = pt(-dir.y * side, dir.x * side), want = l.width / 2 + d;
    const out = edgeAlong(cell, foot, n);
    return Math.abs(out - want) <= KEPT.slack ? { at: go(foot, n, out), foot, line, s, side } : null;
  };
  const clear = (w: Way) => {
    const n = sub(w.at, w.foot), u = pt(n.x / len(n), n.y / len(n)), lane = corridor(go(w.foot, u, lines[w.line]!.width / 2), w.at, local / 2);
    return totalArea(difference(lane, free)) < 0.01 * totalArea(lane) && !inner.some((b) => totalArea(intersection(lane, [b])) > 0);
  };
  const apart = (w: Way) => stations[w.line]!.every((j) => Math.abs(j.s - w.s) >= input.junctionSpacing || (j.side === -w.side && Math.abs(j.s - w.s) < 0.01));

  const waysInto = (cell: Polygon): Way[] => {
    const out: Way[] = [];
    // A kept street that stops at the edge of the area runs on into it.
    lines.forEach((l, line) => {
      if (l.culDeSac) return;
      const total = lineLength(l.shape);
      for (const s of [0, total]) {
        const end = s ? l.shape[l.shape.length - 1]! : l.shape[0]!, dir = alongLine(l.shape, s).dir, n = s ? dir : pt(-dir.x, -dir.y);
        if (!pointInPolygon(end, site) || onRing(site, end) < KEPT.join || all.some((o) => o !== l && distToLine(end, o.shape) < KEPT.join)) continue;
        const reach = edgeAlong(cell, go(end, n, -KEPT.join), n) - KEPT.join;
        if (reach > 2 * d) continue;
        const at = go(end, n, Math.max(reach, KEPT.join)), lane = corridor(end, at, local / 2);
        if (totalArea(difference(lane, free)) < 0.05 * totalArea(lane) + 1) out.push({ at, foot: end, line, s, side: 0 });
      }
    });
    const runs: { line: number; side: number; at: Way[] }[] = [];
    lines.forEach((l, line) => {
      const total = lineLength(l.shape);
      for (const side of [1, -1]) {
        let run: Way[] = [];
        const close = () => { if (run.length * KEPT.step >= local) runs.push({ line, side, at: run }); run = []; };
        // Where another way in or a junction is, so a street can cross there.
        const here = [...Array.from({ length: Math.floor(total / KEPT.step) + 1 }, (_, k) => k * KEPT.step), ...stations[line]!.map((x) => x.s)].sort((a, b) => a - b);
        for (const s of here) { const w = wayAt(cell, line, s, side); if (w) run.push(w); else close(); }
        close();
      }
    });
    runs.sort((a, b) => b.at.length - a.at.length);
    for (const { line, at } of runs) {
      // The streets round an area run a row of lots in from its other edges, so ways in that far from its corners carry straight on into them.
      const l = lines[line]!, back = l.width / 2 + d, far = segments(cell).filter(([p, q]) => Math.abs(distToLine(pt((p.x + q.x) / 2, (p.y + q.y) / 2), l.shape) - back) > KEPT.slack);
      const inFrom = (w: Way) => Math.min(Infinity, ...far.map(([p, q]) => closestOnSegment(w.at, p, q).dist)) >= d + local / 2 - KEPT.step / 2;
      const a = at.find(inFrom)?.s, b = [...at].reverse().find(inFrom)?.s, mid = at[at.length >> 1]!.s;
      const n = a === undefined || b === undefined || b - a < input.junctionSpacing ? 0 : Math.max(1, Math.round((b - a) / kept.between));
      // Streets that follow the shape of the land come in near the middle of a side, as few as the walk allows.
      const few = Math.max(1, Math.round((at[at.length - 1]!.s - at[0]!.s) / (2 * kept.between)));
      const wants = input.style !== 'grid' ? Array.from({ length: few }, (_, k) => at[Math.floor(((k + 0.5) * at.length) / few)]!.s) : n ? Array.from({ length: n + 1 }, (_, k) => a! + (k * (b! - a!)) / n) : [a ?? mid], reach = input.style === 'grid' && n ? Math.min(input.junctionSpacing, (b! - a!) / (2 * n)) : Infinity;
      for (const want of wants) {
        const tries = [...at].sort((x, y) => Math.abs(x.s - want) - Math.abs(y.s - want));
        const w = tries.find((x) => apart(x) && Math.abs(x.s - want) <= reach && clear(x));
        if (w) { out.push(w); stations[line]!.push({ s: w.s, side: w.side }); }
      }
    }
    if (!out.length && !points.some((p) => onRing(cell, p.at) <= HIERARCHY.onEdge)) {
      const w = runs.flatMap((r) => r.at.slice(r.at.length >> 1)).find(clear);
      if (w) { out.push(w); stations[w.line]!.push({ s: w.s, side: w.side }); notes.push('One street joins a street you kept closer to another junction than the junction spacing, because its area has no other way in.'); }
    }
    return out;
  };

  let bare = 0;
  const there = (): MeetingLine[] => [...all.map((l) => ({ id: l.id, points: l.points, shape: l.shape, width: l.width })), ...made.slice(runOn.length).map((c, i) => meetingLine({ ...c, id: `=${i}` }, input))];
  for (const cell of cells) {
    // A block with a preferred location waits for the area that holds it. Where it does not fit there, the areas after it can take it.
    const offer = missed.filter((a) => { const at = a.at ?? a.near; return !at || cells.indexOf(areaAt(at)!) <= cells.indexOf(cell); });
    const ways = waysInto(cell), own = points.filter((p) => onRing(cell, p.at) <= HIERARCHY.onEdge);
    for (const p of own) used.add(p);
    const accessPoints: AccessPoint[] = [...own, ...ways.map((w, i) => ({ id: `kept${i}`, at: w.at, externalClass: lines[w.line]!.roadClass, movement: 'full' as const }))];
    const ha = (polygonArea(cell) / 10_000).toFixed(1);
    if (accessGate(accessPoints)) { bare++; notes.push(`${ha} ha has no way in from a street you kept or from an access point: draw a street to it.`); continue; }
    // A block on the edge of the area is read a little smaller, so a street can run along its other sides.
    const inside = [...reserved, ...inner].flatMap((b) => (totalArea(intersection([b], [cell])) < 1 ? [] : onEdge(b, cell) ? offset([b], -KEPT.shrink) : [b])).flatMap((b) => intersection([b], offset([cell], -KEPT.shrink)));
    const laid = new Map<string, StreetLayout>(), lay = (style: StreetLayoutInput['style'], ways: AccessPoint[]) => { const key = `${style} ${ways.map((w) => w.id).join()}`; let had = laid.get(key); if (!had) laid.set(key, (had = laidOut(style, ways))); return had; };
    const laidOut = (style: StreetLayoutInput['style'], ways: AccessPoint[]) => proposeStreetLayout({ ...input, style, site: cell, accessPoints: ways, reserved: inside, trim: true, ragged: input.ragged || noBuild.some((b) => totalArea(intersection(offset([b], KEPT.touch), [cell])) > 0), ...(offer.length ? { blocks: offer } : {}) });
    // Each street that comes in through the row of lots runs on to the kept street's centreline.
    const joined = (r: StreetLayout) => r.centrelines.map((c) => {
      const q = [...c.points];
      for (const w of ways) { if (len(sub(q[0]!, w.at)) < 1) q.unshift(w.foot); else if (len(sub(q[q.length - 1]!, w.at)) < 1) q.push(w.foot); }
      return withRadius({ ...c, points: straight(q) }, input);
    });
    // How many places the streets of this area meet each other or the streets there already badly (SPEC 6.4).
    const badly = (r: StreetLayout) => weightOf(badMeetings([...there(), ...joined(r).map((c, i) => meetingLine({ ...c, id: `+${i}` }, input))], input.minAngle));
    let r = lay(input.style, accessPoints);
    if (!r.centrelines.length && input.style === 'grid') r = lay('hierarchy', accessPoints);
    // Curved streets can leave the edges of a small area out of reach: a grid takes their place where it reaches more of it.
    const reach = (x: StreetLayout) => 1 - totalArea(difference(servedShare({ site: cell, lotDepth: d, bulbRadius: input.bulbRadius, local: input.local, collector: input.collector }, x.centrelines).unserved, inside)) / polygonArea(cell);
    if (r.centrelines.length && input.style !== 'grid') {
      const now = reach(r);
      if (now < KEPT.reach) {
        const g = lay('grid', accessPoints);
        if (g.centrelines.length && reach(g) > now + (1 - KEPT.reach)) { r = g; notes.push(`${ha} ha is laid out as a grid, which reaches more of it than curved streets would.`); }
      }
    }
    // Streets that meet badly give way to another style, or to one way in fewer, that does better.
    const bad = r.centrelines.length ? badly(r) : 0;
    if (bad) {
      const price = KEPT.badMeeting / polygonArea(cell), entries = accessPoints.filter((p) => !own.includes(p)), fewer = accessPoints.length > 1 ? entries.map((p) => accessPoints.filter((q) => q !== p)).filter((x) => !accessGate(x)) : [];
      const styles = [...new Set([input.style, 'hierarchy', 'grid'] as const)], worth = (x: StreetLayout, n: number) => reach(x) - price * n;
      /** The layout without the streets the others can do without, where leaving one out is worth more than the land it reaches. */
      const pared = (x: StreetLayout, n: number): StreetLayout => {
        let got = worth(x, n);
        for (let again = n > 0; again;) {
          again = false;
          for (const c of x.centrelines) {
            const rest = x.centrelines.filter((o) => o !== c);
            if (!rest.length || !joinedUp(rest.map((o) => shapeOf(o)), x.centrelines.map((o) => shapeOf(o)), accessPoints.map((p) => p.at))) continue;
            const y = { ...x, centrelines: rest }, m = badly(y);
            if (m >= n) continue;
            const now = worth(y, m);
            if (now > got + 1e-6) { x = y; n = m; got = now; again = n > 0; break; }
          }
        }
        return x;
      };
      let best = { x: r, n: bad, got: worth(r, bad) };
      for (const points of [accessPoints, ...fewer]) {
        if (!best.n) break;
        for (const style of styles) {
          const x = lay(style, points);
          if (!x.centrelines.length) continue;
          const n = badly(x), got = worth(x, n);
          if (got > best.got + 1e-6) best = { x, n, got };
        }
      }
      r = pared(best.x, best.n);
    }
    if (!r.centrelines.length) { notes.push(...r.notes); continue; }
    if (r.missed) missed = [...missed.filter((a) => !offer.includes(a)), ...r.missed];
    placed.push(...(r.blocks ?? []));
    openSpace.push(...r.openSpace.slice(inside.length));
    notes.push(...r.notes.filter((n) => !/^Access point/.test(n)));
    for (const k of ['through', 'crescents', 'courts'] as const) tiers[k] += r.tiers[k];
    made.push(...joined(r));
  }
  // An access point beside a kept street, with no street of its own yet, is joined to it.
  for (const p of points) {
    if (used.has(p) || all.some((l) => distToLine(p.at, l.shape) < KEPT.join) || (area && onRing(area, p.at) > KEPT.join)) continue;
    const near = lines.map((l) => ({ l, ...stationOf(l.shape, p.at) })).sort((a, b) => a.d - b.d)[0];
    const at = near && alongLine(near.l.shape, near.s).at;
    if (at && near.d <= near.l.width / 2 + 2 * d && totalArea(difference(corridor(p.at, at, local / 2), [...free, ...row])) < local) made.push({ id: 'A', points: [p.at, at], roadClass: input.local.roadClass, ...(p.movement === 'future-connection' ? { futureConnection: true } : {}) });
    else notes.push(`Access point ${points.indexOf(p) + 1} is not joined to a street: draw one from it.`);
  }
  const fresh = made.map((c, i) => ({ ...c, id: `N${i + 1}` })), openLand = [...openSpace];
  const out: KeptLayout = { centrelines: fresh, notes: [...new Set(notes)], openSpace: openLand, tiers, blocks: placed, missed, ...(area ? { area } : {}) };
  if (!load || !(fresh.length || lines.length)) return out;
  // The classes come from the traffic of the whole network. A street the person keeps keeps its class.
  const own = all.filter((l) => !runOn.some((o) => o.id === l.id)), stay = new Set(own.map((l) => l.id)), c = classByTraffic({ site, lines: [...own, ...fresh] as Centreline[], access: points, collector: input.collector.roadClass, load, fixed: stay });
  return { ...out, centrelines: c.lines.filter((l) => !stay.has(l.id)), traffic: c.traffic, notes: [...out.notes, ...(c.heavy.length && !bare ? [`${c.heavy.length === 1 ? 'One street you kept' : `${c.heavy.length} streets you kept`} would carry more traffic than a local street should. Change ${c.heavy.length === 1 ? 'its' : 'their'} class to a collector, or add a way in.`] : [])] };
}

const onEdge = (b: Polygon, cell: Polygon) => b.outer.some((q) => onRing(cell, q) < KEPT.touch || !pointInPolygon(q, cell));

/** A line without the vertices that lie on the straight between their neighbours. */
function straight(q: readonly Pt[]): Pt[] {
  return q.filter((p, i) => {
    const a = q[i - 1], b = q[i + 1];
    if (!a || !b) return true;
    const u = sub(p, a), v = sub(b, p);
    return Math.abs(u.x * v.y - u.y * v.x) > 1e-3 * len(u) * len(v) || u.x * v.x + u.y * v.y < 0;
  });
}
