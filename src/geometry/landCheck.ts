/**
 * Whether pieces of land make up a site exactly (SPEC 26.14): no two over each other, none of the site left out, none
 * beyond it. The three are measured apart, on the shapes themselves. A total that balances proves none of them: an
 * overlap and a gap of one size cancel. Pure functions; nothing is mended here.
 */
import { bounds, difference, intersection, misread, polygonArea, totalArea, union, type Polygon } from './index.ts';
import { DROPPED, isLine, ROUNDING_WIDTH, widePlaces, widest } from './width.ts';

export interface LandPiece { /** What it is called on the plan. */ name: string; polygon: Polygon; /** What sort of land it is, for telling one overlap from another (`worsened`). */ sort?: string }
/** `broken`: no area can be read from it. `crossed`: its outline goes round some land twice, or the wrong way. */
export type LandFaultKind = 'broken' | 'crossed' | 'overlap' | 'outside' | 'gap';
export interface LandFault { kind: LandFaultKind; polygon: Polygon; area: number; /** Its widest place (m). */ width: number; /** The pieces it concerns, by place in the list; none for the site itself. */ of: number[] }
export interface LandCheck {
  /** Real errors, the largest of each kind first. Empty where the pieces make up the land exactly. */
  faults: LandFault[];
  /** What rounding left: places, their area in all (m2) and the widest (m). Reported so the limit can be seen to hold. */
  rounding: { strips: number; area: number; width: number };
}

const ORDER: readonly LandFaultKind[] = ['broken', 'crossed', 'overlap', 'outside', 'gap'];
/** Whether every corner is a number and the outline goes round something. One that does not has no area to say so by. A hair left by rounding is a shape, and is counted as rounding. */
const readable = (p: Polygon) => [p.outer, ...p.holes].every((r) => r.every((q) => Number.isFinite(q?.x) && Number.isFinite(q?.y))) && union([p]).some((q) => polygonArea(q) > 0);

export function landCheck(site: readonly Polygon[], pieces: readonly LandPiece[]): LandCheck {
  const faults: LandFault[] = [], rounding = { strips: 0, area: 0, width: 0 };
  const note = (kind: LandFaultKind, ps: readonly Polygon[], of: number[] | ((p: Polygon) => number[])) => { for (const p of ps) {
    const { places, hair } = widePlaces(p);
    for (const polygon of places) faults.push({ kind, polygon, area: polygonArea(polygon), width: widest(polygon), of: typeof of === 'function' ? of(polygon) : of });
    if (!hair) continue;
    rounding.strips++; rounding.area += hair;
    // Where a real place was cut out of it, the rest is as wide as the limit at most, where the two met.
    rounding.width = places.length ? ROUNDING_WIDTH : isLine(p, Math.max(rounding.width, 1e-7)) ? rounding.width : Math.max(rounding.width, widest(p));
  } };
  const unread = (polygon: Polygon, of: number[]) => faults.push({ kind: 'broken', polygon, area: 0, width: 0, of });
  const ground = site.filter((p) => readable(p) || (unread(p, []), false));
  // A site that crosses itself has an area that is not the land inside it, so nothing measured against it can be trusted.
  for (const p of ground) note('crossed', misread(p), []);
  const all = pieces.map((p, i) => (readable(p.polygon) ? p.polygon : (unread(p.polygon, [i]), null))), whole = all.filter((p) => p !== null), box = all.map((p) => p && bounds(p.outer));
  all.forEach((p, i) => { if (!p) return; note('crossed', misread(p), [i]); if (isLine(p)) { rounding.strips++; rounding.area += polygonArea(p); rounding.width = Math.max(rounding.width, widest(p)); } });
  // Each pair whose boxes meet, found by sweeping from the left.
  const order = all.map((_, i) => i).filter((i) => box[i]).sort((a, b) => box[a]!.minX - box[b]!.minX || a - b);
  let open: number[] = [];
  for (const i of order) {
    const b = box[i]!; open = open.filter((k) => box[k]!.maxX > b.minX);
    for (const k of open) if (box[k]!.minY < b.maxY && box[k]!.maxY > b.minY) note('overlap', intersection([all[k]!], [all[i]!]), [k, i].sort((x, y) => x - y));
    open.push(i);
  }
  note('gap', difference(ground, whole), []);
  note('outside', difference(whole, ground), (q) => all.flatMap((p, i) => (p && intersection([p], [q]).some((x) => !isLine(x)) ? [i] : [])));
  faults.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.area - a.area);
  return { faults, rounding };
}

/**
 * What is wrong with a division of land, by kind and by place, so that a later one can be held against it. An overlap is kept
 * by the sorts of land that meet in it, and by how many deep it is.
 */
export interface Wrongs { gap: Polygon[]; outside: Polygon[]; crossed: Polygon[]; overlap: Map<string, Polygon[]>; /** Land under three pieces or more, four or more, and so on. */ deep: Polygon[][]; /** Those no area can be read from, by sort and shape: two alike are two. */ broken: Map<string, Polygon[]> }
export function wrongsOf(site: readonly Polygon[], pieces: readonly LandPiece[]): Wrongs {
  const out: Wrongs = { gap: [], outside: [], crossed: [], overlap: new Map(), deep: [], broken: new Map() }, met = new Set<number>();
  for (const f of landCheck(site, pieces).faults) {
    if (f.kind === 'broken') { const k = JSON.stringify([f.of.map((i) => pieces[i]!.sort ?? ''), f.polygon]); out.broken.set(k, [...(out.broken.get(k) ?? []), f.polygon]); }
    else if (f.kind === 'overlap') { const k = f.of.map((i) => pieces[i]!.sort ?? '').sort().join(' + '); out.overlap.set(k, [...(out.overlap.get(k) ?? []), f.polygon]); f.of.forEach((i) => met.add(i)); }
    else out[f.kind].push(f.polygon);
  }
  if (met.size > 2) {
    // Laid down one at a time: land already n deep under the next piece becomes n + 1 deep.
    const deep: Polygon[][] = [];
    for (const i of met) { const p = [pieces[i]!.polygon]; for (let n = deep.length; n >= 0; n--) { const under = n ? intersection(deep[n - 1]!, p) : p; if (under.length) deep[n] = union(deep[n] ?? [], under); } }
    out.deep = deep.slice(2);
  }
  return out;
}
/** The same, with the gaps in this land taken as not known: what is laid there has to fill it. */
export const gapsFilled = (w: Wrongs, land: readonly Polygon[]): Wrongs => ({ ...w, gap: difference(w.gap, land) });

/**
 * What is wrong now and was not before, in any of the plans it is held against. This is the one rule for taking up, putting
 * back or finishing a layout (SPEC 26.14): at every place, a fault is an old one only if the same kind of fault was there. A
 * gap is not excused by an overlap, one sort of overlap by another, or three pieces deep by two. An old fault may stay or
 * shrink, never grow, move or change into another. The one thing passed over is a gap no larger than the generators drop.
 */
export function worsened(now: Wrongs, ...before: readonly Wrongs[]): { kind: LandFaultKind; polygon: Polygon }[] {
  const out: { kind: LandFaultKind; polygon: Polygon }[] = [];
  const beyond = (kind: LandFaultKind, ps: readonly Polygon[] | undefined, known: readonly Polygon[]) => { if (ps?.length) for (const p of known.length ? difference(ps, known) : ps) for (const polygon of widePlaces(p).places) if (kind !== 'gap' || polygonArea(polygon) > DROPPED) out.push({ kind, polygon }); };
  for (const [k, ps] of now.broken) for (const polygon of ps.slice(Math.max(0, ...before.map((w) => w.broken.get(k)?.length ?? 0)))) out.push({ kind: 'broken', polygon });
  for (const kind of ['crossed', 'outside', 'gap'] as const) beyond(kind, now[kind], before.flatMap((w) => w[kind]));
  for (const [sorts, ps] of now.overlap) beyond('overlap', ps, before.flatMap((w) => w.overlap.get(sorts) ?? []));
  now.deep.forEach((ps, n) => beyond('overlap', ps, before.flatMap((w) => w.deep[n] ?? [])));
  return out;
}
