/**
 * The block plan (SPEC 6.9): every piece of the site as a numbered block or a street, and the phases it is built in. The
 * areas are those of the layout itself, so the blocks and streets of all phases add up to the site. Pure.
 */
import { bufferLine, centroid, difference, intersection, offset, pointInPolygon, polygon, polygonArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { circlePolygon } from '../generators/roads/ends.ts';
import { ranges } from './planNames.ts';
import { SLIVER as LEAST_NUMBERED } from './slivers.ts';

/** A phase the person drew. Order in the list is the order of building; land in none of them is the last phase. */
export interface PhaseArea { id: string; name: string; ring: Ring }
export type ParcelKind = 'lots' | 'block' | 'open' | 'natural' | 'lane' | 'walkway' | 'leftover';
/** One lot, or one other piece of land that is not a street. */
export interface Parcel {
  id: string; kind: ParcelKind; use: string; polygon: Polygon[];
  /** Lots of one group (a block between streets) make one numbered block. */
  group?: string;
  /** Null: not known yet, which is never counted as none. */
  homes: number | null;
  lot?: { number: number; type: string; frontage: number; front?: Pt };
  /** Its block number on the plan (planNames.ts), for land that is not lots. */
  number?: number;
}
/** `circle`: radius to the street line of a turning circle on this class of street, or null where the standards give none. */
export interface PlanStreet { id: string; centreline: readonly Pt[]; width: number; circle: number | null; ends?: readonly { at: Pt; radius: number }[] }
export interface BlockPlanInput {
  site: Polygon; row: readonly Polygon[]; streets: readonly PlanStreet[]; junctions: readonly Pt[]; parcels: readonly Parcel[]; phases: readonly PhaseArea[];
  /** Points on the site edge where a street is only to be carried on later: not a way in. */
  future?: readonly Pt[];
}

export interface NumberedBlock {
  /** Its number on the plan, or null: a group of lots goes by its lots, a lane by its name, and pieces too small to number stand together in one line for each phase (slivers.ts). */
  number: number | null; /** What the plan and its tables call it: "512", "Lots 1-24", "Lane". */ name: string; pieces?: number; phase: number; kind: ParcelKind; use: string; area: number; polygon: Polygon[]; label: Pt;
  lots: number; homes: number | null;
  /** Homes if the lots were all of the widest, or all of the narrowest, house type on this plan. */
  range?: [number, number];
}
export interface StreetPart { street: string; phase: number; points: Pt[]; length: number }
/** A street that stops where a later phase carries it on. */
export interface StreetStop { at: Pt; street: string; phase: number; /** The phase that carries it on. */ until: number; radius: number | null; /** Lots the turning circle needs until then. */ held: number[] }
export interface PhaseTotals {
  index: number; id: string; name: string; polygon: Polygon[]; area: number; streetArea: number; streetLength: number;
  lots: number; homes: number; /** Blocks with homes still to be decided. */ undecided: number;
  /** Ways in this phase opens, and all of those open once it is built. */
  accesses: Pt[]; open: number;
  /** Streets of this phase that no way in reaches until a later phase is built. */
  cutOff: string[]; stops: StreetStop[];
}
export interface BlockPlan { blocks: NumberedBlock[]; streets: StreetPart[]; phases: PhaseTotals[]; /** Land no lot, block or street takes (m2). */ unallocated: number }

/** Drawing tolerances (m), not standards. */
const JOIN = 1.5, STEP = 10, BAND = 60, SLIVER = 1;
/** A phase line this near a junction is read as drawn at the junction (m), so that no stub of street is left. */
const NEAR_JUNCTION = 30;
const RANK: Record<ParcelKind, number> = { lots: 0, block: 0, open: 1, natural: 2, lane: 3, walkway: 4, leftover: 5 };
export const LATER = 'later';

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (l: readonly Pt[]) => l.slice(1).reduce((s, p, i) => s + dist(l[i]!, p), 0);

/** A line cut at the points that lie on it. */
export function cutAt(line: readonly Pt[], points: readonly Pt[], within = JOIN, ends = within): Pt[][] {
  const cuts: { at: number; p: Pt }[] = [];
  let run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, L = dist(a, b);
    if (L > 0) for (const p of points) {
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L))), q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      if (dist(p, q) <= within && !cuts.some((c) => Math.abs(c.at - run - t * L) < within * 2)) cuts.push({ at: run + t * L, p: q });
    }
    run += L;
  }
  const inside = cuts.filter((c) => c.at > ends && c.at < run - ends).sort((a, b) => a.at - b.at), out: Pt[][] = [];
  let part: Pt[] = [line[0]!], k = 0;
  run = 0;
  for (let i = 1; i < line.length; i++) {
    const L = dist(line[i - 1]!, line[i]!);
    for (; k < inside.length && inside[k]!.at <= run + L + 1e-9; k++) { const p = inside[k]!.p; if (dist(part[part.length - 1]!, p) > 1e-6) part.push(p); out.push(part); part = [p]; }
    if (dist(part[part.length - 1]!, line[i]!) > 1e-6) part.push(line[i]!);
    run += L;
  }
  if (part.length > 1) out.push(part);
  return out;
}

/** Where a line crosses a ring. */
function crossings(line: readonly Pt[], ring: Ring): Pt[] {
  return line.slice(1).flatMap((b, i) => ring.flatMap((c, j) => {
    const a = line[i]!, d = ring[(j + 1) % ring.length]!, rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, k = rx * sy - ry * sx;
    if (Math.abs(k) < 1e-12) return [];
    const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / k, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / k;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [{ x: a.x + t * rx, y: a.y + t * ry }] : [];
  }));
}

/** Pieces joined into one outline to draw: gaps of a few centimetres between neighbours are closed. Areas are never taken from it. */
const CLOSE = 0.05;
const outline = (ps: readonly Polygon[]): Polygon[] => offset(offset(union([...ps]), CLOSE), -CLOSE).filter((p) => polygonArea(p) > SLIVER).map((p) => ({ outer: p.outer, holes: p.holes.filter((h) => Math.abs(polygonArea({ outer: h, holes: [] })) > SLIVER) }));

const walk = (l: readonly Pt[]): { p: Pt; n: Pt }[] => l.slice(1).flatMap((b, i) => {
  const a = l[i]!, L = dist(a, b), k = Math.max(1, Math.round(L / STEP)), n = L ? { x: -(b.y - a.y) / L, y: (b.x - a.x) / L } : { x: 0, y: 0 };
  return Array.from({ length: k }, (_, j) => { const t = (j + 0.5) / k; return { p: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, n }; });
});

export function blockPlan(input: BlockPlanInput): BlockPlan {
  const { site } = input, siteArea = polygonArea(site);
  // Where two drawn phases overlap, the earlier one has the land.
  const zones: Polygon[][] = [];
  for (const p of input.phases) zones.push(difference(intersection(union([polygon([...p.ring])]), [site]), zones.flat()));
  const last = zones.length;
  const phaseAt = (p: Pt) => { const i = zones.findIndex((z) => z.some((q) => pointInPolygon(p, q))); return i < 0 ? last : i; };
  const phaseOf = (ps: readonly Polygon[]): number => {
    if (!zones.length) return 0;
    const corners = new Set(ps.flatMap((p) => p.outer).map(phaseAt));
    if (corners.size === 1 && corners.has(last) && !zones.some((z) => z.some((q) => q.outer.some((v) => ps.some((p) => pointInPolygon(v, p)))))) return last;
    const share = zones.map((z) => totalArea(intersection([...ps], z)));
    let best = last, most = totalArea(ps) - share.reduce((a, b) => a + b, 0);
    share.forEach((s, i) => { if (s > most + 1e-6) { most = s; best = i; } });
    return best;
  };
  const parcels = input.parcels.map((p) => ({ ...p, phase: phaseOf(p.polygon), area: totalArea(p.polygon) }));

  // Numbered blocks: lots by group, everything else by itself.
  const tiny = (p: { kind: ParcelKind; area: number }) => p.kind === 'leftover' && p.area < LEAST_NUMBERED;
  const groups = new Map<string, typeof parcels>();
  for (const p of parcels) { const k = p.lot ? `${p.group ?? ''}|${p.phase}` : tiny(p) ? `bits|${p.phase}` : `one|${p.id}`; groups.set(k, [...(groups.get(k) ?? []), p]); }
  const types = new Map<string, { front: number; homes: number }>();
  for (const p of parcels) if (p.lot && p.homes) { const t = types.get(p.lot.type) ?? { front: 0, homes: 0 }; types.set(p.lot.type, { front: t.front + p.lot.frontage, homes: t.homes + p.homes }); }
  const each = [...types.values()].map((t) => t.front / t.homes).filter((x) => x > 0), wide = Math.max(...each), narrow = Math.min(...each);
  const blocks: NumberedBlock[] = [...groups.values()].map((g) => {
    const one = g[0]!, lots = g.filter((p) => p.lot), homes = g.some((p) => p.homes === null) ? null : g.reduce((s, p) => s + p.homes!, 0), front = lots.reduce((s, p) => s + p.lot!.frontage, 0);
    const bits = tiny(one), shape = bits ? g.flatMap((p) => p.polygon) : lots.length > 1 ? outline(g.flatMap((p) => p.polygon)) : one.polygon, main = [...shape].sort((a, b) => polygonArea(b) - polygonArea(a))[0]!;
    const c = centroid(main.outer), nearest = [...g].sort((a, b) => dist(centroid(a.polygon[0]!.outer), c) - dist(centroid(b.polygon[0]!.outer), c))[0]!;
    return {
      number: lots.length ? null : one.number ?? null, name: lots.length ? `${lots.length === 1 ? 'Lot' : 'Lots'} ${ranges(lots.map((p) => p.lot!.number))}` : bits ? `${g.length} slivers` : one.number !== undefined ? String(one.number) : one.kind === 'lane' ? 'Lane' : 'Land', phase: one.phase, kind: one.kind, use: one.use, area: g.reduce((s, p) => s + p.area, 0), polygon: shape, label: pointInPolygon(c, main) ? c : centroid(nearest.polygon[0]!.outer), lots: lots.length, homes, ...(bits ? { pieces: g.length } : {}),
      ...(lots.length && homes !== null && each.length > 1 ? { range: [Math.min(homes, Math.floor(front / wide)), Math.max(homes, Math.floor(front / narrow))] as [number, number] } : {}),
    };
  }).sort((a, b) => (a.pieces ? 1 : 0) - (b.pieces ? 1 : 0) || a.phase - b.phase || RANK[a.kind] - RANK[b.kind] || Math.round(b.label.y / BAND) - Math.round(a.label.y / BAND) || a.label.x - b.label.x);

  // Streets between junctions. A street is built with the first phase that has homes or buildings on it.
  const nodes: Pt[] = [], nodeOf = (p: Pt) => { const i = nodes.findIndex((n) => dist(n, p) <= 2 * JOIN); return i >= 0 ? i : nodes.push(p) - 1; };
  const built = parcels.filter((p) => p.lot || p.kind === 'block'), boxes = built.map((p) => { const o = p.polygon.flatMap((q) => q.outer); return { x0: Math.min(...o.map((v) => v.x)), x1: Math.max(...o.map((v) => v.x)), y0: Math.min(...o.map((v) => v.y)), y1: Math.max(...o.map((v) => v.y)) }; });
  const holder = (p: Pt) => built.find((q, i) => { const b = boxes[i]!; return p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1 && q.polygon.some((g) => pointInPolygon(p, g)); });
  const parts = input.streets.flatMap((s) => cutAt(s.centreline, input.junctions).flatMap((l) => cutAt(l, input.phases.flatMap((p) => crossings(l, p.ring)), JOIN, NEAR_JUNCTION)).map((points) => {
    const steps = walk(points), middle = steps[Math.floor(steps.length / 2)]?.p ?? points[0]!;
    let phase = phaseAt(middle);
    if (zones.length) for (const { p, n } of steps) for (const side of [1, -1]) {
      const q = holder({ x: p.x + side * n.x * (s.width / 2 + 1), y: p.y + side * n.y * (s.width / 2 + 1) });
      // A corner lot that only flanks the street does not bring it forward.
      if (q && q.phase < phase && !(q.lot?.front && !steps.some((x) => dist(x.p, q.lot!.front!) < s.width / 2 + STEP))) phase = q.phase;
    }
    return { street: s.id, width: s.width, circle: s.circle, phase, points, length: lengthOf(points), a: nodeOf(points[0]!), b: nodeOf(points[points.length - 1]!), ends: s.ends ?? [] };
  }));

  // Street land, whole streets to each phase in turn; what no street's own width covers (a rounded corner) goes with the street nearest it.
  const count = last + 1, land: Polygon[][] = [];
  let left: Polygon[] = [...input.row];
  for (let k = 0; k < count; k++) {
    const own = parts.filter((p) => p.phase === k), cover = union(own.flatMap((p) => [...bufferLine(p.points, p.width / 2), ...[p.points[0]!, p.points[p.points.length - 1]!].filter((e) => input.junctions.some((j) => dist(j, e) <= 2 * JOIN)).map((e) => circlePolygon(e, p.width / 2)), ...p.ends.filter((e) => [p.points[0]!, p.points[p.points.length - 1]!].some((q) => dist(q, e.at) < e.radius)).map((e) => circlePolygon(e.at, e.radius))]));
    land.push(own.length ? intersection(left, cover) : []);
    if (own.length) left = difference(left, cover);
  }
  for (const piece of left) {
    const c = centroid(piece.outer);
    let best = last, near = Infinity;
    for (const p of parts) for (const { p: q } of walk(p.points)) { const d = dist(q, c); if (d < near - 1e-9) { near = d; best = p.phase; } }
    land[best]!.push(piece);
  }

  const atEdge = (p: Pt) => { const r = site.outer; return r.some((a, i) => { const b = r[(i + 1) % r.length]!, L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2)) : 0; return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }) <= JOIN; }); };
  const ways = nodes.map((p) => atEdge(p) && !(input.future ?? []).some((f) => dist(f, p) < 5));
  const phases: PhaseTotals[] = [];
  for (let k = 0; k < count; k++) {
    const mine = blocks.filter((b) => b.phase === k), own = parts.filter((p) => p.phase === k), stage = parts.filter((p) => p.phase <= k);
    const reached = new Set(nodes.flatMap((_, i) => (ways[i] && stage.some((p) => p.a === i || p.b === i) ? [i] : [])));
    for (let grew = true; grew;) { grew = false; for (const p of stage) if (reached.has(p.a) !== reached.has(p.b)) { reached.add(p.a); reached.add(p.b); grew = true; } }
    const opens = nodes.filter((_, i) => ways[i] && own.some((p) => p.a === i || p.b === i) && !parts.some((p) => p.phase < k && (p.a === i || p.b === i)));
    const stops: StreetStop[] = nodes.flatMap((at, i) => {
      const here = stage.filter((p) => p.a === i || p.b === i), later = parts.filter((p) => p.phase > k && (p.a === i || p.b === i));
      // Counted once, under the phase that leaves it.
      if (here.length !== 1 || here[0]!.phase !== k || !later.length || ways[i]) return [];
      const until = Math.min(...later.map((p) => p.phase));
      const R = here[0]!.circle, ring = R === null ? null : [circlePolygon(at, R)];
      const held = ring ? parcels.filter((p) => p.lot && p.phase < until && dist(centroid(p.polygon[0]!.outer), at) < R! + 100 && totalArea(intersection([...p.polygon], ring)) > SLIVER).map((p) => p.lot!.number).sort((a, b) => a - b) : [];
      return [{ at, street: here[0]!.street, phase: k, until, radius: R, held }];
    });
    const streetArea = totalArea(land[k]!);
    phases.push({
      index: k, id: input.phases[k]?.id ?? LATER, name: input.phases[k]?.name ?? (zones.length ? 'Later phase' : 'Whole site'),
      polygon: outline([...mine.flatMap((b) => b.polygon), ...land[k]!]), area: mine.reduce((s, b) => s + b.area, 0) + streetArea, streetArea, streetLength: own.reduce((s, p) => s + p.length, 0),
      lots: mine.reduce((s, b) => s + b.lots, 0), homes: mine.reduce((s, b) => s + (b.homes ?? 0), 0), undecided: mine.filter((b) => b.homes === null).length,
      accesses: opens, open: nodes.filter((_, i) => ways[i] && stage.some((p) => p.a === i || p.b === i)).length,
      cutOff: [...new Set(own.filter((p) => !reached.has(p.a)).map((p) => p.street))], stops,
    });
  }
  return {
    blocks, phases: phases.filter((p) => p.area > SLIVER || p.index < zones.length), streets: parts.map(({ street, phase, points, length }) => ({ street, phase, points, length })),
    unallocated: siteArea - phases.reduce((s, p) => s + p.area, 0),
  };
}

/** What the person needs to know about the phases, in words. */
export function phaseNotes(p: BlockPlan, streetName: (id: string) => string): string[] {
  const name = (i: number) => p.phases.find((x) => x.index === i)?.name ?? 'a later phase';
  const settling = p.blocks.some((b) => b.use === 'pending') ? ['Some land is still being divided into lots. These figures will change.'] : [];
  return [...settling, ...p.phases.flatMap((x) => {
    const out: string[] = [], held = [...new Set(x.stops.flatMap((s) => s.held))].sort((a, b) => a - b), n = x.stops.length;
    if (x.area <= SLIVER) return [`${x.name} covers no whole lot, block or street.`];
    if (x.streetLength && !x.open) out.push(`${x.name} has no street to the outside until a later phase is built.`);
    else if (x.cutOff.length) out.push(`${x.name}: ${x.cutOff.map(streetName).join(', ')} cannot be reached until a later phase is built.`);
    if (n) {
      const radii = [...new Set(x.stops.map((s) => s.radius))], known = radii.filter((r) => r !== null);
      out.push(`${x.name}: ${n === 1 ? 'one street stops' : `${n} streets stop`} at the phase line and ${n === 1 ? 'needs' : 'need'} a temporary turning circle.${known.length ? ` Radius to the street line: ${known.map((r) => `${Number(r.toFixed(2))} m`).join(', ')}.` : ''}${radii.includes(null) ? ' The street standards in use give no turning circle size: ask the municipality.' : ''}`);
    }
    if (held.length) out.push(`${x.name}: hold ${held.length === 1 ? 'lot' : 'lots'} ${held.join(', ')} until ${[...new Set(x.stops.filter((s) => s.held.length).map((s) => name(s.until)))].join(' and ')} ${held.length === 1 ? 'or the street' : 'or the streets'} beyond ${held.length === 1 ? 'is' : 'are'} built. The turning circle needs the land.`);
    return out;
  })];
}

export function sanitisePhases(v: unknown): PhaseArea[] {
  return (Array.isArray(v) ? v : []).filter((p) => p && Array.isArray(p.ring) && p.ring.length >= 3 && p.ring.every((q: Pt) => Number.isFinite(q?.x) && Number.isFinite(q?.y)))
    .map((p, i) => ({ id: String(p.id), name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 40) : `Phase ${i + 1}`, ring: p.ring.map((q: Pt) => ({ x: q.x, y: q.y })) }));
}
