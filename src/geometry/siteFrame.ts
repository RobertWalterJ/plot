/**
 * A site's own frame (SPEC 26.15). The same land can be drawn anywhere on the sheet, turned any way, gone round from any
 * corner, and with extra points along its straight sides. None of that is a planning decision, so none of it may change the
 * plan. The generators search in steps from a first corner and settle near ties by the order they meet them in, so each stage
 * works in a frame taken from the land itself: along the longer side of the tightest rectangle round the site, from the end
 * and the side with less of the land. What does belong to the ground under the drawing (a compass bearing, levels) is
 * carried into the frame and is not made to agree.
 *
 * The frame is three places on the ground, so whatever moves a whole project moves its frame with it.
 */
import { bounds, centroid, signedArea, type Pt } from './index.ts';

export interface SiteFrame { /** Where the frame starts. */ at: Pt; /** A place along it from there, and one across it, each `REACH` away. */ along: Pt; across: Pt }

/** The grid places are held to inside the frame (m): the same as the polygon library's, so nothing is lost to it that was not lost already. */
const GRID = 1e-6;
/** How far the two places that give the directions stand from the first (m): far enough that rounding in them turns nothing. */
const REACH = 1000;
/** A corner this near the line through its neighbours is no corner (m), and sizes this near each other are the same (share). */
const FLAT = 2 * GRID, SAME = 1e-6;

const snap = (v: number) => { const r = Math.round(v / GRID) * GRID; return Math.abs(r) < GRID / 2 ? 0 : Number(r.toFixed(6)); };

/** A ring by its corners alone: no point twice, and none part way along a straight side. */
export function corners(ring: readonly Pt[]): Pt[] {
  let out = ring.filter((p, i) => { const q = ring[(i + ring.length - 1) % ring.length]!; return Math.hypot(p.x - q.x, p.y - q.y) > FLAT; });
  for (let again = true; again && out.length > 3;) {
    again = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length]!, p = out[i]!, b = out[(i + 1) % out.length]!, ux = b.x - a.x, uy = b.y - a.y, l = Math.hypot(ux, uy);
      // Between its neighbours and on the line of them: a spike that runs back on itself is not between them, and stays.
      const t = l ? ((p.x - a.x) * ux + (p.y - a.y) * uy) / (l * l) : -1;
      if (t > 0 && t < 1 && Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux) / l <= FLAT) { out = out.filter((_, k) => k !== i); again = true; i--; }
    }
  }
  return out;
}

const place = (f: SiteFrame) => {
  const ux = (f.along.x - f.at.x) / REACH, uy = (f.along.y - f.at.y) / REACH, vx = (f.across.x - f.at.x) / REACH, vy = (f.across.y - f.at.y) / REACH;
  return {
    into: (p: Pt): Pt => { const x = p.x - f.at.x, y = p.y - f.at.y; return { x: snap(x * ux + y * uy), y: snap(x * vx + y * vy) }; },
    back: (p: Pt): Pt => ({ x: f.at.x + p.x * ux + p.y * vx, y: f.at.y + p.x * uy + p.y * vy }),
    turn: Math.atan2(uy, ux), mirrored: ux * vy - uy * vx < 0,
  };
};

/**
 * The frame of a site. `marks` are places that belong to the plan, such as its ways in: they settle it only where the land is
 * the same from both ends or both sides. `then` are further places, a list at a time, each read only where all before it are level.
 * Null for a ring that is no site.
 */
export function siteFrame(ring: readonly Pt[], marks: readonly Pt[] = [], then: readonly (readonly Pt[])[] = []): SiteFrame | null {
  // Worked out from a corner of the site: at map coordinates, millions of metres from their origin, a middle or an area loses the digits a tie turns on.
  const from = ring[0]; if (!from) return null;
  const near = (p: Pt) => ({ x: p.x - from.x, y: p.y - from.y }), site = corners(ring.map(near));
  if (site.length < 3 || Math.abs(signedArea(site)) < GRID) return null;
  // The tightest rectangle round a shape has a side along one of its sides or along a chord between two of its corners that all the rest lie on one side of.
  const dirs: { x: number; y: number }[] = [];
  for (const [i, a] of site.entries()) for (const b of site.slice(i + 1)) {
    const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < FLAT) continue;
    const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, off = site.map((p) => (p.x - a.x) * u.y - (p.y - a.y) * u.x);
    if (off.every((d) => d <= FLAT) || off.every((d) => d >= -FLAT)) dirs.push(u);
  }
  const boxes = dirs.map((u) => { const b = bounds(site.map((p) => ({ x: p.x * u.x + p.y * u.y, y: p.y * u.x - p.x * u.y }))), w = b.maxX - b.minX, h = b.maxY - b.minY; return { u, w, h, area: w * h }; });
  const least = Math.min(...boxes.map((b) => b.area)), size = Math.sqrt(least);
  const mid = centroid(site), sound = (l: readonly Pt[]) => l.filter((m) => Number.isFinite(m.x) && Number.isFinite(m.y)).map(near), first = sound(marks), rest = then.map(sound);
  // Places in order, so it does not matter which was named first.
  const listed = (l: number[][]) => [...l].sort((x, y) => (Math.abs(x[0]! - y[0]!) > FLAT ? x[0]! - y[0]! : x[1]! - y[1]!)).flat();
  type Way = { u: Pt; v: Pt; key: number[] };
  const ways = boxes.filter((b) => b.area <= least * (1 + SAME)).flatMap(({ u, w, h }): Way[] => {
    const n = { x: -u.y, y: u.x }, long = w > h * (1 + SAME) ? [[u, n]] : h > w * (1 + SAME) ? [[n, u]] : [[u, n], [n, u]];
    return (long as [Pt, Pt][]).flatMap(([a, c]) => [1, -1].flatMap((s) => [1, -1].map((t): Way => {
      const along = { x: s * a.x, y: s * a.y }, across = { x: t * c.x, y: t * c.y }, on = (p: Pt): Pt => ({ x: p.x * along.x + p.y * along.y, y: p.x * across.x + p.y * across.y });
      const q = site.map(on), b = bounds(q), c0 = on(mid), rel = (p: Pt) => [p.x - b.minX, p.y - b.minY];
      const lean = (v: number, lo: number, hi: number) => (2 * v - lo - hi) / size;
      // Less of the land at the start and on the near side; then the ways in farther along and nearer; then the corners in order.
      // Any end would do, so long as it is always the same one. This was the best of the four over nineteen plans (SPEC 26.15).
      return { u: along, v: across, key: [-lean(c0.x, b.minX, b.maxX), -lean(c0.y, b.minY, b.maxY), ...listed(first.map((m) => rel(on(m))).map(([x, y]) => [-x!, y!])), ...listed(q.map(rel)), ...rest.flatMap((l) => listed(l.map((m) => rel(on(m))).map(([x, y]) => [-x!, y!])))].map((x, i) => (i < 2 ? x : x / size)) };
    })));
  });
  // One thing at a time, and only what is still level goes on to the next.
  let left = ways;
  for (let k = 0; left.length > 1 && k < left[0]!.key.length; k++) { const low = Math.min(...left.map((w) => w.key[k]!)); left = left.filter((w) => w.key[k]! <= low + SAME); }
  // What is level in everything is the same problem from either end. The one nearest to how it is drawn is as good as any.
  const { u, v } = left.reduce((a, b) => (b.u.x + b.v.y > a.u.x + a.v.y + SAME ? b : a));
  const b = bounds(site.map((p) => ({ x: p.x * u.x + p.y * u.y, y: p.x * v.x + p.y * v.y }))), at = { x: from.x + b.minX * u.x + b.minY * v.x, y: from.y + b.minX * u.y + b.minY * v.y };
  const clean = (p: Pt) => ({ x: p.x === 0 ? 0 : p.x, y: p.y === 0 ? 0 : p.y });
  return { at: clean(at), along: clean({ x: at.x + REACH * u.x, y: at.y + REACH * u.y }), across: clean({ x: at.x + REACH * v.x, y: at.y + REACH * v.y }) };
}

/** The same frame from another end of the site, or from its other side. Laid out from there the streets differ, on the same land. */
export function otherEnd(f: SiteFrame, ring: readonly Pt[], end: { far?: boolean; over?: boolean }): SiteFrame {
  const p = place(f), b = bounds(ring.map(p.into)), s = end.far ? -1 : 1, t = end.over ? -1 : 1, go = (x: number, y: number) => p.back({ x, y }), x0 = end.far ? b.maxX : 0, y0 = end.over ? b.maxY : 0;
  return { at: go(x0, y0), along: go(x0 + s * REACH, y0), across: go(x0, y0 + t * REACH) };
}

const RINGS = new Set(['outer', 'ring', 'boundary']);
/** Every place in a value taken through `to`: a place is anything with a number x and a number y. Rings keep the way they run where `flip` would turn it round. */
function carried<T>(v: T, to: (p: Pt) => Pt, flip: boolean): T {
  if (Array.isArray(v)) return v.map((x) => carried(x, to, flip)) as T;
  if (!v || typeof v !== 'object' || ArrayBuffer.isView(v) || v instanceof Map || v instanceof Set) return v;
  const o = v as Record<string, unknown>;
  if (typeof o.x === 'number' && typeof o.y === 'number') return { ...o, ...to(o as unknown as Pt) } as T;
  return Object.fromEntries(Object.entries(o).map(([k, x]) => {
    const y = carried(x, to, flip);
    return [k, !flip || !Array.isArray(y) ? y : RINGS.has(k) ? [...y].reverse() : k === 'holes' ? y.map((h) => (Array.isArray(h) ? [...h].reverse() : h)) : y];
  })) as T;
}

/** Work done in a frame: what goes in, what comes out, and how a bearing reads there. */
export interface InFrame {
  into<T>(v: T): T;
  back<T>(v: T): T;
  /** One place on the ground, from a place in the frame. */
  ground(p: Pt): Pt;
  /** A bearing on the ground (radians from east) as it reads in the frame, and the other way. */
  bearing(a: number): number;
  bearingBack(a: number): number;
  mirrored: boolean;
}
export function inFrame(f: SiteFrame): InFrame {
  const p = place(f), sign = p.mirrored ? -1 : 1;
  // What comes out is held to the grid first, so it reads the same when it goes in again.
  const out = (q: Pt) => p.back({ x: snap(q.x), y: snap(q.y) });
  return { into: (v) => carried(v, p.into, p.mirrored), back: (v) => carried(v, out, p.mirrored), ground: p.back, bearing: (a) => sign * (a - p.turn), bearingBack: (a) => sign * a + p.turn, mirrored: p.mirrored };
}
/** Work on shapes, each piece done in a frame: what it is given goes in, and what it makes comes out. Not for work whose answer holds an angle. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const eachInFrame = <T extends Record<string, (...a: any[]) => unknown>>(f: InFrame, work: T): T =>
  Object.fromEntries(Object.entries(work).map(([k, make]) => [k, (...a: unknown[]) => f.back(make(...f.into(a)))])) as T;
/** The site's outline in its frame: its corners alone, anticlockwise from the lowest. */
export function framedRing(ring: readonly Pt[], f: InFrame): Pt[] {
  const r = corners(f.into([...ring])), run = signedArea(r) < 0 ? [...r].reverse() : r;
  const first = run.reduce((k, p, i) => { const q = run[k]!; return p.y < q.y - FLAT || (Math.abs(p.y - q.y) <= FLAT && p.x < q.x) ? i : k; }, 0);
  return [...run.slice(first), ...run.slice(0, first)];
}
export const cleanFrame = (raw: unknown): SiteFrame | null => {
  const f = raw as Partial<SiteFrame> | null, ok = (p: Pt | undefined): p is Pt => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
  if (!f || typeof f !== 'object' || !ok(f.at) || !ok(f.along) || !ok(f.across)) return null;
  const to = (p: Pt) => ({ x: p.x - f.at!.x, y: p.y - f.at!.y }), u = to(f.along), v = to(f.across), near = (n: number, want: number) => Math.abs(n - want) < 1e-3 * REACH;
  // Two square directions of the length they are drawn with: anything else would stretch the plan.
  return near(Math.hypot(u.x, u.y), REACH) && near(Math.hypot(v.x, v.y), REACH) && Math.abs(u.x * v.x + u.y * v.y) < 1e-3 * REACH * REACH ? { at: { x: f.at.x, y: f.at.y }, along: { x: f.along.x, y: f.along.y }, across: { x: f.across.x, y: f.across.y } } : null;
};
