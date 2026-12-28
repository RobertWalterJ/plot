/**
 * The land a decision about a lot was made for (SPEC 24.2). A lot's number is only where it falls in today's list: it
 * changes when any block before it is cut again. So a decision is kept against a parcel, which has an identity of its
 * own and its own outline, and is matched to whatever lot stands on that land now. Where none does, or the lot has
 * changed, that is said: the decision is never dropped, and never moves to a different lot.
 */
import { bounds, centroid, intersection, labelPoint, pointInPolygon, polygon, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { Pin } from '../grading/types.ts';
import type { Lot, LotLineOverride } from '../generators/lots/index.ts';
import type { Doc } from './docmodel.ts';
import { acceptedOn, sameLot, type AcceptedLot } from './lotEdits.ts';

/** The land of one lot, as it was when the person decided something about it. `number` is what it was called that day. */
export interface Parcel { id: string; ring: Pt[]; number: number; /** The kind of home it was for (typology). */ home?: string }

/** same: the lot is as it was. changed: the same lot with a new outline. The rest: no one lot is that land now. */
export type ParcelState = 'same' | 'changed' | 'split' | 'merged' | 'gone';
export interface ParcelNow { state: ParcelState; /** The lot it is now; only for same and changed. */ lot?: string; /** Every lot with a real part of the land, the most first. */ lots: string[] }
type AnyLot = Pick<Lot, 'id' | 'number' | 'polygon'> & Partial<Pick<Lot, 'typology'>>;

/** Shares of land that tell one lot from another (drawing tolerances, not standards): most of a lot, nearly all of it, and too little to count. */
const MOST = 0.5, ALL = 0.9, SOME = 0.05;

export function parcelNow(p: Pick<Parcel, 'ring'>, lots: readonly AnyLot[]): ParcelNow {
  const land: Polygon = polygon(p.ring), size = polygonArea(land), b = bounds(p.ring);
  const at = lots.flatMap((l) => {
    const c = bounds(l.polygon.outer);
    if (c.minX > b.maxX || c.maxX < b.minX || c.minY > b.maxY || c.maxY < b.minY) return [];
    const s = totalArea(intersection([land], [l.polygon])), own = polygonArea(l.polygon);
    return s > SOME * Math.min(size, own) ? [{ l, of: s / size, own: s / own }] : [];
  }).sort((x, y) => y.of - x.of);
  const all = at.map((x) => x.l.id), first = at[0];
  if (!first) return { state: 'gone', lots: [] };
  if (sameLot(first.l, { at: centroid(p.ring), area: size })) return { state: 'same', lot: first.l.id, lots: all };
  if (at.filter((x) => x.own >= ALL && x.of >= SOME).length > 1) return { state: 'split', lots: all };
  if (first.of >= ALL && first.own * (1 + MOST) <= 1) return { state: 'merged', lots: all };
  return first.of >= MOST && first.own >= MOST ? { state: 'changed', lot: first.l.id, lots: all } : { state: 'gone', lots: all };
}

/** The parcel of a lot: the one already kept for this land, or a new one. */
export function parcelFor(l: AnyLot, parcels: readonly Parcel[], newId: () => string): { parcel: Parcel; parcels: Parcel[] } {
  const had = parcels.find((p) => sameLot(l, { at: centroid(p.ring), area: polygonArea(polygon(p.ring)) }));
  const home = l.typology ? { home: l.typology } : {};
  // Decided again on the same land: the kind of home is the one there now.
  if (had) { const parcel: Parcel = { ...had, ...home }; return { parcel, parcels: parcels.map((p) => (p === had ? parcel : p)) }; }
  const parcel: Parcel = { id: newId(), ring: l.polygon.outer.map((q) => ({ x: q.x, y: q.y })), number: l.number, ...home };
  return { parcel, parcels: [...parcels, parcel] };
}

type Kept = Pick<Doc, 'parcels' | 'acceptedLots' | 'lotLineRoles' | 'grading'>;
/** Parcels nothing is kept for any more are let go. */
export const usedParcels = (d: Kept): Parcel[] => {
  const used = new Set([...d.acceptedLots.map((a) => a.parcel), ...d.lotLineRoles.map((o) => o.parcel), ...d.grading.pins.map((p) => (p.kind === 'ffe' ? p.parcel : undefined))]);
  return d.parcels.filter((p) => used.has(p.id));
};

/** The levels the grading works from: each on the lot its land is now. One whose lot is not there, or was never recorded, is left out and listed. */
export function pinsNow(d: Pick<Doc, 'parcels' | 'grading'>, lots: readonly AnyLot[]): Pin[] {
  return d.grading.pins.flatMap((p): Pin[] => {
    if (p.kind !== 'ffe') return [p];
    const land = d.parcels.find((x) => x.id === p.parcel), lot = land && parcelNow(land, lots).lot;
    return lot ? [{ ...p, lotId: lot }] : [];
  });
}

export const insideOf = (l: Pick<Lot, 'polygon'>): Pt => labelPoint(l.polygon);

/** A decision about a lot that no longer sits on the lot it was made for as it was. */
export interface Stale {
  key: string; what: 'accepted' | 'level' | 'line'; title: string; why: string;
  /** The land it was made for, to show. */
  ring?: Pt[];
  /** The lot it can be kept for, where there is one. */
  lot?: string;
  /** Still in use while the person looks at it (a level on a lot whose outline changed). */
  inUse: boolean;
}
const SAID: Record<ParcelState, string> = {
  same: '', changed: 'The lot has a different outline now.', split: 'The lot has been divided.', merged: 'The lot is now part of a larger one.', gone: 'No one lot stands on this land now.',
};

type Placed = AnyLot & Pick<Lot, 'violations' | 'lines'>;
/** Every decision to look at again, against the lots drawn now. Empty where all of them stand. */
export function staleDecisions(d: Kept, lots: readonly Placed[]): Stale[] {
  const out: Stale[] = [], byId = new Map(lots.map((l) => [l.id, l])), now = new Map(d.parcels.map((p) => [p.id, parcelNow(p, lots)]));
  const land = (id?: string) => { const parcel = d.parcels.find((p) => p.id === id); return parcel ? { parcel, now: now.get(parcel.id)! } : null; };
  const name = (n: number) => `Lot ${n}`, num = (id?: string) => (id ? byId.get(id)?.number : undefined);
  d.acceptedLots.forEach((a, i) => {
    if (lots.some((l) => acceptedOn(l, [a]))) return;
    const x = land(a.parcel), at = x ? undefined : lots.find((l) => pointInPolygon(a.at, l.polygon)), lot = x ? x.now.lot : at?.id, l = lot ? byId.get(lot) : undefined;
    const open = l?.violations.filter((v) => !v.unconfirmed) ?? [];
    const why = l && !open.length ? 'The lot meets the rules now, so nothing is left to accept.' : x && x.now.state !== 'same' ? SAID[x.now.state] : !x && !l ? SAID.gone : 'What the lot falls short of has changed.';
    out.push({ key: `accepted:${i}`, what: 'accepted', title: `${name(num(lot) ?? x?.parcel.number ?? 0)}: accepted ${a.date}`.replace('Lot 0: ', 'A lot '), why, ...(x ? { ring: x.parcel.ring } : {}), ...(lot ? { lot } : {}), inUse: false });
  });
  d.grading.pins.forEach((p, i) => {
    if (p.kind !== 'ffe') return;
    const x = land(p.parcel);
    // The same outline with another kind of home on it: the level still holds, and is worth another look.
    const on = x?.now.lot ? byId.get(x.now.lot) : undefined, other = x?.now.state === 'same' && !!x.parcel.home && !!on?.typology && on.typology !== x.parcel.home;
    if (x?.now.state === 'same' && !other) return;
    out.push({ key: `level:${i}`, what: 'level', title: `${name(num(x?.now.lot) ?? x?.parcel.number ?? Number(p.lotId.replace(/\D/g, '')))}: first floor set at ${p.z.toFixed(2)} m`, why: other ? 'The lot is for another kind of home now.' : x ? SAID[x.now.state] : 'It was saved with a lot number only, so its land is not known. Lots may have been numbered again since.', ...(x ? { ring: x.parcel.ring } : {}), ...(x?.now.lot ? { lot: x.now.lot } : {}), inUse: !!x?.now.lot });
  });
  d.lotLineRoles.forEach((o, i) => {
    const l = lots.find((q) => lineOf(q, o)), x = land(o.parcel);
    if (l) return;
    out.push({ key: `line:${i}`, what: 'line', title: `${name(num(x?.now.lot) ?? x?.parcel.number ?? Number(o.lot.replace(/\D/g, '')))}: a lot line set by hand`, why: x && x.now.state !== 'same' ? SAID[x.now.state] : 'That line has moved.', ...(x ? { ring: x.parcel.ring } : {}), ...(x?.now.lot ? { lot: x.now.lot } : {}), inUse: false });
  });
  return out;
}
const lineOf = (l: Placed, o: LotLineOverride) => (o.inside ? pointInPolygon(o.inside, l.polygon) : l.id === o.lot) && l.lines.some((x) => x.role === o.role && Math.hypot((x.a.x + x.b.x) / 2 - o.at.x, (x.a.y + x.b.y) / 2 - o.at.y) <= 0.05);

const finite = (p: unknown): p is Pt => !!p && Number.isFinite((p as Pt).x) && Number.isFinite((p as Pt).y);
export const sanitiseParcels = (raw: unknown): Parcel[] => (Array.isArray(raw) ? raw : []).flatMap((x): Parcel[] => {
  const p = x as Partial<Parcel> | null;
  return p && typeof p.id === 'string' && Array.isArray(p.ring) && p.ring.length >= 3 && p.ring.every(finite) ? [{ id: p.id, ring: p.ring.map((q) => ({ x: q.x, y: q.y })), number: Number.isFinite(p.number) ? p.number! : 0, ...(typeof p.home === 'string' ? { home: p.home } : {}) }] : [];
});
export type { AcceptedLot };
