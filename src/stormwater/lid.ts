/**
 * Low impact development (LID) on the plan (SPEC 19.7): what each feature is, the storage its own dimensions give, and
 * places worth a look. Plot sizes none of them and has no default depth, void ratio or volume: they come from the person,
 * and final sizing is done at detailed design with a soils report.
 */
import { centroid, closestOnSegment, pt, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { LidFeature } from './waterBalance.ts';

export const LID_KINDS = ['bioretention', 'trench', 'soakaway', 'tank', 'rooftop', 'green_roof'] as const;
export type LidKind = (typeof LID_KINDS)[number];
export const LID_LABELS: Record<LidKind, string> = {
  bioretention: 'Rain garden or bioswale', trench: 'Infiltration trench', soakaway: 'Soakaway pit', tank: 'Underground tank', rooftop: 'Rooftop storage', green_roof: 'Green roof',
};

export interface LidItem {
  id: string;
  kind: LidKind;
  /** Middle of the feature, and the direction its length runs (radians). Without a place it is only counted. */
  at?: Pt;
  angle?: number;
  /** Dimensions from the person (m, m2, m3 and a share). */
  length?: number;
  width?: number;
  depth?: number;
  voidRatio?: number;
  area?: number;
  volume?: number;
  /** A tank whose water is used on the site (watering, flushing). */
  reuse?: boolean;
}
export type LidNumber = 'length' | 'width' | 'depth' | 'voidRatio' | 'area' | 'volume';

/** The dimensions that fix the storage of each kind. */
export const LID_NEEDS: Record<LidKind, readonly LidNumber[]> = {
  bioretention: ['length', 'width', 'depth', 'voidRatio'], trench: ['length', 'width', 'depth', 'voidRatio'], soakaway: ['length', 'width', 'depth', 'voidRatio'],
  tank: ['volume'], rooftop: ['area', 'depth'], green_roof: ['area', 'depth', 'voidRatio'],
};

/** Storage of a feature (m3), or null until the person has given every dimension it needs. */
export function lidStorage(f: LidItem): number | null {
  const v = LID_NEEDS[f.kind].map((k) => f[k]);
  return v.every((x): x is number => x !== undefined && x > 0) ? v.reduce((a, b) => a * b, 1) : null;
}

/** Whether a feature keeps water on the site. Rooftop storage and a tank that only drains later hold a flood back and give the water up again. */
export const lidRetains = (f: LidItem): boolean => f.kind !== 'rooftop' && (f.kind !== 'tank' || f.reuse === true);

/** The features as the water balance reads them: only those sized, and only those that keep water. */
export function lidFeatures(items: readonly LidItem[]): LidFeature[] {
  return items.flatMap((f): LidFeature[] => {
    const v = lidStorage(f);
    if (v === null || !lidRetains(f)) return [];
    // A tank and a roof take no open ground.
    if (f.kind === 'tank') return [{ id: f.id, kind: f.kind, area: v, storageDepth: 1, ground: 0 }];
    if (f.kind === 'green_roof') return [{ id: f.id, kind: f.kind, area: f.area!, storageDepth: f.depth!, voidRatio: f.voidRatio!, ground: 0 }];
    return [{ id: f.id, kind: f.kind, area: f.length! * f.width!, storageDepth: f.depth!, voidRatio: f.voidRatio! }];
  });
}

/** Outline of a feature drawn to its size, or null while it has none. */
export function lidRing(f: LidItem): Ring | null {
  if (!f.at || !f.length || !f.width) return null;
  const c = Math.cos(f.angle ?? 0), s = Math.sin(f.angle ?? 0), l = f.length / 2, w = f.width / 2, at = f.at;
  return ([[-l, -w], [l, -w], [l, w], [-l, w]] as const).map(([x, y]) => pt(at.x + x * c - y * s, at.y + x * s + y * c));
}

export interface LidPlace { kind: LidKind; at: Pt; angle: number; /** Why here, in plain words. */ why: string; where: 'park' | 'lane' | 'boulevard' }

export interface LidPlaceInput {
  /** Parks and other open land. */
  open: readonly Polygon[];
  lanes: readonly { centreline: readonly Pt[] }[];
  /** Lot lines along a street with no house front or driveway on them, and how deep the boulevard is beside each (m). */
  flanks: readonly { a: Pt; b: Pt; outward: Pt; boulevard: number }[];
  /** Existing ground, where it is known: water runs to the lower places. */
  level?: (p: Pt) => number;
}

/** How many boulevard places are offered, and the shortest stretch worth offering (m). Display settings, not standards. */
const MOST_FLANKS = 6, LEAST_FLANK = 15;

/** Points spread over a polygon, its middle first. */
function pointsIn(p: Polygon): Pt[] {
  const c = centroid(p.outer), out = [c], inset = 0.7;
  p.outer.forEach((a, i) => { const b = p.outer[(i + 1) % p.outer.length]!; for (const q of [a, pt((a.x + b.x) / 2, (a.y + b.y) / 2)]) out.push(pt(c.x + (q.x - c.x) * inset, c.y + (q.y - c.y) * inset)); });
  return out;
}

const heading = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);

/** Places worth a look for LID: the low side of parks, the low end of lanes, and boulevards beside corner lots, where no driveway crosses. None has a size. */
export function lidPlaces(q: LidPlaceInput, inside: (p: Pt, poly: Polygon) => boolean): LidPlace[] {
  const low = (ps: readonly Pt[]) => (q.level ? ps.reduce((b, p) => { const z = q.level!(p), zb = q.level!(b); return !Number.isNaN(z) && (Number.isNaN(zb) || z < zb) ? p : b; }) : ps[0]!);
  const out: LidPlace[] = [];
  for (const p of q.open) {
    const pts = pointsIn(p).filter((x) => inside(x, p));
    if (!pts.length) continue;
    const at = low(pts), edge = p.outer.reduce((b, a, i) => { const c = p.outer[(i + 1) % p.outer.length]!, d = closestOnSegment(at, a, c).dist; return d < b.d ? { d, angle: heading(a, c) } : b; }, { d: Infinity, angle: 0 });
    out.push({ kind: 'bioretention', at, angle: edge.angle, where: 'park', why: q.level ? 'On the low side of open land.' : 'In open land.' });
  }
  for (const l of q.lanes) {
    const mids = l.centreline.slice(1).map((b, i) => ({ p: pt((l.centreline[i]!.x + b.x) / 2, (l.centreline[i]!.y + b.y) / 2), angle: heading(l.centreline[i]!, b) }));
    if (!mids.length) continue;
    const at = low(mids.map((m) => m.p));
    out.push({ kind: 'trench', at, angle: mids.find((m) => m.p === at)!.angle, where: 'lane', why: 'Under the lane, which takes the water from the backs of both rows.' });
  }
  const flanks = q.flanks.map((f) => ({ f, l: Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y), at: pt((f.a.x + f.b.x) / 2 + (f.outward.x * f.boulevard) / 2, (f.a.y + f.b.y) / 2 + (f.outward.y * f.boulevard) / 2) })).filter((x) => x.l >= LEAST_FLANK);
  const rank = (x: (typeof flanks)[number]) => { const z = q.level?.(x.at); return z === undefined || Number.isNaN(z) ? -x.l : z; };
  for (const x of flanks.sort((a, b) => rank(a) - rank(b)).slice(0, MOST_FLANKS)) out.push({ kind: 'bioretention', at: x.at, angle: heading(x.f.a, x.f.b), where: 'boulevard', why: 'In the boulevard beside a corner lot, where no driveway crosses.' });
  return out;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** LID read from a saved project: anything not understood is left out. */
export function sanitiseLid(raw: unknown): LidItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): LidItem[] => {
    const f = x as Partial<LidItem> | null;
    if (!f || typeof f.id !== 'string' || !LID_KINDS.includes(f.kind as LidKind)) return [];
    const at = f.at && Number.isFinite(f.at.x) && Number.isFinite(f.at.y) ? { at: { x: f.at.x, y: f.at.y } } : {};
    const dims = Object.fromEntries((['length', 'width', 'depth', 'area', 'volume'] as const).filter((k) => num(f[k])).map((k) => [k, f[k]]));
    return [{ id: f.id, kind: f.kind!, ...at, ...(Number.isFinite(f.angle) ? { angle: f.angle } : {}), ...dims, ...(num(f.voidRatio) && f.voidRatio <= 1 ? { voidRatio: f.voidRatio } : {}), ...(f.reuse === true ? { reuse: true } : {}) }];
  });
}
