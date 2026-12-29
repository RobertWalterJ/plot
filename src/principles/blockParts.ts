/**
 * The building mix of one block (SPEC Phase 17): townhouses, stacked townhouses, back-to-back townhouses and apartments
 * in one block, by share of homes, share of frontage or number of homes.
 *
 * Ordinary and stacked rows share the same lanes. Back-to-back buildings and apartments need another arrangement, so they
 * take a part of the block of their own, side by side along the street: apartments at the busier end, stepping down to the
 * rows beside the houses next door. The lines between parts go where the homes drawn come nearest what was asked. The
 * parts cover the block exactly, and it stays one block on every plan. Pure functions.
 */
import type { GarageParams } from './undergroundParking.ts';
import type { WasteRules } from './waste.ts';
import { polygon, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { townhouseBlock, type RowForm, type RowMix, type TownhouseForm, type TownhouseParams, type TownhousePlan } from './townhouseBlock.ts';

export const MIX_USES = ['condo_townhouse', 'stacked_townhouse', 'back_to_back_townhouse', 'apartment'] as const;
export type MixUse = (typeof MIX_USES)[number];
export const isMixUse = (u: string): u is MixUse => (MIX_USES as readonly string[]).includes(u);
export type BlockMixBasis = 'homes' | 'frontage' | 'count';
/** What the person asks of a block. Shares are any positive numbers; as counts, whatever is not named takes the rest of the block. */
export interface BlockMix { basis: BlockMixBasis; parts: Record<string, number> }

export interface MixLine { id: string; /** Share in percent, or homes for a count; null takes the rest. */ asked: number | null; homes: number; /** Share drawn (percent), by the basis asked in. */ share: number }
export interface MixReport { basis: BlockMixBasis; lines: MixLine[]; /** Why the block does not hold what was asked, in plain words; empty where it does. */ short: string[] }

export interface BlockPart { use: MixUse; polygon: Polygon; rows?: RowMix; /** Homes asked of an apartment part. */ homes?: number ; /** The street it faces, where that is not the block's own front. */ front?: BesideStreet; /** One of several wings, each squared to its own street (blockWings.ts). */ wing?: true }
type Group = 'apartment' | 'backToBack' | 'rows';

export interface PartsInput {
  block: Polygon; use: MixUse; mix: BlockMix; streets: readonly BesideStreet[]; entries: readonly Pt[]; params: TownhouseParams; /** Leave room for waste collection. */ waste?: WasteRules; /** Least curb radius where lanes meet, for a fire route (m). */ corner?: number; /** Homes on walkways park underground. */ underground?: boolean;
  /** Homes in the whole block, where the person gave them. */
  homes?: number;
  /** Homes an apartment building would hold on a piece of the block; null where none fits. */
  flats: (piece: Polygon, homes?: number) => number | null;
}

/** The amounts asked, by use: shares of 1, or homes. The block's own use takes what is left. */
export function askedOf(mix: BlockMix, main: string, uses: readonly string[]): Map<string, number | null> {
  const given = uses.flatMap((u) => ((mix.parts[u] ?? 0) > 0 ? [[u, mix.parts[u]!] as const] : []));
  if (mix.basis === 'count') return new Map([...given.filter(([u]) => u !== main), [main, null] as const]);
  const named = given.reduce((s, [, v]) => s + v, 0);
  // Shares that stop short of the whole leave the rest to the block's own use, unless it was given a share itself.
  if (named < 100 && !given.some(([u]) => u === main)) given.push([main, 100 - named]);
  const sum = Math.max(named, given.reduce((s, [, v]) => s + v, 0));
  return new Map(given.map(([u, v]) => [u, v / sum]));
}

/** Homes by kind in a townhouse layout, and the length of rows of each (m). Single rows beside a back-to-back building are ordinary townhouses. */
export function rowTally(plan: TownhousePlan, p: TownhouseParams): Map<MixUse, { homes: number; long: number }> {
  const out = new Map<MixUse, { homes: number; long: number }>();
  for (const r of plan.rows) {
    const kind: TownhouseForm = r.backToBack ? 'backToBackTownhouse' : r.form ?? 'condoTownhouse', use: MixUse = kind === 'condoTownhouse' ? 'condo_townhouse' : kind === 'stackedTownhouse' ? 'stacked_townhouse' : 'back_to_back_townhouse';
    const at = out.get(use) ?? { homes: 0, long: 0 }, wide = r.units.length / (r.backToBack ? 2 : 1);
    out.set(use, { homes: at.homes + r.homes, long: at.long + wide * p[`width.${kind}`] });
  }
  return out;
}

/** A block cut in two by a line, `side` being the signed distance from it: the part where it is below zero first. The cut points are shared, so nothing is lost or doubled. Null where the line leaves more than two pieces or meets a hole. */
function cutInTwo(block: Polygon, side: (p: Pt) => number): [Polygon, Polygon] | null {
  const o = block.outer, below: Pt[] = [], above: Pt[] = [];
  let crossings = 0;
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length]!, sa = side(a), sb = side(b);
    (sa < 0 ? below : above).push(a);
    if (sa < 0 === sb < 0) return;
    const t = sa / (sa - sb), m = pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    crossings++; below.push(m); above.push(m);
  });
  if (crossings !== 2) return null;
  const low = block.holes.filter((h) => h.every((p) => side(p) < 0)), high = block.holes.filter((h) => h.every((p) => side(p) >= 0));
  return low.length + high.length === block.holes.length ? [polygon(below, low), polygon(above, high)] : null;
}

/** Search steps along the front (shares of its length), widest first. Not standards. */
const STEPS = [0.1, 0.05, 0.025, 0.0125];
/** The least share of the front any part is tried at. */
const LEAST = 0.1;

/** How much nearer the mix asked a front to back division has to come before it is used in place of parts side by side. */
const SIDE_BY_SIDE = 0.05;

/** The street a block faces: the widest beside it. */
export function facing(block: Polygon, streets: readonly BesideStreet[]): BesideStreet | null {
  const o = block.outer, c = pt(o.reduce((s, q) => s + q.x, 0) / o.length, o.reduce((s, q) => s + q.y, 0) / o.length);
  const beside = streets.filter((s) => o.some((a, i) => { const b = o[(i + 1) % o.length]!; return Math.hypot(b.x - a.x, b.y - a.y) > 5.5 && nearest(pt((a.x + b.x) / 2, (a.y + b.y) / 2), s.points) < s.width / 2 + 1.5; }));
  return [...beside].sort((a, b) => b.width - a.width || nearest(c, a.points) - nearest(c, b.points))[0] ?? null;
}

/** Divide a block for the mix asked of it. One part where the kinds share their lanes; null where the block is on no street or nothing fits. */
export function blockParts(q: PartsInput): { parts: BlockPart[]; front: BesideStreet } | null {
  const front = facing(q.block, q.streets), asked = askedOf(q.mix, q.use, MIX_USES);
  if (!front || !asked.size) return null;
  const count = q.mix.basis === 'count', has = (u: MixUse) => asked.has(u), c = has('condo_townhouse'), s = has('stacked_townhouse');
  const of = (u: MixUse) => asked.get(u) ?? 0;
  const rowsUse: MixUse = s && !c ? 'stacked_townhouse' : 'condo_townhouse';
  const counted: RowForm = q.use === 'stacked_townhouse' ? 'condoTownhouse' : 'stackedTownhouse';
  const rows: RowMix | undefined = !(c && s) ? undefined
    : count ? { basis: 'count', form: counted, amount: of(counted === 'condoTownhouse' ? 'condo_townhouse' : 'stacked_townhouse') }
    : { basis: q.mix.basis as 'homes' | 'frontage', form: 'stackedTownhouse', amount: of('stacked_townhouse') / (of('stacked_townhouse') + of('condo_townhouse')) };
  const groups: Group[] = [...(has('apartment') ? ['apartment' as const] : []), ...(has('back_to_back_townhouse') ? ['backToBack' as const] : []), ...(c || s ? ['rows' as const] : [])];
  const flatHomes = !has('apartment') ? undefined : count ? asked.get('apartment') ?? undefined : q.homes && q.mix.basis === 'homes' ? Math.round(q.homes * of('apartment')) : undefined;
  const partOf = (g: Group, piece: Polygon): BlockPart => (g === 'apartment' ? { use: 'apartment', polygon: piece, ...(flatHomes ? { homes: flatHomes } : {}) } : g === 'backToBack' ? { use: 'back_to_back_townhouse', polygon: piece } : { use: rowsUse, polygon: piece, ...(rows ? { rows } : {}) });
  if (groups.length === 1) return { parts: [partOf(groups[0]!, q.block)], front };

  const f = frontOf(q.block, front.points, front.points[0]!), xs = q.block.outer.map((v) => (v.x - f.a.x) * f.u.x + (v.y - f.a.y) * f.u.y), x0 = Math.min(...xs), x1 = Math.max(...xs);
  // Apartments go to the end on the wider side street, or nearer a way in.
  const endAt = (x: number) => { const near = q.block.outer.filter((_, i) => Math.abs(xs[i]! - x) < 0.2 * (x1 - x0)), m = pt(near.reduce((t, v) => t + v.x, 0) / near.length, near.reduce((t, v) => t + v.y, 0) / near.length); return { side: Math.max(0, ...q.streets.filter((r) => r !== front && nearest(m, r.points) < r.width / 2 + 0.2 * (x1 - x0)).map((r) => r.width)), way: Math.min(Infinity, ...q.entries.map((e) => Math.hypot(e.x - m.x, e.y - m.y))) }; };
  const lo = endAt(x0), hi = endAt(x1), flip = hi.side !== lo.side ? hi.side > lo.side : hi.way < lo.way, order = flip ? [...groups].reverse() : groups;
  // A block with a street behind it can also be divided front to back, each part on its own street.
  const ys = q.block.outer.map((v) => (v.x - f.a.x) * f.n.x + (v.y - f.a.y) * f.n.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const behind = groups.length === 2 ? (() => {
    const inward = Math.abs(y1) > Math.abs(y0) ? 1 : -1, far = cutInTwo(q.block, (p) => -inward * ((p.x - f.a.x) * f.n.x + (p.y - f.a.y) * f.n.y - (y0 + y1) / 2))?.[0];
    const back = far && facing(far, q.streets.filter((r) => r !== front)), g = back && frontOf(far, back.points, back.points[0]!);
    return back && g && Math.abs(g.u.x * f.u.x + g.u.y * f.u.y) > 0.8 ? { back, inward } : null;
  })() : null;
  /** The pieces for lines at these shares of the front, or null where a line leaves a piece in two. Each is cut from what the last left, so they cover the block. */
  const cut = (at: readonly number[], deep: boolean): Polygon[] | null => {
    let left = q.block;
    const out: Polygon[] = [];
    for (const t of at) {
      const two = cutInTwo(left, (p) => (deep ? behind!.inward * ((p.x - f.a.x) * f.n.x + (p.y - f.a.y) * f.n.y) - (behind!.inward > 0 ? y0 : -y1) - t * (y1 - y0) : (p.x - f.a.x) * f.u.x + (p.y - f.a.y) * f.u.y - x0 - t * (x1 - x0)));
      if (!two) return null;
      out.push(two[0]); left = two[1];
    }
    return [...out, left];
  };
  const seen = new Map<string, { score: number; parts: BlockPart[] } | null>();
  const trial = (at: readonly number[], deep: boolean) => {
    const key = `${deep}${at.map((t) => t.toFixed(4)).join()}`;
    const old = seen.get(key);
    if (old !== undefined) return old;
    const pieces = at.every((t, i) => t - (at[i - 1] ?? 0) >= LEAST - 1e-9) && 1 - at[at.length - 1]! >= LEAST - 1e-9 ? cut(at, deep) : null;
    if (!pieces) { seen.set(key, null); return null; }
    const parts = (deep ? groups : order).map((g, i): BlockPart => ({ ...partOf(g, pieces[i]!), ...(deep && i > 0 ? { front: behind!.back } : {}) })), homes = new Map<MixUse, number>(), long = new Map<MixUse, number>();
    let missing = 0;
    parts.forEach((p, i) => {
      const wide = deep ? 1 : i === 0 ? at[0]! : (at[i] ?? 1) - at[i - 1]!;
      if (p.use === 'apartment') { const n = q.flats(p.polygon, p.homes); if (!n) missing++; homes.set('apartment', n ?? 0); long.set('apartment', wide); return; }
      const plan = layPart(p, front, q.streets, q.params, q.waste, q.corner, q.underground);
      if (!plan) { missing++; return; }
      const tally = rowTally(plan, q.params), all = [...tally.values()].reduce((t, v) => t + v.long, 0);
      for (const [u, v] of tally) { homes.set(u, (homes.get(u) ?? 0) + v.homes); long.set(u, (long.get(u) ?? 0) + (wide * v.long) / all); }
    });
    const total = [...homes.values()].reduce((t, v) => t + v, 0) || 1, line = [...long.values()].reduce((t, v) => t + v, 0) || 1;
    const gaps = [...asked].map(([u, v]) => (v === null ? 0 : count ? Math.abs((homes.get(u as MixUse) ?? 0) - v) / total : Math.abs((q.mix.basis === 'homes' ? (homes.get(u as MixUse) ?? 0) / total : (long.get(u as MixUse) ?? 0) / line) - v)));
    const r = { score: missing + gaps.reduce((t, v) => t + v, 0) - 1e-4 * (total / (polygonArea(q.block) / 1000)), parts };
    seen.set(key, r);
    return r;
  };
  const cuts = order.length - 1, steps = Array.from({ length: Math.round((1 - 2 * LEAST) / STEPS[0]!) + 1 }, (_, i) => LEAST + i * STEPS[0]!);
  const search = (deep: boolean) => {
    const top: { at: number[]; score: number; parts: BlockPart[] } = { at: [], score: Infinity, parts: [] };
    const take = (t: number[]) => { const r = trial(t, deep); if (r && r.score < top.score - 1e-9) { top.at = t; top.score = r.score; top.parts = r.parts; } };
    for (const a of steps) if (cuts === 1) take([a]); else for (const b of steps.filter((_, i) => i % 2 === 0)) if (b > a) take([a, b]);
    if (top.parts.length) for (const d of STEPS.slice(1)) for (let i = 0; i < cuts; i++) for (const e of [-d, d]) take(top.at.map((t, k) => (k === i ? t + e : t)));
    return top;
  };
  const across = search(false), deep = behind ? search(true) : null, top = deep && deep.score < across.score - SIDE_BY_SIDE ? deep : across;
  if (!top.parts.length) return null;
  return { parts: top.parts, front };
}

const formOf = (u: MixUse): TownhouseForm => (u === 'stacked_townhouse' ? 'stackedTownhouse' : u === 'back_to_back_townhouse' ? 'backToBackTownhouse' : 'condoTownhouse');
/** The rows of a part. */
export const layPart = (p: BlockPart, front: BesideStreet, streets: readonly BesideStreet[], params: TownhouseParams, waste: WasteRules | null = null, corner = 0, underground = false, garage: GarageParams | null = null): TownhousePlan | null =>
  (p.use === 'apartment' ? null : townhouseBlock({ block: p.polygon, form: formOf(p.use), ...(p.wing ? { straight: true as const } : {}), streets, front: p.front ?? front, params, ...(p.rows ? { mix: p.rows } : {}), ...(waste ? { waste, corner } : {}), ...(underground ? { underground } : {}), ...(garage ? { garage } : {}) }));

/** Asked against drawn. `drawn`: homes and length of front (or of lots) by kind. `near`: how far a share may be off and still be what was asked (percentage points). */
export function mixReport(mix: BlockMix, main: string, uses: readonly string[], drawn: ReadonlyMap<string, { homes: number; long: number }>, label: (id: string) => string, near: number, whole: 'buildings' | 'lots'): MixReport {
  const asked = askedOf(mix, main, uses), sum = (k: 'homes' | 'long') => [...drawn.values()].reduce((s, v) => s + v[k], 0), k = mix.basis === 'frontage' ? 'long' : 'homes', total = sum(k) || 1;
  const ids = [...new Set([...asked.keys(), ...[...drawn].filter(([, v]) => v.homes > 0).map(([u]) => u)])].sort((a, b) => uses.indexOf(a) - uses.indexOf(b));
  const lines = ids.map((id): MixLine => { const v = asked.get(id), d = drawn.get(id); return { id, asked: v === null ? null : v === undefined ? (mix.basis === 'count' ? null : 0) : mix.basis === 'count' ? v : 100 * v, homes: d?.homes ?? 0, share: (100 * (d?.[k] ?? 0)) / total }; });
  const short: string[] = [];
  for (const l of lines) if (l.homes === 0 && (l.asked ?? 0) > 0) short.push(`No room for ${label(l.id).toLowerCase()} in this block.`);
  const off = lines.filter((l) => l.homes > 0 && l.asked !== null && (mix.basis === 'count' ? l.homes !== l.asked : Math.abs(l.share - l.asked) > near));
  if (off.length) short.push(whole === 'buildings' ? 'Homes come in whole buildings, so this is the nearest that fits.' : `This block holds ${sum('homes')} homes, and every lot has to be buildable, so this is the nearest that fits.`);
  return { basis: mix.basis, lines, short };
}

/** A mix read back or typed in: only what is valid, or undefined where nothing is asked. */
export function cleanMix(raw: unknown): BlockMix | undefined {
  const m = raw as Partial<BlockMix> | null | undefined;
  if (!m || typeof m !== 'object' || !m.parts || typeof m.parts !== 'object') return undefined;
  const basis: BlockMixBasis = m.basis === 'frontage' || m.basis === 'count' ? m.basis : 'homes';
  const parts = Object.fromEntries(Object.entries(m.parts).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v > 0).map(([k, v]) => [k, basis === 'count' ? Math.round(v) : v]).filter(([, v]) => (v as number) > 0));
  return Object.keys(parts).length ? { basis, parts } : undefined;
}
