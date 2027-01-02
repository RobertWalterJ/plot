/**
 * What a lot of each kind wants to be, and how far a set of lots is from it (SPEC 27.A2 to A4).
 *
 * A kind of home has a least depth, where the house and its setbacks no longer fit, and a preferred depth. There is a greatest
 * depth only where a person or a rule fixes one. A lot under its preferred size counts the same as one over it by the same share.
 */

export interface DepthRecord { /** The least depth a house and its setbacks need (m): a hard limit. */ least: number; preferred: number; /** Only where a person or a rule fixes one. */ most?: number }

/** The least depth (m) a house and its front and rear setbacks fit in. */
export const leastDepth = (front: number, house: number, rear: number): number => front + house + rear;

export interface Shared { /** The depth of each row (m), in the order given. */ depths: number[]; /** Depth no row may take, where every one of them has a greatest depth (m). */ over: number }
/**
 * Rows between two streets share the depth between them so that each is the same share over or under its preferred depth. A row that
 * reaches its least or its greatest depth stays there and the others share the rest. Null where the rows do not fit at their least.
 *
 * With nothing at its limit this is the arrangement with the least total of (depth - preferred)^2 / preferred.
 */
export function shareDepth(total: number, rows: readonly DepthRecord[]): Shared | null {
  if (!rows.length || rows.some((r) => !(r.preferred > 0) || (r.most ?? Infinity) < r.least) || rows.reduce((n, r) => n + r.least, 0) > total + 1e-9) return null;
  const at = (k: number) => rows.map((r) => Math.min(r.most ?? Infinity, Math.max(r.least, k * r.preferred))), sum = (k: number) => at(k).reduce((n, d) => n + d, 0);
  // The total grows with the share, in straight pieces between the shares at which a row meets a limit.
  const turns = [...new Set([0, ...rows.flatMap((r) => [r.least / r.preferred, ...(r.most === undefined ? [] : [r.most / r.preferred])])])].sort((a, b) => a - b), i = turns.findIndex((k) => sum(k) >= total - 1e-9);
  if (i < 0) {
    const last = turns[turns.length - 1]!, free = rows.filter((r) => r.most === undefined).reduce((n, r) => n + r.preferred, 0), left = total - sum(last);
    return free > 0 ? { depths: at(last + left / free), over: 0 } : { depths: at(last), over: left };
  }
  if (!i) return { depths: at(turns[0]!), over: 0 };
  const a = turns[i - 1]!, b = turns[i]!, sa = sum(a), sb = sum(b);
  return { depths: at(sb - sa < 1e-12 ? b : a + ((b - a) * (total - sa)) / (sb - sa)), over: 0 };
}

export interface Sized { area: number; /** What a lot of its kind wants to be (m2). */ wanted: number; /** Its land that lies behind a neighbour and not behind its own street front (m2): the arm of an L. */ aside?: number; /** The land it is short of a plain rectangle by (m2), but for a pie on a turning circle. */ wedge?: number }
/** How far one lot is from the size it wants (m2): the square of its share over or under, times that size. */
export const sizeCost = (l: Sized): number => ((l.area - l.wanted) ** 2) / l.wanted;
export interface Spread { cost: number; /** The largest share over or under among the lots. */ worst: number }
/** Land behind a neighbour counts one for one with the size cost: a plain deeper yard is preferred to an L (SPEC 27.A3). A design setting. */
const ASIDE = 1;
/** The land a lot is short of a plain rectangle by counts as much as its size does (SPEC 27.I). */
const SHAPE = 1;
export const spreadOf = (lots: readonly Sized[]): Spread => ({ cost: lots.reduce((n, l) => n + sizeCost(l) + ASIDE * (l.aside ?? 0) + SHAPE * (l.wedge ?? 0), 0), worst: Math.max(0, ...lots.map((l) => Math.abs(l.area / l.wanted - 1))) });

/** Differences under this (m2 of cost) are rounding between outlines. */
const SAME = 0.5;
/**
 * Whether the lots a change touches come out nearer the size they want. Give it only those lots: a lot the change leaves alone says
 * nothing about it. The total decides, and where it is the same, the worst lot.
 */
export function nearer(after: readonly Sized[], before: readonly Sized[]): boolean {
  const a = spreadOf(after), b = spreadOf(before); return a.cost < b.cost - SAME || (Math.abs(a.cost - b.cost) <= SAME && a.worst < b.worst - 1e-3);
}

/**
 * The most the cost of a lot and the lots beside it could fall (m2) if their land were shared out in proportion, or if the lot
 * were cut into as many as its size allows and then shared. Nothing that moves only their lines can gain more in size.
 */
export function mostGain(lot: Sized, beside: readonly Sized[]): number {
  const all = [lot, ...beside], land = all.reduce((n, l) => n + l.area, 0), wanted = all.reduce((n, l) => n + l.wanted, 0), cost = all.reduce((n, l) => n + sizeCost(l), 0);
  const shared = (more: number) => (land - wanted - more * lot.wanted) ** 2 / (wanted + more * lot.wanted);
  // Shared as it stands, the lot gives land only where it is further over than the group is.
  let best = lot.area / lot.wanted > land / wanted + 1e-9 ? shared(0) : cost; for (let k = 1; k < Math.floor(lot.area / lot.wanted + 1e-9); k++) best = Math.min(best, shared(k));
  return Math.max(0, cost - best);
}
