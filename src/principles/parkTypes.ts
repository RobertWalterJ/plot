/**
 * Park types by municipality (SPEC section 22, docs/proposals/neighbourhood-structure.md step 3). Towns use the same
 * names for parks of very different sizes, so a type is always read from one town's own table: rules named
 * park.<type>.area.min, .area.max, .walk and .frontage.min. Every value is a guideline. Pure functions.
 */
import { resolve, type LoadedRuleset, type Requirement } from '../rules/index.ts';

export interface ParkType {
  id: string; label: string;
  /** Block area (m2). */
  min: number; max: number;
  /** Walk from the homes it serves (m), where the town gives one. */
  walk: number | null;
  /** Share of its edge on streets, 0 to 1, where the town gives one. */
  edge: number | null;
  source: Requirement['citation'];
}

/** Types a layout places itself. A woodland park needs woodland and a plaza a downtown, so those are left to the person. */
const SPECIAL = ['woodland', 'urban-plaza'];

/** A town's park types, smallest first. */
export function parkTypes(rules: LoadedRuleset): ParkType[] {
  const ids = new Set([...rules.rules.keys()].flatMap((id) => /^park\.([a-z0-9-]+)\.area\.(?:min|max)$/.exec(id)?.[1] ?? []));
  return [...ids].filter((id) => !SPECIAL.includes(id)).map((id): ParkType => {
    const get = (k: string) => (rules.rules.has(`park.${id}.${k}`) ? resolve(rules, `park.${id}.${k}`) : null), min = get('area.min'), max = get('area.max');
    return {
      id, label: id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) + (/parkette|square|plaza/.test(id) ? '' : ' park'),
      min: min?.value ?? 0, max: max?.value ?? Infinity, walk: get('walk')?.value ?? null, edge: (() => { const f = get('frontage.min'); return f ? f.value / 100 : null; })(), source: (min ?? max)!.citation,
    };
  }).sort((a, b) => a.min - b.min || a.max - b.max);
}

/** The type of a park of this area: the largest type that takes it. Null where it falls between two types. */
export const parkTypeOf = (types: readonly ParkType[], area: number): ParkType | null => [...types].reverse().find((t) => area >= t.min - 0.5 && area <= t.max + 0.5) ?? null;

/** The nearest area at or below this one that some type takes. */
export function fitArea(types: readonly ParkType[], area: number): number {
  if (!types.length || parkTypeOf(types, area)) return area;
  return Math.max(0, ...types.filter((t) => t.max < area).map((t) => t.max)) || area;
}

/** Land a walk along a grid of streets covers: a square standing on its corner. */
const reach = (walk: number) => 2 * walk * walk;

export interface ParkSizing {
  /** Parkland to place (m2), and the site it serves. */
  land: number; site: number;
  /** Least size of a park (m2), share of the land in the main one, the walk where the town gives none (m), and the fewest parks wanted. */
  least: number; main: number; walk: number; wanted: number;
}

/**
 * Sizes of the parks to place, the main one first: the fewest that put the site within the town's walk of a park and use
 * the land up, each a size the town has a type for.
 */
export function parkSizes(types: readonly ParkType[], q: ParkSizing): number[] {
  const most = Math.floor(q.land / q.least);
  let best: { sizes: number[]; used: number; near: number } | null = null;
  for (let n = 1; n <= most; n++) {
    const main = n > 1 ? Math.max(q.land / n, Math.min(q.land * q.main, q.land - (n - 1) * q.least)) : q.land;
    const first = fitArea(types, main), other = n > 1 ? fitArea(types, (q.land - first) / (n - 1)) : 0;
    const sizes = [first, ...Array.from({ length: n - 1 }, () => other)].map((v) => Math.round(v / 100) * 100);
    const near = Math.min(1, sizes.reduce((s, a) => s + reach(parkTypeOf(types, a)?.walk ?? q.walk), 0) / q.site), used = sizes.reduce((s, a) => s + a, 0) / q.land;
    if (!best || near + used > best.near + best.used + 0.02) best = { sizes, used, near };
    if (n >= q.wanted && near >= ENOUGH && used >= ENOUGH) return sizes;
  }
  return best?.sizes ?? [];
}
/** Near enough all of the site or the land. A rounding allowance: one more park is not added for the last few percent. */
const ENOUGH = 0.9;
