/**
 * Blocks the person asked for (the block brief, SPEC 24 step 5 and Phase 17).
 *
 * A block that fits within the land between streets is cut from it once the streets are known, with straight lines, so
 * the street network stays whole and what is left still holds rows of lots. A larger one (a school) is placed beside the
 * main street first and the side streets are laid round it; in a grid it takes whole neighbouring street blocks.
 *
 * Shops go beside the busiest way in, then mixed use, apartments and townhouses in turn, so height and traffic step down
 * toward the houses. A park goes toward the middle of the site, on two streets where it can, a school beside a park, and a civic site beside a park near the shops.
 * With existing houses beside the site, tall and busy blocks keep a row of lots away from them. A rough location from the
 * person comes first. A place is judged by its distance from where the use wants to be and by the land it would strand:
 * strips too thin for a row of lots. A block that fits nowhere is reported, never dropped in silence. Pure functions;
 * sizes are arguments (rulesets/plot-design-defaults/blocks.json).
 */
import { bounds, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { alongLine, distToLine } from './curvilinear.ts';

export const BLOCK_USES = ['commercial', 'mixed_use', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse', 'park', 'school', 'civic', 'stormwater', 'future', 'undecided'] as const;
export type BlockUse = (typeof BLOCK_USES)[number];

/** One block to place. */
export interface BlockAsk {
  /** The brief item it belongs to. */
  item: string;
  use: BlockUse;
  /** Area asked for (m2): the target. */
  area: number;
  /** The least and the most it may be (m2), where the person says so. Left out, it is no smaller than asked, and a little larger only to leave no strip nobody can use (BLOCK_SEARCH.flex). */
  least?: number;
  most?: number;
  /** Least length along the street (m), where the use needs one. */
  frontage?: number;
  /** Depth back from the street (m), where the use lines the street at one depth instead of filling a block. */
  depth?: number;
  /** Least depth (m), for a block that runs through to a street behind and so has no houses to keep a yard from. */
  through?: number;
  /** Depths (m) the rows inside the block fill, smallest first. Other depths are still taken, at a cost for the land left idle. */
  fits?: readonly number[];
  /** Rough location from the person. */
  at?: Pt;
  /** Part of the neighbourhood's own structure: the main park and the shops gather at a centre near the most homes, and other parks spread out to the homes far from one. */
  core?: 'centre' | 'spread';
  /** Where the person put the centre. */
  near?: Pt;
}

export interface PlacedBlock { item: string; use: BlockUse; polygon: Polygon }

/** A street a block may front. `main` marks the streets built to carry traffic. */
export interface BlockStreet { line: readonly Pt[]; width: number; main: boolean }

export interface BlockSite {
  site: Polygon;
  streets: readonly BlockStreet[];
  /** The ways in, the highest class of outside road first. */
  entries: readonly Pt[];
  /** Land a block may take: the site less rights-of-way, parks and everything else spoken for. */
  free: readonly Polygon[];
  parks: readonly Polygon[];
  lotDepth: number;
  /** Where the blocks gather, in place of the busiest way in (the cluster style's centre). */
  centre?: Pt;
  /** Where water leaves the site, the best place for a pond first (SPEC Phase 16). */
  low?: readonly Pt[];
  /** Sides of the site with existing houses beside them: taller and busier blocks keep a row of lots away. */
  houses?: readonly (readonly Pt[])[];
  /** Shops there already, which the person fixed. */
  shops?: readonly Polygon[];
  /** Blocks the person fixed, of any use: a pond keeps clear of them. */
  fixed?: readonly Polygon[];
}

/** Search settings. None is a planning standard. */
export const BLOCK_SEARCH = {
  /** Depths tried, in lot depths, beside the depth to the next street or edge and a row of lots short of it. */
  depths: [1, 1.5, 2, 2.5, 3, 4],
  /** Shortest and longest front, as a share of the depth. */
  shape: [0.6, 3.5],
  /** Longest front of a use that lines the street, as a share of its depth. */
  ribbon: 5,
  /** Two blocks face each other across a street when their middles are within this many block depths. */
  facing: 1.7,
  /** Places tried for the first of a facing pair. */
  pairs: 24,
  /** Spacing of the positions tried along a street (m). */
  step: 6,
  /** Metres of distance one square lot depth of stranded land is worth. */
  strand: 1200,
  /** Metres of distance a park or pond open to no second street, and to a street along less than half its edge, is worth. */
  hidden: 160,
  /** Least length of edge that counts as fronting a street (m), and the spacing it is measured at. */
  fronting: 12, sample: 3,
  /** How far off the asked area a block may be, as a share: rounding, not a choice. */
  area: 0.01,
  /** How much larger than asked a block may be placed where that leaves no strip beside it, as a share, where the person gives no range. */
  flex: 0.25,
  /** Metres of distance it is worth to a shops block to stand at a corner, on two streets, not in the middle of a row. */
  corner: 60,
  /** The same on a main street, where a front in the middle of a row does as well: it only settles a tie. */
  cornerMain: 15,
  /** Metres of distance a block twice the area asked is worth, and in proportion. */
  off: 200,
  /** Metres of distance a front this many times longer or shorter than the depth is worth. */
  stretch: 25,
  /** Metres of distance a block with all its depth idle is worth, for a use that says which depths its rows fill. */
  idle: 250,
  /** Least share of its square outline a block keeps once streets and the site edge have shaped it. */
  square: 0.8,
  /** A block over this many square lot depths does not fit between two streets. */
  large: 12,
  /** Least share of its convex outline a block fills: a block does not wrap round a turning circle. */
  hull: 0.97,
  /** Most a street may bow away from the straight front of a block, as a share of that front. */
  bow: 0.06,
  /** Most the front of a block may be off the street at its middle (radians): past this it stands across a corner. */
  skew: 0.03,
  /** How many times more distance from low ground counts for a pond than distance does for other blocks: land uphill of the site's water cannot serve it. */
  lowGround: 8,
  /** The same for a pond nearer than this (m) to a park, shops or a block the person fixed: those are the places to walk to. */
  heart: 8, clear: 100,
  /** The same for a pond nearer than that to a main street, whose front is worth more to homes and shops. */
  mainFront: 4,
  /** The same for a tall or busy block nearer to existing houses than a row of lots. */
  houses: 8,
  /** Shops and a park this near each other (m) are one centre, and the places that stand for the homes when looking for its middle. */
  together: 100, homes: 120,
  /** Added shops keep this far (m) from shops the person fixed, about a five minute walk: nearer, they would share the same customers. */
  centres: 400,
  /** Most a merged block of a grid may be over the asked area, as a share. */
  over: 0.6,
} as const;

/** Placed first to last: the uses that need the busiest places choose first. */
const ORDER: readonly BlockUse[] = ['commercial', 'mixed_use', 'park', 'school', 'civic', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse', 'undecided', 'future', 'stormwater'];
/** Uses that want the busiest way in; the first two on a main street only. */
const BUSY: readonly BlockUse[] = ['commercial', 'mixed_use', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse'];
const MAIN_ONLY: readonly BlockUse[] = ['commercial', 'mixed_use', 'school'];

/** The sizes a block may take (m2). */
export const rangeOf = (a: Pick<BlockAsk, 'area' | 'least' | 'most'>) => ({ least: Math.min(a.least ?? a.area, a.area) * (1 - BLOCK_SEARCH.area), most: Math.max(a.most ?? a.area * (1 + BLOCK_SEARCH.flex), a.area) * (1 + BLOCK_SEARCH.area) });
/** What being larger or smaller than asked costs a place (m of distance). */
const offTarget = (ask: BlockAsk, area: number) => { const off = Math.abs(area / ask.area - 1); return off <= BLOCK_SEARCH.area ? 0 : BLOCK_SEARCH.off * off; };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (p: Polygon) => { const b = bounds(p.outer); return pt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2); };
export const isLarge = (ask: BlockAsk, lotDepth: number) => ask.area > BLOCK_SEARCH.large * lotDepth ** 2;

/** Land too thin for a row of lots. */
const thin = (land: readonly Polygon[], d: number) => (land.length ? totalArea(land) - totalArea(intersection(offset(offset(land, -0.4 * d), 0.4 * d), land)) : 0);

/** The asks in the order they choose: those with a location from the person, then by use. */
const inOrder = (asks: readonly BlockAsk[], low = false) => {
  // Water only runs downhill: with ground levels a pond chooses before the uses that could go elsewhere.
  const rank = (a: BlockAsk) => (low && a.use === 'stormwater' ? -1 : ORDER.indexOf(a.use));
  return [...asks].sort((a, b) => Number(!!b.at) - Number(!!a.at) || rank(a) - rank(b));
};

const SHOPS: readonly BlockUse[] = ['commercial', 'mixed_use'];
/** Whether two stretches cross. */
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => { const side = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)); return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b); };
/** An even spread of places over the site, standing for its homes. */
function spread(site: Polygon): Pt[] {
  const b = bounds(site.outer), step = Math.sqrt(polygonArea(site) / BLOCK_SEARCH.homes), out: Pt[] = [];
  for (let x = b.minX + step / 2; x < b.maxX; x += step) for (let y = b.minY + step / 2; y < b.maxY; y += step) if (pointInPolygon(pt(x, y), site)) out.push(pt(x, y));
  return out.length ? out : [middle(site)];
}

/** Uses that stand taller or draw more traffic than houses do. */
export const TALLER: readonly BlockUse[] = ['commercial', 'mixed_use', 'apartment', 'stacked_townhouse'];

/** How far a place is from where a use wants to be (m), counting a tall or busy block's nearness to existing houses against it. */
function awayFrom(at: BlockSite, ask: BlockAsk, placed: readonly PlacedBlock[] = []): (m: Pt) => number {
  const away = placeFor(at, ask, placed);
  if (!at.houses?.length || ask.at || !TALLER.includes(ask.use)) return away;
  const clear = at.lotDepth + (ask.depth ?? Math.sqrt(ask.area)) / 2;
  return (m) => away(m) + BLOCK_SEARCH.houses * Math.max(0, clear - Math.min(...at.houses!.map((l) => distToLine(m, l))));
}

/** Planning relationships a layout may keep or lose: which ones this set of blocks calls for, and whether each holds. They are preferences, not rules. */
export interface Relation { id: 'civic-park' | 'school-park' | 'shops-park' | 'shops-main' | 'asked-place'; ok: boolean }
/** Across a street from each other, or nearer (m), and how near a block stands to the place the person asked for (m). Drawing tolerances. */
const FACING = 30, AT_PLACE = 100;
export function relationsOf(placed: readonly PlacedBlock[], asks: readonly BlockAsk[], parks: readonly Polygon[], mains: readonly { line: readonly Pt[]; width: number }[]): Relation[] {
  const ring = (p: Polygon) => [...p.outer, p.outer[0]!], apart = (a: Polygon, b: Polygon) => Math.min(...a.outer.map((q) => distToLine(q, ring(b))), ...b.outer.map((q) => distToLine(q, ring(a))));
  const of = (uses: readonly BlockUse[]) => placed.filter((b) => uses.includes(b.use)), green = [...parks, ...of(['park']).map((b) => b.polygon)], shops = of(SHOPS), out: Relation[] = [];
  const byPark = (b: PlacedBlock) => green.some((p) => apart(p, b.polygon) <= FACING);
  if (green.length) {
    for (const b of of(['civic'])) out.push({ id: 'civic-park', ok: byPark(b) });
    for (const b of of(['school'])) out.push({ id: 'school-park', ok: byPark(b) });
    // The shops of one centre need one of them beside its park.
    if (shops.length) out.push({ id: 'shops-park', ok: shops.some(byPark) });
  }
  if (mains.length) for (const b of shops) out.push({ id: 'shops-main', ok: mains.some((s) => Math.min(...ring(b.polygon).map((q) => distToLine(q, s.line)), ...s.line.map((q) => distToLine(q, ring(b.polygon)))) <= s.width / 2 + 2) });
  for (const a of asks) if (a.at) { const own = placed.filter((b) => b.item === a.item); if (own.length) out.push({ id: 'asked-place', ok: own.some((b) => pointInPolygon(a.at!, b.polygon) || distToLine(a.at!, ring(b.polygon)) <= AT_PLACE) }); }
  return out;
}

function placeFor(at: BlockSite, ask: BlockAsk, placed: readonly PlacedBlock[] = []): (m: Pt) => number {
  const parks = [...at.parks, ...placed.filter((p) => p.use === 'park').map((p) => p.polygon)], centre = middle(at.site);
  // The busiest way in that a main street reaches.
  const entry = at.entries.find((e) => at.streets.some((s) => s.main && distToLine(e, s.line) < s.width)) ?? at.entries[0];
  const busy = placed.filter((p) => MAIN_ONLY.includes(p.use) && p.use !== 'school').map((p) => middle(p.polygon));
  if (ask.at && !ask.core) return (m) => 4 * dist(m, ask.at!);
  if (ask.core && !at.centre && ask.use !== 'stormwater') {
    const of = (uses: readonly BlockUse[]) => placed.filter((p) => uses.includes(p.use) && p.item !== ask.item), mains = at.streets.filter((s) => s.main), park = ask.use === 'park';
    const shops = [...of(SHOPS), ...(at.shops ?? []).map((polygon) => ({ polygon }))], own = [...at.parks, ...of(['park']).map((p) => p.polygon)], edge = (p: Polygon) => [...p.outer, p.outer[0]!];
    // Shops and the main park go together, whichever is placed first.
    const theirs = (at.shops ?? []).map(edge), alone = (m: Pt) => (theirs.length ? BLOCK_SEARCH.centres - Math.min(BLOCK_SEARCH.centres, ...theirs.map((e) => distToLine(m, e))) : 0);
    const mates = park ? shops.filter((s) => !own.some((p) => distToLine(middle(s.polygon), edge(p)) < BLOCK_SEARCH.together)).map((s) => s.polygon) : own.filter((p) => !alone(middle(p)) && !shops.some((s) => distToLine(middle(s.polygon), edge(p)) < BLOCK_SEARCH.together)).sort((a, b) => polygonArea(b) - polygonArea(a)).slice(0, 1);
    // Otherwise where the walk from the homes is least, given the ones there already; the centre on a main street.
    const land = spread(at.site), now = (park ? own.map((p) => middle(p)) : shops.map((s) => middle(s.polygon))), had = land.map((q) => Math.min(...now.map((n) => dist(q, n))));
    const homes = (m: Pt) => (2 * land.reduce((s, q, i) => s + Math.min(had[i]!, dist(q, m)), 0)) / land.length;
    const off = (m: Pt) => (mains.length ? Math.min(...mains.map((s) => distToLine(m, s.line))) : 0);
    // The other shops of the same centre go across the main street from the first.
    const first = park ? undefined : placed.find((p) => p.item === ask.item);
    if (first) { const f = middle(first.polygon), across = (m: Pt) => mains.some((s) => s.line.some((q, i) => i > 0 && crosses(f, m, s.line[i - 1]!, q))); return (m) => 4 * dist(m, f) + homes(m) + 2 * off(m) + (across(m) ? 0 : 4 * BLOCK_SEARCH.together); }
    // The person's own place for it comes before the pull of the park or shops, on the main street where one passes.
    if (ask.at) return (m) => 4 * dist(m, ask.at!) + (ask.core === 'centre' && !park ? off(m) : 0);
    // Beside the park or shops first; of the places there, nearest where the person put the centre, or the most homes.
    if (ask.core === 'centre' && mates.length) return (m) => Math.max(BLOCK_SEARCH.together, Math.min(...mates.map((p) => distToLine(m, edge(p))))) * 4 + (ask.near ? dist(m, ask.near) : homes(m)) + (park ? 0 : 2 * off(m));
    if (ask.near) return (m) => dist(m, ask.near!);
    return (m) => homes(m) + (ask.core === 'centre' ? off(m) : 0) + (park ? 0 : BLOCK_SEARCH.heart * alone(m));
  }
  if (ask.use === 'stormwater' && at.low?.length) {
    const to = at.low[placed.filter((p) => p.use === 'stormwater').length % at.low.length]!, edges = (at.fixed ? [...parks, ...(at.shops ?? []), ...at.fixed, ...placed.filter((p) => SHOPS.includes(p.use)).map((p) => p.polygon)] : []).map((p) => [...p.outer, p.outer[0]!]);
    const near = BLOCK_SEARCH.clear + Math.sqrt(ask.area) / 2, mains = at.fixed ? at.streets.filter((s) => s.main) : [];
    return (m) => BLOCK_SEARCH.lowGround * dist(m, to) + (edges.length ? BLOCK_SEARCH.heart * Math.max(0, near - Math.min(...edges.map((e) => distToLine(m, e)))) : 0)
      + (mains.length ? BLOCK_SEARCH.mainFront * Math.max(0, near - Math.min(...mains.map((s) => distToLine(m, s.line)))) : 0);
  }
  if (at.centre && !busy.length) return (m) => dist(m, at.centre!);
  // Beside the shops where there are any, so the step down starts from one place.
  if (BUSY.includes(ask.use) && busy.length) return (m) => Math.min(...busy.map((b) => dist(m, b)));
  if (BUSY.includes(ask.use) && entry) return (m) => dist(m, entry);
  if (ask.use === 'school' && parks.length) return (m) => Math.min(...parks.map((p) => distToLine(m, [...p.outer, p.outer[0]!])));
  // A community centre, library or place of worship faces the square at the centre: beside a park first, then near the shops.
  if (ask.use === 'civic' && (parks.length || busy.length)) return (m) => (parks.length ? 4 * Math.min(...parks.map((p) => distToLine(m, [...p.outer, p.outer[0]!]))) : 0) + (busy.length ? Math.min(...busy.map((b) => dist(m, b))) : 0);
  if (ask.use === 'park' || ask.use === 'school' || ask.use === 'civic') return (m) => dist(m, at.centre ?? centre);
  // With no ground levels, a pond keeps clear of the ways in, the shops and the parks alike.
  if (ask.core) { const keep = [...at.entries, ...busy, ...parks.map(middle)]; return (m) => (keep.length ? -Math.min(...keep.map((e) => dist(m, e))) : 0); }
  // Kept back from the ways in, so the busy places stay open for uses that need them.
  return (m) => (at.entries.length ? -Math.min(...at.entries.map((e) => dist(m, e))) : 0);
}

export function placeBlocks(at: BlockSite, asks: readonly BlockAsk[]): { placed: PlacedBlock[]; missed: BlockAsk[] } {
  const placed: PlacedBlock[] = [], missed: BlockAsk[] = [], list = inOrder(asks, !!at.low?.length);
  let free = [...at.free];
  const put = (ask: BlockAsk, polygon: Polygon) => { placed.push({ item: ask.item, use: ask.use, polygon }); free = difference(free, [polygon]); };
  while (list.length) {
    const ask = list.shift()!, away = awayFrom(at, ask, placed);
    // A use that lines the street wants its next block across from it: the place where both fit comes first.
    const mate = ask.depth && (!ask.at || ask.core) && !placed.some((q) => q.use === ask.use && (!ask.core || q.item === ask.item)) ? list.findIndex((o) => o.use === ask.use && (!ask.core || o.item === ask.item) && !!o.depth && (!o.at || o.core)) : -1;
    if (mate >= 0) {
      const other = list[mate]!;
      let pair: { cost: number; one: Polygon; two: Polygon } | null = null;
      for (const one of places(at, free, ask, away)) {
        if (pair && one.cost >= pair.cost) break;
        const m = middle(one.polygon), two = bestPlace(at, difference(free, [one.polygon]), other, (q) => dist(q, m), ask.depth! * BLOCK_SEARCH.facing + BLOCK_SEARCH.corner);
        if (two && (!pair || one.cost + two.cost < pair.cost)) pair = { cost: one.cost + two.cost, one: one.polygon, two: two.polygon };
      }
      const both = pair as { one: Polygon; two: Polygon } | null;
      if (both) { list.splice(mate, 1); put(ask, both.one); put(other, both.two); continue; }
    }
    // A park with a civic site to come is placed where the civic site finds room beside it (SPEC 6.4, where uses go).
    const next = ask.use === 'park' && !ask.at && !ask.core && !at.parks.length && !placed.some((q) => q.use === 'park') ? list.findIndex((o) => o.use === 'civic' && !o.at && !o.core) : -1;
    if (next >= 0) {
      const civic = list[next]!, deep = Math.sqrt(civic.area) * BLOCK_SEARCH.facing;
      let pair: { cost: number; one: Polygon; two: Polygon } | null = null;
      for (const one of places(at, free, ask, away)) {
        if (pair && one.cost >= pair.cost) break;
        const edge = [...one.polygon.outer, one.polygon.outer[0]!], two = bestPlace(at, difference(free, [one.polygon]), civic, (q) => distToLine(q, edge), deep);
        if (two && (!pair || one.cost + two.cost < pair.cost)) pair = { cost: one.cost + two.cost, one: one.polygon, two: two.polygon };
      }
      const both = pair as { one: Polygon; two: Polygon } | null;
      if (both) { list.splice(next, 1); put(ask, both.one); put(civic, both.two); continue; }
    }
    const found = bestPlace(at, free, ask, away);
    if (found) put(ask, found.polygon); else missed.push(ask);
  }
  return { placed, missed };
}

/** Uses meant to be seen from the street, on two sides or along half their edge. */
const OPEN: readonly BlockUse[] = ['park', 'school', 'civic', 'stormwater'];

/** How many streets a block fronts, and the share of its edge along them. */
function streetFront(at: Pick<BlockSite, 'streets'>, p: Polygon): { streets: number; share: number } {
  const S = BLOCK_SEARCH, ring = p.outer, on = new Map<BlockStreet, number>(), b = bounds(ring);
  const near = at.streets.filter((s) => { const c = bounds([...s.line]), r = s.width / 2 + 1; return c.minX - r < b.maxX && c.maxX + r > b.minX && c.minY - r < b.maxY && c.maxY + r > b.minY; });
  let around = 0, faced = 0;
  ring.forEach((a, i) => {
    const q = ring[(i + 1) % ring.length]!, l = dist(a, q), n = Math.max(1, Math.round(l / S.sample));
    around += l;
    for (let k = 0; k < n; k++) {
      const m = pt(a.x + ((q.x - a.x) * (k + 0.5)) / n, a.y + ((q.y - a.y) * (k + 0.5)) / n);
      const s = near.find((x) => distToLine(m, x.line) < x.width / 2 + 0.5);
      if (s) { on.set(s, (on.get(s) ?? 0) + l / n); faced += l / n; }
    }
  });
  return { streets: [...on.values()].filter((l) => l >= S.fronting).length, share: faced / around };
}

/** How far a block is from being open to two streets, or to a street along half its edge: 0 when it is, 1 when no street touches it. */
export function hidden(at: Pick<BlockSite, 'streets'>, p: Polygon): number {
  const f = streetFront(at, p);
  return 1 - Math.min(1, Math.max(f.streets / 2, 2 * f.share));
}

interface Place { cost: number; polygon: Polygon }

/** What a place strands, as metres of distance: strips too thin for a row of lots. */
const stranded = (land: Polygon, cut: Polygon, d: number, before: number) => (BLOCK_SEARCH.strand * Math.max(0, thin(difference([land], [cut]), d) - before)) / (d * d);
/** Share of a block's depth its rows leave idle. */
const idle = (fits: readonly number[] | undefined, depth: number) => (fits?.length ? 1 - Math.max(0, ...fits.filter((x) => x <= depth + 0.5)) / depth : 0);
const cheapCost = (ask: BlockAsk, away: (m: Pt) => number, c: Candidate) => away(middle(c.polygon)) + (ask.depth ? 0 : BLOCK_SEARCH.stretch) * Math.abs(Math.log(c.front / c.depth)) + BLOCK_SEARCH.idle * Math.max(0, idle(ask.fits, c.depth)) + offTarget(ask, polygonArea(c.polygon));

/** What a shops block gives up in the middle of a row, where one street passes it, unless the person said where it goes. */
const midRow = (at: BlockSite, ask: BlockAsk, p: Polygon) => (ask.depth && !ask.at && streetFront(at, p).streets < 2 ? (streetFront({ streets: at.streets.filter((s) => s.main) }, p).streets ? BLOCK_SEARCH.cornerMain : BLOCK_SEARCH.corner) : 0);

/** The best place for a block, or null. Places as dear as `limit` are not looked at. */
function bestPlace(at: BlockSite, free: readonly Polygon[], ask: BlockAsk, away: (m: Pt) => number, limit = Infinity): Place | null {
  const d = at.lotDepth;
  let best: Place | null = null;
  const top = () => best?.cost ?? limit;
  for (const land of free) {
    if (polygonArea(land) < rangeOf(ask).least) continue;
    const before = thin([land], d);
    for (const c of candidates(at, land, ask, (m) => (best ? away(m) >= best.cost + d : away(m) >= limit))) {
      const cheap = cheapCost(ask, away, c);
      // Stranding only adds cost, so a place already dearer than the best needs no cutting.
      if (cheap >= top()) continue;
      // A park goes where people see it, unless the person said where it goes.
      const shut = OPEN.includes(ask.use) && !ask.at ? BLOCK_SEARCH.hidden * hidden(at, c.polygon) : 0;
      const row = midRow(at, ask, c.polygon);
      if (cheap + shut + row >= top()) continue;
      const cost = cheap + shut + row + stranded(land, c.polygon, d, before);
      if (cost < top()) best = { cost, polygon: c.polygon };
    }
  }
  return best;
}

/** Good places for a block, a few apart from each other, the best first. */
function places(at: BlockSite, free: readonly Polygon[], ask: BlockAsk, away: (m: Pt) => number): Place[] {
  const d = at.lotDepth, all: (Place & { land: Polygon; before: number })[] = [], out: Place[] = [];
  for (const land of free) {
    if (polygonArea(land) < rangeOf(ask).least) continue;
    const before = thin([land], d);
    for (const c of candidates(at, land, ask, () => false)) all.push({ cost: cheapCost(ask, away, c), polygon: c.polygon, land, before });
  }
  for (const c of all.sort((x, y) => x.cost - y.cost)) {
    if (out.length >= BLOCK_SEARCH.pairs) break;
    const m = middle(c.polygon);
    if (out.some((o) => dist(middle(o.polygon), m) < BLOCK_SEARCH.step * 2)) continue;
    out.push({ polygon: c.polygon, cost: c.cost + midRow(at, ask, c.polygon) + stranded(c.land, c.polygon, d, c.before) });
  }
  return out.sort((x, y) => x.cost - y.cost);
}

/** Area of the convex outline of a ring (m2). */
function hullArea(ring: readonly Pt[]): number {
  const ps = [...ring].sort((a, b) => a.x - b.x || a.y - b.y), turn = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Pt[]) => { const out: Pt[] = []; for (const p of list) { while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop(); out.push(p); } out.pop(); return out; };
  return polygonArea(polygon([...half(ps), ...half([...ps].reverse())]));
}

interface Candidate { polygon: Polygon; front: number; depth: number }

/** Distance from a point to the far side of a piece of land, straight on (m). */
function depthOf(land: Polygon, from: Pt, n: Pt): number {
  let far = 0;
  for (const ring of [land.outer, ...land.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, v = pt(b.x - a.x, b.y - a.y), den = n.x * v.y - n.y * v.x;
    if (Math.abs(den) < 1e-9) continue;
    const w = pt(a.x - from.x, a.y - from.y), t = (w.x * v.y - w.y * v.x) / den, u = (w.x * n.y - w.y * n.x) / den;
    if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t);
  }
  return far;
}

/** Shapes (length over depth) and places along the site edge tried for a pond on low ground. */
const LOW_SHAPES = [1, 1.5, 2, 2.5, 3, 3.5], LOW_STARTS = [0, 0.25, 0.5, 0.75, 1];

/** Ponds that take the low ground itself: along the site edge there and back from it, where a street still reaches them. */
function* lowCandidates(at: BlockSite, land: Polygon, ask: BlockAsk): Generator<Candidate> {
  const ring = at.site.outer;
  for (const low of at.low ?? []) {
    // The two site edges nearest the low point: at a corner the pond may lie along either.
    const edges = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length]! })).filter((e) => dist(e.a, e.b) > 1).sort((x, y) => distToLine(low, [x.a, x.b]) - distToLine(low, [y.a, y.b])).slice(0, 2);
    for (const { a, b } of edges) {
      const l = dist(a, b), u = pt((b.x - a.x) / l, (b.y - a.y) / l), left = pt(-u.y, u.x), t0 = (low.x - a.x) * u.x + (low.y - a.y) * u.y;
      const n = pointInPolygon(pt((a.x + b.x) / 2 + left.x, (a.y + b.y) / 2 + left.y), at.site) ? left : pt(-left.x, -left.y);
      for (const shape of LOW_SHAPES) for (const start of LOW_STARTS) {
        const cutAt = (k: number) => {
          const deep = Math.sqrt(ask.area / shape) * k, f = deep * shape, x0 = t0 - start * f;
          const q = (x: number, y: number) => pt(a.x + u.x * x + n.x * y, a.y + u.y * x + n.y * y);
          return { f, deep, got: intersection([polygon([q(x0, -1), q(x0 + f, -1), q(x0 + f, deep), q(x0, deep)])], [land]).sort((x, y) => polygonArea(y) - polygonArea(x))[0] };
        };
        let k = 1, c = cutAt(k);
        for (let pass = 0; pass < 8 && c.got && Math.abs(polygonArea(c.got) - ask.area) > BLOCK_SEARCH.area * ask.area && k < 2; pass++) { k *= Math.sqrt(ask.area / polygonArea(c.got)); c = cutAt(k); }
        const { got, f, deep } = c;
        if (!got || got.holes.length || Math.abs(polygonArea(got) - ask.area) > BLOCK_SEARCH.area * ask.area || polygonArea(got) < BLOCK_SEARCH.hull * hullArea(got.outer) || hidden(at, got) > 0.5) continue;
        yield { polygon: got, front: f, depth: deep };
      }
    }
  }
}

/** Blocks of the asked area on one piece of land, each square to a street it fronts. A place `dear` turns down (by its middle, before it is cut) is skipped. */
function* candidates(at: BlockSite, land: Polygon, ask: BlockAsk, dear: (m: Pt) => boolean): Generator<Candidate> {
  const d = at.lotDepth, S = BLOCK_SEARCH, bb = bounds(land.outer), longest = ask.depth ? S.ribbon : S.shape[1], { least, most } = rangeOf(ask), row = 0.8 * d;
  if (ask.use === 'stormwater' && at.low?.length && !ask.at) yield* lowCandidates(at, land, ask);
  const streets = MAIN_ONLY.includes(ask.use) && at.streets.some((s) => s.main) ? at.streets.filter((s) => s.main) : at.streets;
  for (const s of streets) {
    const total = lineLength(s.line), half = s.width / 2;
    for (let s0 = -S.step; s0 < total; s0 += S.step) {
      const start = alongLine(s.line, Math.max(0, s0)), near = start.at;
      if (near.x < bb.minX - s.width || near.x > bb.maxX + s.width || near.y < bb.minY - s.width || near.y > bb.maxY + s.width) continue;
      for (const side of [1, -1] as const) for (const back of [false, true]) {
        // A front this long from here, along the chord, the block standing on one side.
        const frame = (f: number) => {
          const a = alongLine(s.line, Math.max(0, back ? s0 - f : s0)), b = alongLine(s.line, Math.min(total, back ? s0 : s0 + f));
          const l = dist(a.at, b.at), u = l > 1 ? pt((b.at.x - a.at.x) / l, (b.at.y - a.at.y) / l) : a.dir;
          // Past either end of the street the front runs straight on, so the site edge trims it there.
          const from = pt(a.at.x + u.x * Math.min(0, back ? s0 - f : s0), a.at.y + u.y * Math.min(0, back ? s0 - f : s0));
          return { from, u, n: pt(-u.y * side, u.x * side) };
        };
        const F = frame(Math.sqrt(ask.area)), mid = pt(F.from.x + (F.u.x * Math.sqrt(ask.area)) / 2, F.from.y + (F.u.y * Math.sqrt(ask.area)) / 2);
        const full = depthOf(land, mid, F.n) - half;
        if (full < 0.8 * d) continue;
        const depths = [...new Set([full + 1, full - d, ...S.depths.map((k) => k * d), ...(ask.fits ?? []), Math.max(Math.sqrt(ask.area), 0.8 * d)].filter((x) => !ask.depth || (x >= ask.depth && x <= 1.25 * ask.depth)).concat(ask.depth ?? []).map((x) => Math.round(x * 10) / 10))].filter((x) => x >= row && x <= full + 1);
        // A use that lines the street at one depth runs on to the next street where the land left behind it would be too thin for a row of lots.
        if (ask.depth && full > ask.depth && full - ask.depth < row && !depths.includes(full + 1)) depths.push(full + 1);
        // A block with a street behind it needs no rear yard, so it may be shallower and take the land right through.
        if (ask.depth && ask.through && full < ask.depth && full >= ask.through) {
          const behind = pt(mid.x + F.n.x * (half + full + 2), mid.y + F.n.y * (half + full + 2));
          if (at.streets.some((o) => o !== s && distToLine(behind, o.line) < o.width / 2 + 1)) depths.push(full + 1);
        }
        for (const deep of depths) {
          let f = ask.area / deep;
          if (f < S.shape[0] * deep || f > longest * deep || f < (ask.frontage ?? 0) * 0.8) continue;
          const g = frame(f), y = half + deep / 2;
          if (dear(pt(g.from.x + (g.u.x * f) / 2 + g.n.x * y, g.from.y + (g.u.y * f) / 2 + g.n.y * y))) continue;
          // A front stands on a straight stretch: not round a corner of the street.
          const lo = Math.max(0, back ? s0 - f : s0), hi = Math.min(total, back ? s0 : s0 + f), a = alongLine(s.line, lo).at, b = alongLine(s.line, hi).at;
          if ([0.2, 0.4, 0.5, 0.6, 0.8].some((k) => distToLine(alongLine(s.line, lo + (hi - lo) * k).at, [a, b]) > S.bow * f)) continue;
          const mid = alongLine(s.line, (lo + hi) / 2).dir;
          if (Math.abs(mid.x * g.u.y - mid.y * g.u.x) > S.skew) continue;
          const cutAt = (front: number) => {
            const { from, u, n } = frame(front), y1 = half + deep;
            const q = (t: number, y: number) => pt(from.x + u.x * t + n.x * y, from.y + u.y * t + n.y * y);
            return intersection([polygon([q(0, 0), q(front, 0), q(front, y1), q(0, y1)])], [land]).sort((x, y) => polygonArea(y) - polygonArea(x));
          };
          let cut = cutAt(f);
          const off = () => (cut[0] ? polygonArea(cut[0]) : 0) - ask.area;
          for (let pass = 0; pass < 5 && Math.abs(off()) > S.area * ask.area; pass++) { f -= off() / deep; if (f <= 0 || f > longest * deep) break; cut = cutAt(f); }
          const fits = (): Candidate | null => {
            const got = cut[0], area = got ? polygonArea(got) : 0;
            if (!got || area < least || area > most || got.holes.length || f < S.shape[0] * deep || f > longest * deep || f < (ask.frontage ?? 0)) return null;
            if (area < S.square * f * deep || totalArea(cut.slice(1)) > S.area * ask.area || area < S.hull * hullArea(got.outer)) return null;
            return { polygon: got, front: f, depth: deep };
          };
          const own = fits();
          if (!own) continue;
          yield own;
          // Where the land ends less than a row of lots past the block, the block may run on to the end of it.
          const area = polygonArea(own.polygon), spare = most - area;
          if (spare <= S.area * ask.area) continue;
          const past = cutAt(f + row), on = past[0] ? polygonArea(past[0]) - area : 0;
          if (on > S.area * ask.area && on <= spare && on < 0.95 * row * deep) { f += on / deep; cut = past; const c = fits(); if (c) yield c; }
        }
      }
    }
  }
}

/**
 * A block too large for one street block of a grid: neighbouring street blocks taken together, the streets between them
 * given up. `fixed` streets (the perimeter, the through street) are never given up. Null where no group suits.
 */
export function mergeCells(at: BlockSite, ask: BlockAsk, width: number, fixed: readonly (readonly Pt[])[], placed: readonly PlacedBlock[] = []): Place | null {
  const least = Math.min(ask.least ?? ask.area, ask.area), most = ask.most ?? ask.area * (1 + BLOCK_SEARCH.over);
  const cells = at.free.filter((c) => !c.holes.length && polygonArea(c) >= at.lotDepth ** 2 / 2), away = awayFrom(at, ask, placed), gap = width / 2 + 0.05;
  /** Two or more pieces with the streets between them filled in, or null where they stay apart. */
  const join = (ps: Polygon[]) => { const u = offset(offset(ps, gap), -gap); return u.length === 1 && !u[0]!.holes.length ? u[0]! : null; };
  const crossed = (p: Polygon) => { const core = offset([p], -width / 4); return fixed.some((line) => line.some((q, i) => i > 0 && core.some((c) => intersection([c], [sliver(line[i - 1]!, q)]).length > 0))); };
  let best: { cost: number; polygon: Polygon } | null = null;
  for (const seed of cells) {
    let group = seed;
    const left = new Set(cells.filter((c) => c !== seed));
    while (polygonArea(group) < least) {
      let next: { cell: Polygon; polygon: Polygon; cost: number } | null = null;
      for (const c of left) {
        const u = join([group, c]);
        if (!u || crossed(u)) continue;
        // The next cell keeps the group compact: its outline short for its area.
        const cost = lineLength([...u.outer, u.outer[0]!]) / Math.sqrt(polygonArea(u));
        if (!next || cost < next.cost) next = { cell: c, polygon: u, cost };
      }
      if (!next) break;
      left.delete(next.cell); group = next.polygon;
    }
    const area = polygonArea(group);
    if (area < least || area > most) continue;
    const around = lineLength([...group.outer, group.outer[0]!]) / (4 * Math.sqrt(area));
    const cost = away(middle(group)) + BLOCK_SEARCH.stretch * 8 * (around - 1) + offTarget(ask, area);
    if (!best || cost < best.cost) best = { cost, polygon: group };
  }
  return best;
}

/**
 * A block among the street blocks of a grid: the whole of one or more of them with the streets between given up, or part
 * of one, divided from the rest by a straight line from street to street, as development blocks on draft plans mostly are.
 * Whichever stands nearer to where the use wants to be and to the size asked for, counting land it strands.
 */
export function blockAmongCells(at: BlockSite, ask: BlockAsk, width: number, fixed: readonly (readonly Pt[])[], placed: readonly PlacedBlock[] = []): Polygon | null {
  const whole = mergeCells(at, ask, width, fixed, placed), part = bestPlace(at, at.free, ask, awayFrom(at, ask, placed), whole?.cost);
  return (part ?? whole)?.polygon ?? null;
}

/** A line as a hair-thin polygon, to test what it crosses. */
function sliver(a: Pt, b: Pt): Polygon {
  const l = dist(a, b) || 1, n = pt((-(b.y - a.y) / l) * 0.01, ((b.x - a.x) / l) * 0.01);
  return polygon([pt(a.x + n.x, a.y + n.y), pt(b.x + n.x, b.y + n.y), pt(b.x - n.x, b.y - n.y), pt(a.x - n.x, a.y - n.y)]);
}
