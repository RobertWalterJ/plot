/**
 * Can a truck turn from one street to another, or go round a turning circle, without backing up? (SPEC 6.4)
 *
 * The truck turns at full lock about one point on the line of its rear wheels: its inner rear side runs on a circle of
 * L / tan(steer) - width / 2, and its outer front corner on the larger circle through that corner. It may use the whole
 * pavement of both streets. The width of a truck is not the width of a fire route. Pure functions.
 */
export interface Truck { length: number; width: number; /** Degrees. */ steer: number; /** Between the front and rear wheels, and from the front wheels to the front of the truck (m). */ wheelbase: number; front: number }

/** The circles of the inner rear side and outer front corner, at full lock or turning `wider` than that by so many metres. */
export function truckCircle(t: Truck, wider = 0): { inner: number; outer: number } {
  const r = t.wheelbase / Math.tan((t.steer * Math.PI) / 180) + wider;
  return { inner: Math.max(0, r - t.width / 2), outer: Math.hypot(r + t.width / 2, t.wheelbase + t.front) };
}

/** Room to spare going round a turning circle of this curb radius (m); below zero the truck has to back up. */
export const roomInCircle = (t: Truck, curbRadius: number): number => curbRadius - truckCircle(t).outer;

/** How much wider than full lock a turn is tried, and in what steps (m): a search setting. */
const WIDER = 30, STEP = 0.25;
/**
 * Room to spare at a corner (m): how far the inner rear side clears the curb when the outer front corner just clears the
 * far curbs, at the best radius of turn. `angle` is between the two streets (degrees), `radius` that of the curb at the corner.
 */
export function roomAtCorner(t: Truck, from: number, to: number, angle: number, radius: number): number {
  const a = (Math.min(179, Math.max(1, angle)) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  let best = -Infinity;
  for (let w = 0; w <= WIDER; w += STEP) {
    const { inner, outer } = truckCircle(t, w);
    // The middle of the turn has to stand at least this far past the middle of the curb's own arc, square to each street.
    const u = outer - from - radius, v = outer - to - radius;
    const off = u <= 0 && v <= 0 ? 0 : u > 0 && -u * cos >= v ? u : v > 0 && -v * cos >= u ? v : Math.hypot(u, (v + u * cos) / sin);
    best = Math.max(best, inner - radius - off);
  }
  return best;
}
