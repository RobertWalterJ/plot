/**
 * The ground floor of an apartment building (SPEC Phase 17): the lobby, shops with their back of house, service rooms
 * and homes, on one corridor behind the street front.
 *
 * Every shop has a rear door on the corridor, and the corridor has its own way out to the loading space, so goods and
 * waste do not go through the shop front, the lobby or an exit passage. Every room and home placed here touches the
 * corridor, except a transformer vault, which opens outside. Space no corridor reaches is storage. Pure functions.
 */
import { pt, type Pt } from '../geometry/index.ts';
import type { Box } from './apartmentForm.ts';
import { boxArea } from './apartmentForm.ts';
import { GOOD_WIDTH } from './apartmentFloor.ts';
import { coreRow, type CoreRoom, type StairEnd } from './buildingCore.ts';

export interface GroundRoom { id: string; area: number; /** Least side (m). */ side?: number; /** Take the largest stretch left where the whole room does not fit. */ shrink?: boolean }
export interface GroundInput {
  ground: Box;
  /** Stairs at the outside wall, and the lifts and rooms or the core, which stand on every floor. */
  stairs: readonly (Box & { door: StairEnd })[]; rooms: readonly CoreRoom[]; core: Box | null;
  /** The corridor across the building (y0 to y1). */
  spine: { y0: number; y1: number };
  /** Ground behind the shop fronts, and where the shop doors stand along the street wall. */
  shops: readonly Box[]; /** The part of that which is shop floor; the rest is for the rooms and corridor behind. */ shopShare: number; shopDoors: readonly number[];
  /** The lobby door along the street wall. */
  door: number | null;
  /** Where along the building a shared amenity room goes, beside its outdoor space; by the entrance where left out. */
  amenityAt?: number;
  /** A second way in from the parking, along the back wall; null where there is none. */
  rear: number | null;
  /** Whether a walk reaches the back wall here; every spot will do when not given. */
  walked?: (x: number) => boolean;
  wanted: readonly GroundRoom[];
  /** The average home (m2), and the deepest a home may be from its window to the corridor (m). */
  home: number; deepest: number;
  /** Where the loading space is along the building, to put the way out near it. */
  loading: number | null;
}
export interface GroundPlan {
  halls: Box[]; lobby: Box | null;
  /** Where the rear entrance meets the outside; null where no passage to it fits. */
  rear: Pt | null;
  /** The passage from each stair at the outside wall to its own door outside. */
  exits: Box[]; /** Stairs left with no passage beside them. */ blocked: number;
  /** The way out for goods and waste, and where it meets the outside. Where the corridor stands at the outside wall there is only a door. */
  way: Box | null; out: Pt | null;
  sales: Box[]; /** The rear door of each shop, on the corridor. */ backs: Pt[]; /** Shops with no rear door. */ cut: number;
  /** The shop floor asked for (m2). A shop holds its own storage, so this is all there is of it. */
  asked: number; homes: Box[]; /** Space on the corridor too deep or too narrow for a home. */ amenity: Box[]; storage: Box[];
  placed: { id: string; box: Box }[]; left: string[];
}

/** Least side of a room and of a stretch worth using (m). */
const LEAST = 2;
interface Strip extends Box { /** Whether it stands on the corridor. */ on: boolean; back: boolean; shop: boolean }

/**
 * The way out at the ground for a stair whose half landing is at the outside wall, where a door would have no headroom
 * under it: a passage as wide as one flight, beside the stair, from the floor landing to the outside. Null where neither side is free.
 */
export function exitPassage(stair: Box, ground: Box, taken: readonly Box[]): Box | null {
  const w = (stair.x1 - stair.x0) / 2, at = (x0: number): Box => ({ x0, x1: x0 + w, y0: stair.y0, y1: ground.y1 });
  const free = [at(stair.x0 - w), at(stair.x1)].filter((b) => b.x0 >= ground.x0 - 1e-6 && b.x1 <= ground.x1 + 1e-6 && !taken.some((o) => Math.min(o.x1, b.x1) - Math.max(o.x0, b.x0) > 0.01 && Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0) > 0.01));
  // The side away from the lifts leaves the rooms beside them whole.
  const clear = (b: Box) => Math.min(Infinity, ...taken.map((o) => Math.max(o.x0 - b.x1, b.x0 - o.x1)).filter((n) => n > 0.01));
  return free.sort((a, b) => clear(b) - clear(a))[0] ?? null;
}

/** Shops stop at the corridor, so each takes the length of street its floor area needs, up to the lobby, the next shop or the end of the building. */
function widened({ ground: g, spine, shops, shopShare, door }: GroundInput): Box[] {
  const deep = Math.max(g.y0, spine.y0) - g.y0, half = coreRow('ground.lobby').value / 2;
  if (deep < 0.5) return [...shops];
  return shops.map((s) => {
    const need = (boxArea(s) * shopShare) / deep, others = shops.filter((o) => o !== s);
    const hi = Math.min(g.x1, ...others.filter((o) => o.x0 >= s.x1 - 0.01).map((o) => o.x0), door !== null && door - half >= s.x1 - 0.01 ? door - half : Infinity), lo = Math.max(g.x0, ...others.filter((o) => o.x1 <= s.x0 + 0.01).map((o) => o.x1), door !== null && door + half <= s.x0 + 0.01 ? door + half : -Infinity);
    const x1 = Math.min(hi, s.x0 + need), x0 = Math.min(s.x0, Math.max(lo, x1 - need));
    return { ...s, x0, x1: hi - x1 < LEAST ? hi : x1 };
  });
}

export function planGround(given: GroundInput): GroundPlan {
  const q = { ...given, shops: widened(given) };
  const g = q.ground, w = coreRow('ground.service.width').value, reach = coreRow('door').value / 2 + coreRow('wall').value, shallow = coreRow('home.depth.least').value;
  const c0 = Math.max(g.y0, q.spine.y0), c1 = Math.min(g.y1, q.spine.y1), out: GroundPlan = { halls: [], lobby: null, rear: null, exits: [], blocked: 0, way: null, out: null, sales: [], backs: [], cut: 0, asked: 0, homes: [], amenity: [], storage: [], placed: [], left: [] };
  const near = q.core && { x0: Math.max(g.x0, q.core.x0 - w), x1: Math.min(g.x1, q.core.x1 + w), y0: Math.max(g.y0, q.core.y0 - w), y1: Math.min(g.y1, q.core.y1 + w) };
  // The halls round a core meet the corridor: they reach to it where it passes clear of them, and take it in where it runs into them.
  const clear = !!near && (near.y0 >= c1 - 1e-6 || near.y1 <= c0 + 1e-6), ring = near && { ...near, y0: near.y0 >= c1 - 1e-6 ? c1 : clear ? near.y0 : Math.min(near.y0, c0), y1: near.y1 <= c0 + 1e-6 ? c0 : clear ? near.y1 : Math.max(near.y1, c1) };

  // What stands on the ground already. A stair at the outside wall takes its passage with it.
  const solid: (Box & { hall?: boolean })[] = ring ? [{ ...ring, hall: true }] : q.rooms.map((r) => r.box), taken: Box[] = [...q.stairs, ...q.rooms.map((r) => r.box), ...(ring ? [ring] : [])];
  for (const s of q.stairs) {
    const beside = s.door === 'y0' ? exitPassage({ ...s, y0: c1 }, g, taken.filter((o) => o !== s)) : null, box = beside && { ...beside, y0: s.y0 };
    if (box) { out.exits.push(box); taken.push(box); solid.push({ ...box, y0: c1 }); } else if (s.door === 'y0') out.blocked++;
    solid.push(s.door === 'y0' ? { x0: s.x0, x1: s.x1, y0: c1, y1: s.y1 } : { x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 });
    if (s.door === 'y0' && s.y0 > c1 + 0.01) for (const b of [s, ...(box ? [box] : [])]) out.halls.push({ x0: b.x0, x1: b.x1, y0: c1, y1: s.y0 });
  }

  /** The land in front of the corridor and behind it, in stretches of one depth. */
  const strips = (back: boolean): Strip[] => {
    const [y0, y1] = back ? [c1, g.y1] : [g.y0, c0];
    if (y1 - y0 < 0.5) return [];
    const near = solid.filter((b) => b.y1 > y0 + 0.01 && b.y0 < y1 - 0.01), xs = [...new Set([g.x0, g.x1, ...near.flatMap((b) => [b.x0, b.x1]), ...q.shops.flatMap((b) => [b.x0, b.x1])])].filter((x) => x >= g.x0 - 1e-9 && x <= g.x1 + 1e-9).sort((a, b) => a - b), all: Strip[] = [];
    for (let i = 1; i < xs.length; i++) {
      const x0 = xs[i - 1]!, x1 = xs[i]!, m = (x0 + x1) / 2;
      if (x1 - x0 < 1e-6) continue;
      const over = near.filter((b) => b.x0 < m && b.x1 > m), shop = q.shops.some((b) => b.x0 < m && b.x1 > m);
      const edge = back ? Math.max(y0, ...over.map((b) => b.y1)) : Math.min(y1, ...over.map((b) => b.y0)), top = over.filter((b) => Math.abs((back ? b.y1 : b.y0) - edge) < 1e-6);
      const s: Strip = { x0, x1, y0: back ? edge : y0, y1: back ? y1 : edge, back, shop, on: !over.length || top.some((b) => b.hall) }, last = all.at(-1);
      if (s.y1 - s.y0 < 0.01) continue;
      if (last && Math.abs(last.x1 - x0) < 1e-6 && last.on === s.on && last.shop === shop && Math.abs(last.y0 - s.y0) < 1e-6 && Math.abs(last.y1 - s.y1) < 1e-6) last.x1 = x1; else all.push(s);
    }
    return all;
  };
  let free: Strip[] = [...strips(false), ...strips(true)];
  /** Take a piece off a stretch. */
  const take = (s: Strip, x0: number, x1: number) => { free = free.flatMap((o) => (o !== s ? [o] : [{ ...s, x1: x0 }, { ...s, x0: x1 }].filter((p) => p.x1 - p.x0 > 1e-6))); };

  const lobbyWide = coreRow('ground.lobby').value;
  if (q.door !== null) {
    const x = q.door, s = free.filter((o) => !o.back && o.on && !o.shop && o.x1 - o.x0 >= LEAST - 1e-6 && o.x0 - lobbyWide / 2 <= x && o.x1 + lobbyWide / 2 >= x).sort((a, b) => Math.max(a.x0 - x, x - a.x1) - Math.max(b.x0 - x, x - b.x1))[0];
    if (s) { const wide = Math.min(lobbyWide, s.x1 - s.x0), x0 = Math.min(s.x1 - wide, Math.max(s.x0, x - wide / 2)); out.lobby = { x0, x1: x0 + wide, y0: s.y0, y1: s.y1 }; take(s, x0, x0 + wide); }
  }

  // The way in from the parking, as a passage from the corridor to the back wall.
  if (q.rear !== null) {
    const x = Math.min(g.x1 - reach, Math.max(g.x0 + reach, q.rear));
    if (g.y1 - c1 < 0.5) out.rear = pt(x, g.y1);
    else {
      const at = free.filter((s) => s.back && s.on && !s.shop && s.x1 - s.x0 >= w - 1e-6).flatMap((s) => [s.x0, s.x1 - w, Math.min(s.x1 - w, Math.max(s.x0, x - w / 2))].map((x0, k) => ({ s, x0, far: Math.abs(x0 + w / 2 - x) + (k === 2 ? 1e3 : 0) }))).filter((o) => !q.walked || q.walked(o.x0 + w / 2)).sort((a, b) => a.far - b.far)[0];
      if (at) { out.halls.push({ x0: at.x0, x1: at.x0 + w, y0: at.s.y0, y1: at.s.y1 }); out.rear = pt(at.x0 + w / 2, g.y1); take(at.s, at.x0, at.x0 + w); }
    }
  }

  // The way out for goods and waste, beside the loading space, clear of the exit passages.
  const middle = (g.x0 + g.x1) / 2, load = q.loading ?? middle;
  if (q.shops.length || q.wanted.length) {
    if (g.y1 - c1 < 0.5) out.out = pt(Math.min(g.x1 - reach, Math.max(g.x0 + reach, load)), g.y1);
    else {
      const at = free.filter((s) => s.back && s.on && s.x1 - s.x0 >= w - 1e-6).flatMap((s) => [s.x0, s.x1 - w].map((x0) => ({ s, x0, far: Math.abs(x0 + w / 2 - load) }))).sort((a, b) => a.far - b.far)[0];
      if (at) { out.way = { x0: at.x0, x1: at.x0 + w, y0: at.s.y0, y1: at.s.y1 }; out.out = pt(at.x0 + w / 2, g.y1); take(at.s, at.x0, at.x0 + w); }
    }
  }

  // Rooms: garbage under its chute, the shops' waste behind the shops, the rest beside the way out, and fire control by the entrance.
  const chute = q.rooms.find((r) => r.kind === 'chute')?.box, shopX = q.shops[0] ? (q.shops[0].x0 + q.shops[0].x1) / 2 : middle, wayX = out.out?.x ?? middle;
  const first = (id: string) => (id === 'garbage' ? 0 : id === 'vault' ? 1 : id === 'amenity' ? 3 : 2);
  for (const r of [...q.wanted].sort((a, b) => first(a.id) - first(b.id) || b.area - a.area)) {
    const front = r.id === 'fireControl', outside = r.id === 'vault', side = r.side ?? LEAST, goal = r.id === 'garbage' && chute ? (chute.x0 + chute.x1) / 2 : r.id === 'shopGarbage' ? shopX : front ? q.door ?? middle : r.id === 'amenity' ? q.amenityAt ?? q.door ?? middle : wayX;
    const at = free.filter((s) => s.on || (outside && s.back)).flatMap((s) => {
      // A room takes the whole of a stretch that would be left too narrow to use.
      const deep = s.y1 - s.y0, all = s.x1 - s.x0, least = Math.max(side, r.area / deep), wide = all - least < LEAST && all >= least && r.area / all >= side ? all : least;
      if (wide > s.x1 - s.x0 + 1e-6 || r.area / wide < Math.min(side, LEAST) - 1e-6 || (s.shop && !s.back)) return [];
      return [s.x0, s.x1 - wide].map((x0) => ({ s, x0, wide, rank: (s.back === front ? 2 : 0) + (s.shop && r.id !== 'shopGarbage' ? 1 : 0), far: Math.abs(x0 + wide / 2 - goal) }));
    }).sort((a, b) => a.rank - b.rank || a.far - b.far)[0];
    if (!at) {
      const s = r.shrink ? free.filter((o) => o.on && (o.back || !o.shop) && o.x1 - o.x0 >= side && o.y1 - o.y0 >= side).sort((a, b) => Number(b.back) - Number(a.back) || boxArea(b) - boxArea(a))[0] : undefined;
      if (!s) { out.left.push(r.id); continue; }
      out.placed.push({ id: r.id, box: { x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 } });
      take(s, s.x0, s.x1);
      continue;
    }
    const { s, x0, wide } = at, deep = r.area / wide, wall = outside === s.back;
    out.placed.push({ id: r.id, box: { x0, x1: x0 + wide, y0: wall ? s.y1 - deep : s.y0, y1: wall ? s.y1 : s.y0 + deep } });
    if (!s.back && !outside) out.placed.at(-1)!.box = { x0, x1: x0 + wide, y0: s.y1 - deep, y1: s.y1 };
    const box = out.placed.at(-1)!.box;
    if (box.y0 - s.y0 > 0.3) out.storage.push({ x0, x1: x0 + wide, y0: s.y0, y1: box.y0 });
    if (s.y1 - box.y1 > 0.3) out.storage.push({ x0, x1: x0 + wide, y0: box.y1, y1: s.y1 });
    take(s, x0, x0 + wide);
  }

  // Shops at the street, each with a rear door; homes, amenity space and storage in what is left. Behind the shops the floor is one stretch again.
  out.asked = given.shopShare * given.shops.reduce((s, b) => s + boxArea(b), 0);
  for (const s of free) if (s.back) s.shop = false;
  free.sort((a, b) => Number(a.back) - Number(b.back) || a.x0 - b.x0);
  free = free.reduce<Strip[]>((all, s) => { const l = all.at(-1); if (l && l.back && s.back && l.on === s.on && Math.abs(l.x1 - s.x0) < 1e-6 && Math.abs(l.y0 - s.y0) < 1e-6 && Math.abs(l.y1 - s.y1) < 1e-6) all[all.length - 1] = { ...l, x1: s.x1 }; else all.push(s); return all; }, []);
  const vault = out.placed.find((p) => p.id === 'vault')?.box, beside = (s: Box) => !!vault && s.x0 < vault.x1 + 0.01 && s.x1 > vault.x0 - 0.01;
  for (const s of free) {
    const wide = s.x1 - s.x0, deep = s.y1 - s.y0, box: Box = { x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 };
    if (s.shop && !s.back) out.sales.push(box);
    else if (!s.shop && s.on && deep >= shallow && deep <= q.deepest && wide >= GOOD_WIDTH - 1e-6 && wide * deep >= 0.55 * q.home && !beside(s)) { const n = Math.max(1, Math.min(Math.round((wide * deep) / q.home), Math.floor(wide / GOOD_WIDTH + 1e-6))); for (let i = 0; i < n; i++) out.homes.push({ ...box, x0: s.x0 + (wide * i) / n, x1: s.x0 + (wide * (i + 1)) / n }); }
    else if (!s.shop && s.on && wide >= 2 * LEAST && deep >= 2 * LEAST) out.amenity.push(box);
    else out.storage.push(box);
  }
  const doors = free.filter((s) => s.shop && !s.back && s.on && s.x1 - s.x0 >= 2 * reach);
  for (const shop of q.shops) {
    const own = doors.filter((s) => s.x1 > shop.x0 + 0.01 && s.x0 < shop.x1 - 0.01), at = q.shopDoors.filter((x) => x >= shop.x0 - 0.01 && x <= shop.x1 + 0.01);
    for (const x of at.length ? at : [(shop.x0 + shop.x1) / 2]) {
      const near = own.map((s) => ({ s, x: Math.min(s.x1 - reach, Math.max(s.x0 + reach, x)) })).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
      if (near) out.backs.push(pt(near.x, near.s.y1)); else out.cut++;
    }
  }

  // The corridor runs as far as the last door on it. What is left past its end goes to the shop or to storage.
  const need = [...q.stairs, ...q.rooms.map((r) => r.box), ...out.exits, ...(out.way ? [out.way] : []), ...(out.rear ? [{ x0: out.rear.x - w / 2, x1: out.rear.x + w / 2 }] : []), ...(out.lobby ? [out.lobby] : []), ...(ring ? [ring] : []), ...out.backs.map((p) => ({ x0: p.x - reach, x1: p.x + reach })), ...out.placed.filter((p) => p.id !== 'vault').map((p) => p.box)];
  const doorOf = [...out.homes, ...out.amenity], lo = Math.min(...need.map((b) => b.x0), ...doorOf.map((b) => b.x1 - 2 * reach), ...(out.out ? [out.out.x - reach] : [])), hi = Math.max(...need.map((b) => b.x1), ...doorOf.map((b) => b.x0 + 2 * reach), ...(out.out ? [out.out.x + reach] : []));
  const a = lo - g.x0 < 1 ? g.x0 : lo, z = g.x1 - hi < 1 ? g.x1 : hi;
  if (Number.isFinite(a) && Number.isFinite(z)) {
    for (const [x0, x1] of ring && !clear ? [[a, ring.x0], [ring.x1, z]] as const : [[a, z]] as const) if (x1 - x0 > 0.01) out.halls.push({ x0, x1, y0: c0, y1: c1 });
    for (const [x0, x1] of [[g.x0, a], [z, g.x1]] as const) if (x1 - x0 > 0.01) (q.shops.some((s) => s.x0 <= x0 + 0.01 && s.x1 >= x1 - 0.01) ? out.sales : out.storage).push({ x0, x1, y0: c0, y1: c1 });
  }
  if (ring && q.core) { const k = q.core; out.halls.push(...[{ ...ring, y1: k.y0 }, { ...ring, y0: k.y1 }, { ...ring, x1: k.x0, y0: k.y0, y1: k.y1 }, { ...ring, x0: k.x1, y0: k.y0, y1: k.y1 }].filter((b) => boxArea(b) > 1e-6 && b.x1 > b.x0 && b.y1 > b.y0)); }
  return out;
}
