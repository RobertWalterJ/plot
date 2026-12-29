/**
 * The inside of a development block of any shape (SPEC 26.7). One arrangement of rows answers one direction of a block. An
 * L, or a block round a park, has arms that lie another way, and rows laid out from one street never reach them. Here such a
 * block is read as wings: parts that each have their own street, and rows laid out for their own depth by the plan's own
 * townhouse layout. The parts cover the block exactly and it stays one block on every plan.
 *
 * What decides between arrangements is how much of the block is left without a purpose, not how many homes it holds.
 * Lines and outlines only, no numbers of a by-law. Pure functions.
 */
import { closestOnSegment, difference, intersection, offset, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import type { BesideStreet } from './mainStreet.ts';
import { townhouseBlock, townhouseDepths, type TownhouseInput, type TownhousePlan } from './townhouseBlock.ts';

/** Search limits, not standards: the least a part may have of the block (m2) and of a street (m), the most cuts, the arrangements carried from one cut to the next, the depths of rows tried from each street and the room added to each (m), the shortest side a cut is measured from (m), the narrowest open land that counts (m), arrangements this alike in land put to use (share of the block), the least width of a way in from a street (m), and how far from a street a front door that faces it may be (m). */
export const WINGS = { least: 600, open: 14, cuts: 3, keep: 4, depths: 3, spare: 0.5, side: 20, thin: 3, alike: 0.06, door: 8, way: 3 } as const;

/** What the land of a laid-out block is used for (m2). They add up to the block. */
export interface BlockUseOfLand {
  /** Under buildings; lanes, driveways, parking and walkways; and setbacks and yards that belong to a building or a lane. */
  buildings: number; paved: number; yards: number;
  /** Shared open space, up to what the homes there need. */
  common: number;
  /** Open land that no building, lane or walkway is beside, past the shared space the homes need. */
  unplanned: number;
  /** Where that land is. */
  where: Polygon[];
}

const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const mid = (a: Pt, b: Pt) => pt((a.x + b.x) / 2, (a.y + b.y) / 2);
/** Without the parts narrower than `by`. */
const opened = (ps: readonly Polygon[], by: number) => (ps.length ? intersection(offset(offset([...ps], -by / 2), by / 2), [...ps]) : []);

/** The account of a block's land. `yard`: how far a yard reaches from a building; `strip`: planting beside a lane (m). */
export function landOf(block: Polygon, plan: { bodies: readonly Polygon[]; paved: readonly Polygon[]; walks: readonly Polygon[]; green: readonly Polygon[]; needs: number }, reach: { yard: number; strip: number }): BlockUseOfLand {
  const whole = polygonArea(block), bodies = intersection(union([...plan.bodies]), [block]), paved = difference(intersection(union([...plan.paved, ...plan.walks]), [block]), bodies);
  const buildings = totalArea(bodies), pavedArea = totalArea(paved);
  if (!plan.bodies.length) return { buildings: 0, paved: pavedArea, yards: 0, common: 0, unplanned: whole - pavedArea, where: difference([block], paved) };
  // A walk across open land does not give the land beside it a use, so only lanes, driveways and parking have planting counted with them.
  const drives = intersection(union([...plan.paved]), [block]), near = union([...offset(bodies, reach.yard), ...(drives.length ? offset(drives, reach.strip) : []), ...paved]), away = opened(difference([block], near), WINGS.thin);
  const shared = plan.green.length ? intersection(away, [...plan.green]) : [], own = totalArea(shared), common = Math.min(own, plan.needs), where = common >= own - 1 ? difference(away, shared) : away;
  const unplanned = totalArea(away) - common;
  return { buildings, paved: pavedArea, yards: whole - buildings - pavedArea - common - unplanned, common, unplanned, where: unplanned > 1 ? where : [] };
}
export const landOfTown = (block: Polygon, t: TownhousePlan, p: TownhouseInput['params']): BlockUseOfLand =>
  landOf(block, { bodies: [...t.rows.map((r) => r.polygon), ...(t.hall ? [t.hall.polygon] : [])], paved: t.parking, walks: t.walkways, green: t.green, needs: t.greenNeeded }, { yard: p['setback.rear'], strip: p.strip });

/** Where a line from a point next meets an outline, and on which side of it. */
function meets(o: readonly Pt[], p: Pt, d: Pt): { t: number; i: number; p: Pt } | null {
  let best: { t: number; i: number; p: Pt } | null = null;
  for (let i = 0; i < o.length; i++) {
    const a = o[i]!, b = o[(i + 1) % o.length]!, ex = b.x - a.x, ey = b.y - a.y, c = d.x * ey - d.y * ex; if (Math.abs(c) < 1e-9 * (Math.hypot(ex, ey) || 1)) continue;
    const wx = a.x - p.x, wy = a.y - p.y, t = (wx * ey - wy * ex) / c, s = (wx * d.y - wy * d.x) / c;
    if (t > 0.5 && s >= -1e-9 && s <= 1 + 1e-9 && (!best || t < best.t - 1e-9)) best = { t, i, p: pt(a.x + ex * s, a.y + ey * s) };
  }
  return best;
}

/** A block cut along a line from a point on its outline to where the line next leaves it. Both parts share the cut, so no land is lost or doubled. */
export function cutAt(block: Polygon, at: { edge: number; p: Pt }, d: Pt): [Polygon, Polygon] | null {
  const o = block.outer, end = meets(o, at.p, d); if (!end) return null;
  const n = o.length, run = (from: number, to: number) => { const out: Pt[] = []; for (let i = (from + 1) % n, k = 0; k < n; i = (i + 1) % n, k++) { out.push(o[i]!); if (i === to) break; } return out; };
  if (end.i === at.edge) return null;
  const tidy = (r: Pt[]) => r.filter((p, i) => len(p, r[(i + 1) % r.length]!) > 1e-6), one = tidy([at.p, ...run(at.edge, end.i), end.p]), two = tidy([end.p, ...run(end.i, at.edge), at.p]);
  if (one.length < 3 || two.length < 3) return null;
  const parts: [Polygon, Polygon] = [polygon(one), polygon(two)];
  return Math.abs(polygonArea(parts[0]) + polygonArea(parts[1]) - polygonArea(block)) < 0.01 ? parts : null;
}

const beside = (block: Polygon, s: BesideStreet): number => block.outer.reduce((n, a, i) => { const b = block.outer[(i + 1) % block.outer.length]!, m = mid(a, b); return n + (s.points.slice(1).some((q, k) => closestOnSegment(m, s.points[k]!, q).dist < s.width / 2 + 1.5) ? len(a, b) : 0); }, 0);

/** Every cut worth trying: along the sides that meet at an inside corner, and as deep from each street as whole rows are. */
function cuts(block: Polygon, streets: readonly BesideStreet[], depths: readonly number[]): [Polygon, Polygon][] {
  const o = block.outer, n = o.length, dir = (a: Pt, b: Pt): Pt => { const l = len(a, b) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); }, out: [Polygon, Polygon][] = [];
  const add = (c: [Polygon, Polygon] | null) => { if (c && c.every((p) => polygonArea(p) >= WINGS.least)) out.push(c); };
  o.forEach((b, i) => {
    const a = o[(i + n - 1) % n]!, c = o[(i + 1) % n]!, u = dir(a, b), v = dir(b, c);
    if (u.x * v.y - u.y * v.x > -0.3) return;
    add(cutAt(block, { edge: i, p: b }, u)); add(cutAt(block, { edge: (i + n - 1) % n, p: b }, pt(-v.x, -v.y)));
  });
  o.forEach((a, i) => {
    const b = o[(i + 1) % n]!, m = mid(a, b); if (len(a, b) < WINGS.side || !streets.some((s) => s.points.slice(1).some((q, k) => closestOnSegment(m, s.points[k]!, q).dist < s.width / 2 + 1.5))) return;
    // Measured square to the street, so a rounded corner or a side at an angle does not matter: at the depth of whole rows, and half way across.
    const e = dir(a, b), w = pt(-e.y, e.x), far = meets(o, m, w); if (!far) return;
    for (const d of [...depths.map((v) => v + WINGS.spare), far.t / 2]) { if (d > far.t - WINGS.spare) continue; const c = pt(m.x + w.x * d, m.y + w.y * d), back = meets(o, c, pt(-e.x, -e.y)); if (back) add(cutAt(block, { edge: back.i, p: back.p }, e)); }
  });
  return out;
}

/**
 * Lanes of a layout that no street reaches (SPEC 26.7). Rows are laid across the box round a block and cut to its outline, so
 * where a park or another block stands in the way a lane can be left on the far side of it, with a drive that ends at the park.
 * `way`: the width of street line a way in needs (m).
 */
export function cutOff(lanes: readonly Polygon[], streets: readonly BesideStreet[], way: number = WINGS.way): Polygon[] {
  return union([...lanes]).filter((p) => p.outer.reduce((n, a, i) => { const b = p.outer[(i + 1) % p.outer.length]!, m = mid(a, b); return n + (streets.some((s) => s.points.slice(1).some((q, k) => closestOnSegment(m, s.points[k]!, q).dist < s.width / 2 + 0.5)) ? len(a, b) : 0); }, 0) < way);
}

/** Metres of public street that homes have their front doors to. */
export function facedBy(block: Polygon, plan: TownhousePlan, streets: readonly BesideStreet[]): number {
  const o = block.outer, sides = o.map((a, i) => [a, o[(i + 1) % o.length]!] as const).filter(([a, b]) => { const m = mid(a, b); return streets.some((s) => s.points.slice(1).some((q, k) => closestOnSegment(m, s.points[k]!, q).dist < s.width / 2 + 1.5)); });
  return plan.rows.reduce((n, r) => { const w = r.units.length ? len(r.units[0]!.outer[0]!, r.units[0]!.outer[1]!) : 0; return n + w * r.doors.filter((d) => sides.some(([a, b]) => { const c = closestOnSegment(d.at, a, b); return c.dist < WINGS.door && (c.pt.x - d.at.x) * d.out.x + (c.pt.y - d.at.y) * d.out.y > 0.9 * c.dist; })).length; }, 0);
}

export interface Wing { /** Metres of street its front doors are on. */ faced: number;  polygon: Polygon; front: BesideStreet; plan: TownhousePlan; land: BlockUseOfLand }
export interface Wings { wings: Wing[]; /** Parts on no street, or that no row fits: open land of the block. */ bare: Polygon[]; unplanned: number; faced: number; homes: number }

/** A development block as wings, or as one arrangement where that leaves about as little of it unplanned. Null where nothing fits. */
export function blockWings(q: Omit<TownhouseInput, 'front' | 'mix'>): Wings | null {
  if (q.block.holes.length) return null;
  const depths = townhouseDepths(q.form, q.params, WINGS.depths), whole = polygonArea(q.block), seen = new Map<string, Wing | null>();
  const key = (p: Polygon) => { const c = p.outer.reduce((s, v) => ({ x: s.x + v.x, y: s.y + v.y }), { x: 0, y: 0 }); return `${polygonArea(p).toFixed(1)},${(c.x / p.outer.length).toFixed(1)},${(c.y / p.outer.length).toFixed(1)}`; };
  const lay = (part: Polygon): Wing | null => {
    const k = key(part), old = seen.get(k); if (old !== undefined) return old;
    let best: Wing | null = null;
    for (const front of q.streets.map((s) => ({ s, on: beside(part, s) })).filter((x) => x.on >= WINGS.open).sort((a, b) => b.on - a.on).slice(0, 3).map((x) => x.s)) {
      const plan = townhouseBlock({ ...q, block: part, front, straight: true }); if (!plan || cutOff(plan.lanes, q.streets).length) continue;
      const w: Wing = { polygon: part, front, plan, land: landOfTown(part, plan, q.params), faced: facedBy(part, plan, q.streets) }, near = WINGS.alike * polygonArea(part);
      if (!best || w.land.unplanned < best.land.unplanned - near || (w.land.unplanned < best.land.unplanned + near && w.faced > best.faced + 1)) best = w;
    }
    seen.set(k, best); return best;
  };
  type State = { parts: Polygon[]; laid: (Wing | null)[]; unplanned: number; faced: number; homes: number };
  const state = (parts: Polygon[]): State => { const laid = parts.map(lay); return { parts, laid, unplanned: laid.reduce((n, w, i) => n + (w ? w.land.unplanned : polygonArea(parts[i]!)), 0), faced: laid.reduce((n, w) => n + (w?.faced ?? 0), 0), homes: laid.reduce((n, w) => n + (w?.plan.homes ?? 0), 0) }; };
  const order = (a: State, b: State) => Math.round(a.unplanned / 10) - Math.round(b.unplanned / 10) || Math.round(b.faced) - Math.round(a.faced) || a.parts.length - b.parts.length;
  let front = [state([q.block])];
  const all = [...front];
  for (let n = 0; n < WINGS.cuts; n++) {
    const next = front.flatMap((s) => {
      // The part with most land left over is the one worth dividing.
      const i = s.parts.map((p, k) => ({ k, left: s.laid[k]?.land.unplanned ?? polygonArea(p) })).sort((a, b) => b.left - a.left)[0]!.k;
      return cuts(s.parts[i]!, q.streets, depths).map((c) => state([...s.parts.slice(0, i), ...c, ...s.parts.slice(i + 1)]));
    }).filter((s) => s.homes).sort(order).slice(0, WINGS.keep);
    if (!next.length) break;
    all.push(...next); front = next;
  }
  // Every cut has to earn its place: land put to use first, then front doors on the streets.
  const least = Math.min(...all.map((s) => s.unplanned)), good = all.filter((s) => s.homes && s.unplanned <= least + WINGS.alike * whole).sort((a, b) => Math.round((b.faced - a.faced) / 10) || a.parts.length - b.parts.length || order(a, b)), best = good[0];
  if (!best) return null;
  return { wings: best.laid.flatMap((w) => (w ? [w] : [])), bare: best.parts.filter((_, i) => !best.laid[i]), unplanned: best.unplanned, faced: best.faced, homes: best.homes };
}
