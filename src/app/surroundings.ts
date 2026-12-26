/**
 * What the real surroundings tell a plan: the sides with existing houses beside them, the streets that end at the site or
 * run past it, and the class of the street outside an access point. Everything here is a proposal the person can change.
 */
import { pointInPolygon, type Polygon, type Pt } from '../geometry/index.ts';
import type { NearStreet, StreetKind, Surroundings } from '../geo/surroundings.ts';
import type { ExternalClass } from '../principles/mainStreets.ts';

/** How near houses stand to a side to be beside it, the share of the side they line, and how near a street runs or ends to serve the site (m). Search settings, not standards. */
const NEAR = { houses: 45, share: 0.4, step: 5, street: 30, stub: 30, across: 45, /** Least road front for an access point of its own, and between two proposed ones. */ front: 60, apart: 200, /** Half a street and a little room beside natural land that is kept. */ kept: 20 };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const isRoad = (s: NearStreet): s is NearStreet & { kind: ExternalClass } => s.kind === 'arterial' || s.kind === 'collector' || s.kind === 'local';
function nearest(p: Pt, line: readonly Pt[]): { at: Pt; d: number } {
  let best = { at: line[0]!, d: dist(p, line[0]!) };
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!, b = line[i + 1]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0, at = { x: a.x + t * dx, y: a.y + t * dy }, d = dist(p, at);
    if (d < best.d) best = { at, d };
  }
  return best;
}
const RANK: readonly StreetKind[] = ['arterial', 'collector', 'local'];

/** The sides lined with existing houses outside the site, by number, with no street between them and the site. */
export function sidesWithHouses(ring: readonly Pt[], s: Surroundings): number[] {
  const site = { outer: [...ring], holes: [] }, homes = s.buildings.filter((b) => b.use === 'house').map((b) => b.ring).filter((r) => !r.some((p) => pointInPolygon(p, site))), roads = s.streets.filter(isRoad);
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!, l = dist(a, b), n = Math.max(1, Math.round(l / NEAR.step));
    let lined = 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const d = Math.min(Infinity, ...homes.map((r) => nearest(p, [...r, r[0]!]).d));
      if (d < NEAR.houses && !roads.some((r) => nearest(p, r.points).d < d)) lined++;
    }
    return lined / n >= NEAR.share ? [i] : [];
  });
}

/** The class of the street outside a place on the boundary: the highest within reach, or null where none is. */
export function classOutside(at: Pt, s: Surroundings | null | undefined): ExternalClass | null {
  const near = (s?.streets ?? []).filter(isRoad).filter((r) => nearest(at, r.points).d < NEAR.street).map((r) => r.kind);
  return (RANK.find((k) => near.includes(k as ExternalClass)) as ExternalClass | undefined) ?? null;
}

export interface Connection { at: Pt; from: string; kind: ExternalClass }
/**
 * Where streets could meet the site: a street that ends at it, and a street that ends across the road from it, so a new
 * street lines up with the old one. The nearest place on the boundary is given.
 */
export function connections(ring: readonly Pt[], s: Surroundings, kept: readonly Polygon[] = []): Connection[] {
  if (ring.length < 3) return [];
  const edge = [...ring, ring[0]!], site = { outer: [...ring], holes: [] }, roads = s.streets.filter(isRoad), out: Connection[] = [];
  const ends = roads.flatMap((r) => [{ r, end: r.points[0]!, back: r.points[1]! }, { r, end: r.points.at(-1)!, back: r.points.at(-2)! }]);
  // A way in needs land behind it, so none goes where natural land is kept along the edge.
  const closed = (p: Pt) => kept.some((k) => pointInPolygon(p, k) || nearest(p, [...k.outer, k.outer[0]!]).d < NEAR.kept);
  const add = (c: Connection) => { if (!closed(c.at) && !out.some((o) => dist(o.at, c.at) < NEAR.street)) out.push(c); };
  for (const { r, end, back } of ends) {
    if (pointInPolygon(end, site)) continue;
    const meets = roads.filter((o) => o !== r && nearest(end, o.points).d < 1), l = dist(end, back) || 1, ahead = { x: end.x + ((end.x - back.x) / l) * NEAR.across, y: end.y + ((end.y - back.y) / l) * NEAR.across };
    const name = r.name ?? 'A street', hit = nearest(end, edge);
    if (!meets.length) { if (hit.d < NEAR.stub) add({ at: hit.at, from: `${name} ends here`, kind: r.kind }); continue; }
    // A street that ends at the road beside the site, pointing at it. One that goes on under another name is not an end.
    const road = meets.find((o) => nearest(end, o.points).d < 1 && o.points.slice(1, -1).some((p) => dist(p, end) < 1));
    if (!road || !pointInPolygon(ahead, site)) continue;
    let at = hit.at, least = Infinity;
    for (let k = 1; k <= NEAR.across; k++) { const p = { x: end.x + ((ahead.x - end.x) * k) / NEAR.across, y: end.y + ((ahead.y - end.y) * k) / NEAR.across }, h = nearest(p, edge); if (h.d < least) { least = h.d; at = h.at; } }
    add({ at, from: `across from ${name}`, kind: road.kind as ExternalClass });
  }
  // Land no street points at yet, such as a farm: a place on each road beside it, or two on a long front, clear of the corners and of the places above.
  const step = NEAR.step, beside = new Map<string, { at: Pt; kind: ExternalClass }[][]>();
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, n = Math.max(1, Math.round(dist(a, b) / step));
    for (let k = 0; k < n; k++) {
      const p = { x: a.x + ((b.x - a.x) * (k + 0.5)) / n, y: a.y + ((b.y - a.y) * (k + 0.5)) / n };
      let hit: { r: NearStreet & { kind: ExternalClass }; d: number } | null = null;
      for (const r of roads) { const h = nearest(p, r.points); if (h.d < NEAR.street && h.d < (hit?.d ?? Infinity)) hit = { r, d: h.d }; }
      if (!hit || closed(p)) continue;
      const key = hit.r.name ?? `unnamed ${roads.indexOf(hit.r)}`, runs = beside.get(key) ?? [], last = runs.at(-1);
      if (last && dist(last.at(-1)!.at, p) < step * 4) last.push({ at: p, kind: hit.r.kind }); else runs.push([{ at: p, kind: hit.r.kind }]);
      beside.set(key, runs);
    }
  });
  for (const [key, runs] of beside) for (const run of runs) {
    const long = run.length * step, spots = long < NEAR.front ? [] : long < 2 * NEAR.apart ? [0.5] : [0.25, 0.75];
    for (const t of spots) { const c = run[Math.floor(run.length * t)]!; if (!out.some((o) => dist(o.at, c.at) < NEAR.apart)) out.push({ at: c.at, from: `on ${key.startsWith('unnamed ') ? 'the road beside the site' : key}`, kind: c.kind }); }
  }
  return out;
}

/** The nearest mapped stop, and how far it is in a straight line (m). */
export function nearestStop(p: Pt, s: Surroundings | null | undefined): { at: Pt; d: number } | null {
  return (s?.places ?? []).filter((x) => x.kind === 'stop').map((x) => ({ at: x.at, d: dist(x.at, p) })).sort((a, b) => a.d - b.d)[0] ?? null;
}

/** Clean what a saved project holds; anything malformed is dropped and can be read again. */
export function sanitiseSurroundings(raw: unknown): Surroundings | null {
  const r = raw as Surroundings | null;
  const pt = (p: Pt | undefined): boolean => !!p && Number.isFinite(p.x) && Number.isFinite(p.y), ring = (l: Pt[] | undefined, n: number) => Array.isArray(l) && l.length >= n && l.every(pt);
  if (!r || typeof r !== 'object' || typeof r.read !== 'string' || ![r.buildings, r.streets, r.areas, r.places].every(Array.isArray)) return null;
  return { read: r.read, buildings: r.buildings.filter((b) => ring(b?.ring, 3)), streets: r.streets.filter((b) => ring(b?.points, 2)), areas: r.areas.filter((b) => ring(b?.ring, 3)), places: r.places.filter((b) => pt(b?.at)), streams: (Array.isArray(r.streams) ? r.streams : []).filter((b) => ring(b?.points, 2)), ...(typeof r.authority === 'string' ? { authority: r.authority } : {}) };
}

export interface NearWater { what: 'stream' | 'water' | 'wetland'; name?: string; /** Metres from the site; 0 where it is on the site or touches it. */ d: number }
/** Streams, ponds and wetlands near the site, nearest first, one of each name. How far a plan stays from them is for the conservation authority to say. */
export function nearWater(ring: readonly Pt[], s: Surroundings | null, within = 120): NearWater[] {
  if (!s || ring.length < 3) return [];
  const site = { outer: [...ring], holes: [] }, edge = [...ring, ring[0]!];
  const off = (l: readonly Pt[], shut: boolean) => {
    const own = shut ? [...l, l[0]!] : l;
    if (l.some((p) => pointInPolygon(p, site)) || (shut && pointInPolygon(ring[0]!, { outer: [...l], holes: [] }))) return 0;
    for (let i = 0; i + 1 < own.length; i++) for (let k = 0; k + 1 < edge.length; k++) if (crosses(own[i]!, own[i + 1]!, edge[k]!, edge[k + 1]!)) return 0;
    return Math.min(...own.map((p) => nearest(p, edge).d), ...ring.map((p) => nearest(p, own).d));
  };
  const all: NearWater[] = [...s.streams.map((r) => ({ what: 'stream' as const, ...(r.name ? { name: r.name } : {}), d: off(r.points, false) })), ...s.areas.flatMap((a) => (a.kind === 'water' || a.kind === 'wetland' ? [{ what: a.kind, d: off(a.ring, true) }] : []))];
  const seen = new Set<string>();
  return all.filter((w) => w.d <= within).sort((a, b) => a.d - b.d).filter((w) => { const k = `${w.what} ${w.name ?? ''}`; return seen.has(k) ? false : !!seen.add(k); });
}
const turn = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

/**
 * Where the site most likely drains, for want of ground levels: the place on its edge nearest a stream within reach, a
 * named one before a ditch. Only a guide for where a pond goes: the map does not say which way the land falls.
 */
export function likelyOutlet(ring: readonly Pt[], s: Surroundings | null | undefined, within = 120): { at: Pt; name?: string } | null {
  if (!s || ring.length < 3) return null;
  const edge = [...ring, ring[0]!];
  const all = s.streams.map((r) => {
    let best: { at: Pt; d: number } | null = null;
    for (const p of r.points) { const h = nearest(p, edge); if (h.d < (best?.d ?? Infinity)) best = h; }
    for (const p of ring) { const d = nearest(p, r.points).d; if (d < (best?.d ?? Infinity)) best = { at: p, d }; }
    return { r, best };
  }).filter((x) => x.best && x.best.d <= within).sort((a, b) => Number(!!b.r.name) - Number(!!a.r.name) || a.best!.d - b.best!.d)[0];
  return all ? { at: all.best!.at, ...(all.r.name ? { name: all.r.name } : {}) } : null;
}
