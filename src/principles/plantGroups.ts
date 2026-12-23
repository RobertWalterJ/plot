/**
 * Planting in groups (SPEC Phase 17): uneven groups of 3, 5 or 7 trees joined by one bed, low berms with contours, and a
 * measure of how far a planting repeats itself as a grid does.
 *
 * Spacing and soil are limits each tree is held to, never a pattern to draw. Every choice is drawn from the place itself,
 * so the same land always gets the same planting and an edit moves only what is near it. Numbers are adjustable defaults
 * from rulesets/plot-design-defaults/plant-groups.json, each with its source. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/plant-groups.json' with { type: 'json' };
import { bounds, bufferLine, difference, intersection, offset, offsetRound, pointInPolygon, polygon, polygonArea, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';

export const PLANT_DEFAULTS: LoadedRuleset = loadRuleset(data);

export const PLANT_KINDS = ['large', 'medium', 'small', 'evergreen'] as const;
export type PlantKind = (typeof PLANT_KINDS)[number];
/** A tree. `row` marks the formal places that may repeat: parking islands and the edges of parking. */
export interface Plant extends Pt { kind: PlantKind; row?: true }

const OWN = ['gap.least', 'grid.most', 'bed.grow', 'shrub.curb', 'shrub.spacing', 'corner.clear', 'base.width', 'berm.height', 'berm.least', 'berm.slope', 'berm.contour', 'seat.width', 'seat.length', 'planter.length', 'planter.width', 'evergreen.park'] as const;
const SIZES = ['width', 'least', 'most', 'soil', 'bed'] as const;
export type PlantParams = Record<(typeof OWN)[number] | `${PlantKind}.${(typeof SIZES)[number]}`, number>;
export const plantParams = (rules: LoadedRuleset = PLANT_DEFAULTS): PlantParams =>
  Object.fromEntries([...OWN, ...PLANT_KINDS.flatMap((k) => SIZES.map((s) => `${k}.${s}`))].map((k) => [k, resolve(rules, `design.plants.${k}`).value])) as PlantParams;

/** The least distance between two trees: the mean of what each kind needs. */
export const apart = (p: PlantParams, a: PlantKind, b: PlantKind) => (p[`${a}.least`] + p[`${b}.least`]) / 2;

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
/** Two gaps that differ by no more than this read as the same (m). */
const SAME = 0.6;
const same = (g: Pt, h: Pt) => Math.hypot(g.x - h.x, g.y - h.y) <= SAME || Math.hypot(g.x + h.x, g.y + h.y) <= SAME;

/** 0 to 1: the share of gaps between near neighbours that repeat the two most common ones, in length and direction. A grid is near 1. */
export function gridScore(trees: readonly Pt[]): number {
  if (trees.length < 6) return 0;
  const near = trees.map((a, i) => trees.reduce((d, b, j) => (i === j ? d : Math.min(d, gap(a, b))), Infinity)).sort((a, b) => a - b);
  const reach = 1.35 * near[near.length >> 1]!;
  let gaps = trees.flatMap((a, i) => trees.slice(i + 1).filter((b) => gap(a, b) <= reach).map((b) => pt(b.x - a.x, b.y - a.y)));
  const all = gaps.length;
  let hit = 0;
  for (let k = 0; k < 2 && gaps.length; k++) {
    let best = gaps[0]!, most = 0;
    for (const g of gaps) { const n = gaps.reduce((s, h) => s + (same(g, h) ? 1 : 0), 0); if (n > most) { most = n; best = g; } }
    if (most > 1) hit += most;
    gaps = gaps.filter((h) => !same(best, h));
  }
  return all ? hit / all : 0;
}

/** A number from 0 to 1 that belongs to a place, and a run of them. */
export const placeValue = (i: number, j: number, salt = 0) => {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};
export const placeRun = (i: number, j: number) => { let k = 7; return () => placeValue(i, j, k++); };

/** The hull of a set of points, in order. */
export function hull(points: readonly Pt[]): Pt[] {
  const s = [...points].sort((a, b) => a.x - b.x || a.y - b.y), turn = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly Pt[]) => { const h: Pt[] = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  return s.length < 3 ? s : [...half(s), ...half([...s].reverse())];
}

/** One bed that joins the trunks of a group, with a soft edge, on the land and off what it must keep clear of. */
export function bedFor(group: readonly Pt[], p: PlantParams, land: readonly Polygon[], off: readonly Polygon[]): Polygon[] {
  const h = hull(group), soft = 1.5, dot = (c: Pt) => polygon([pt(c.x - 0.1, c.y - 0.1), pt(c.x + 0.1, c.y - 0.1), pt(c.x + 0.1, c.y + 0.1), pt(c.x - 0.1, c.y + 0.1)]);
  const core = h.length > 2 && polygonArea(polygon(h)) > 0.1 ? [polygon(h)] : h.length > 1 ? bufferLine(h, 0.1) : h.map(dot);
  return difference(intersection(offsetRound(offsetRound(core, p['bed.grow'] + soft, 0.05), -soft, 0.05), land), off).filter((q) => polygonArea(q) > 1);
}

/** Shrubs over a bed, off its edge and off the trunks. The rest of the bed is ground cover. */
export function shrubsIn(bed: readonly Polygon[], trees: readonly Pt[], p: PlantParams, share = 0.6): Pt[] {
  const s = p['shrub.spacing'], out: Pt[] = [];
  for (const q of offset(bed, -s / 3)) {
    const b = bounds(q.outer);
    for (let i = Math.floor(b.minX / s); i <= b.maxX / s; i++) for (let j = Math.floor(b.minY / s); j <= b.maxY / s; j++) {
      // Shrubs mass together: neighbouring places share the choice between shrubs and ground cover.
      if (placeValue(i >> 1, j >> 1, 3) > share) continue;
      const c = pt((i + 0.2 + 0.6 * placeValue(i, j, 1)) * s, (j + 0.2 + 0.6 * placeValue(i, j, 2)) * s);
      if (pointInPolygon(c, q) && trees.every((t) => gap(t, c) > s * 0.8)) out.push(c);
    }
  }
  return out;
}

export interface GroupPlace {
  /** Lower is planted first. */
  rank: number;
  main: PlantKind;
  second: PlantKind;
  /** The most trees the group may have. */
  most?: number;
  /** The way the group runs (radians). */
  angle?: number;
}

export interface GroupsInput {
  /** Where a trunk may stand. */
  area: readonly Polygon[];
  /** Trees already there, which groups keep clear of. */
  trees: readonly Plant[];
  /** What belongs at a place, or null where the ground stays open. */
  place: (c: Pt) => GroupPlace | null;
  /** Whether a tree of a kind may stand at a point, and take it there (its soil). */
  allowed?: (c: Pt, kind: PlantKind) => boolean;
  take?: (c: Pt, kind: PlantKind, back?: boolean) => void;
  /** From the middle of one group to the middle of the next (m). */
  between: number;
  /** Distance between the places looked at (m). */
  step?: number;
  params: PlantParams;
}

/** Trees in uneven groups: the places that matter most first, each group a random distance from the trees it joins. */
export function plantGroups(input: GroupsInput): Plant[][] {
  const { area, params: p, place, between, step = 1 } = input, seats: { at: Pt; i: number; j: number; is: GroupPlace; order: number }[] = [];
  const boxed = area.map((q) => ({ q, b: bounds(q.outer) })), inside = (c: Pt) => boxed.some(({ q, b }) => c.x >= b.minX && c.x <= b.maxX && c.y >= b.minY && c.y <= b.maxY && pointInPolygon(c, q));
  const seen = new Set<string>();
  for (const { q, b } of boxed) for (let i = Math.floor(b.minX / step); i <= b.maxX / step; i++) for (let j = Math.floor(b.minY / step); j <= b.maxY / step; j++) {
    const at = pt((i + placeValue(i, j, 4)) * step, (j + placeValue(i, j, 5)) * step), key = `${i},${j}`;
    if (seen.has(key) || !pointInPolygon(at, q)) continue;
    seen.add(key);
    const is = place(at);
    if (is) seats.push({ at, i, j, is, order: is.rank + placeValue(i, j, 6) * 0.99 });
  }
  seats.sort((a, b) => a.order - b.order || a.i - b.i || a.j - b.j);
  const groups: Plant[][] = [], centres: Pt[] = [], all: Plant[] = [...input.trees], free: Plant[] = [], gaps: { at: Pt; g: Pt }[] = [];
  const ok = (c: Pt, kind: PlantKind) => inside(c) && all.every((t) => gap(t, c) >= apart(p, kind, t.kind)) && (input.allowed?.(c, kind) ?? true);
  const near = (c: Pt) => free.filter((t) => gap(t, c) < 15).map((t) => pt(c.x - t.x, c.y - t.y));
  for (const s of seats) {
    if (centres.some((c) => gap(c, s.at) < between)) continue;
    const rand = placeRun(s.i, s.j), want = Math.min(s.is.most ?? 7, [3, 5, 5, 7][Math.floor(rand() * 4)]!), group: Plant[] = [], angle = (s.is.angle ?? rand() * Math.PI) + (rand() - 0.5) * 0.7, stretch = Math.sqrt(1.8);
    for (let k = 0; k < want; k++) {
      const kinds: PlantKind[] = k < Math.ceil(want * 0.6) ? [s.is.main, s.is.second, 'small'] : [s.is.second, 'small'];
      let best: Plant | null = null, repeats = Infinity;
      for (const kind of kinds) {
        for (let n = 0, found = 0; n < (k ? 48 : 6) && found < 5; n++) {
          const from = k ? group[Math.floor(rand() * group.length)]! : s.at, turn = rand() * 2 * Math.PI;
          const lo = k ? apart(p, kind, group[0]!.kind) : 0, hi = k ? (p[`${kind}.most`] + p[`${group[0]!.kind}.most`]) / 2 : n ? 1.5 : 0, d = lo + rand() * (hi - lo);
          const u = d * Math.cos(turn) * stretch, w = (d * Math.sin(turn)) / stretch, c = pt(from.x + u * Math.cos(angle) - w * Math.sin(angle), from.y + u * Math.sin(angle) + w * Math.cos(angle));
          if (!ok(c, kind)) continue;
          found++;
          const mine = near(c), again = mine.reduce((m, g) => m + gaps.reduce((x, h) => x + (gap(h.at, c) < 40 && same(g, h.g) ? 1 : 0), 0) + mine.reduce((x, h) => x + (h !== g && same(g, h) ? 0.5 : 0), 0), 0);
          if (again < repeats) { best = { ...c, kind }; repeats = again; }
          if (!again) break;
        }
        if (best) break;
      }
      if (!best) break;
      gaps.push(...near(best).map((g) => ({ at: pt(best!.x, best!.y), g })));
      group.push(best); all.push(best); free.push(best);
      input.take?.(best, best.kind);
    }
    if (!group.length) continue;
    // Uneven numbers only: an even group gives up its last tree.
    if (group.length % 2 === 0) { const t = group.pop()!; all.splice(all.indexOf(t), 1); free.splice(free.indexOf(t), 1); input.take?.(t, t.kind, true); }
    groups.push(group); centres.push(s.at);
  }
  // The measure is a limit like the others: where chance still lined trees up, the tree that repeats most goes.
  while (gridScore(free) > p['grid.most']) {
    let worst = 0, least = Infinity;
    free.forEach((_, i) => { const v = gridScore(free.filter((__, j) => j !== i)); if (v < least) { least = v; worst = i; } });
    const t = free.splice(worst, 1)[0]!, g = groups.find((x) => x.includes(t))!;
    g.splice(g.indexOf(t), 1);
    input.take?.(t, t.kind, true);
  }
  return groups.filter((g) => g.length);
}

export interface Berm {
  base: Polygon;
  /** From the foot up, one every contour interval. */
  contours: Polygon[];
  height: number;
  /** Its top, a short curved line. */
  crest: Pt[];
  /** Earth in it (m3), above the ground it stands on. */
  volume: number;
}

/** Heights of a berm that are tried, each a contour lower than the last, and its lengths (m, search steps). */
const BERM_LONG = [24, 18, 13, 9], TOP = 0.3;

/** A low curved berm about a point, running one way: the highest and longest the land has room for, or none. */
export function bermAt(c: Pt, along: Pt, room: readonly Polygon[], p: PlantParams, bend = 1): Berm | null {
  const n = pt(-along.y, along.x), step = p['berm.contour'];
  for (let h = p['berm.height']; h >= p['berm.least'] - 1e-9; h -= step / 2) for (const long of BERM_LONG) {
    const spine = Array.from({ length: 9 }, (_, i) => { const x = (i / 8 - 0.5) * long, y = bend * (long / 14) * Math.cos((x / long) * Math.PI); return pt(c.x + along.x * x + n.x * y, c.y + along.y * x + n.y * y); });
    const at = (z: number) => offsetRound(bufferLine(spine, TOP), Math.max(0, p['berm.slope'] * (h - z)), 0.05)[0]!, base = at(0);
    if (totalArea(difference([base], room)) > 1e-3) continue;
    const contours: Polygon[] = [], levels = [0];
    for (let z = step; z < h - 1e-6; z += step) { contours.push(at(z)); levels.push(z); }
    levels.push(h);
    const areas = levels.map((z) => polygonArea(at(z))), volume = levels.slice(1).reduce((s, z, i) => s + ((areas[i]! + areas[i + 1]!) / 2) * (z - levels[i]!), 0);
    return { base, contours: [base, ...contours], height: h, crest: spine, volume };
  }
  return null;
}
