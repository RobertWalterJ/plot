/**
 * The planting of a park (SPEC Phase 17): groups round the edge with views between them, evergreens on the north and west,
 * large shade trees to the south, low berms along the main street, and an open middle for what the park will hold.
 * Program, paths and fields come with the park types; this keeps the ground they need clear. Pure functions.
 */
import { bounds, centroid, difference, offset, pointInPolygon, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { frontOf, nearest, type BesideStreet } from './mainStreet.ts';
import { bedFor, bermAt, plantGroups, plantParams, shrubsIn, type Berm, type GroupPlace, type Plant, type PlantParams } from './plantGroups.ts';

export interface ParkPlanting { trees: Plant[]; beds: Polygon[]; shrubs: Pt[]; berms: Berm[] }

/** Drawing choices: how deep the planted edge is, as a share of the park's width and at most (m), and trunks off the park's own line (m). */
const RIM_SHARE = 0.22, RIM_MOST = 16, OFF_LINE = 2;

/** How deep the planted edge of a park is (m). */
const rimOf = (park: Polygon) => { const b = bounds(park.outer); return Math.max(OFF_LINE + 1, Math.min(RIM_MOST, Math.min(Math.sqrt(polygonArea(park)), b.maxX - b.minX, b.maxY - b.minY) * RIM_SHARE)); };
/** The open middle of a park: what is inside its planted edge. */
export const openMiddle = (park: Polygon): Polygon[] => offset([park], -rimOf(park));

export function plantPark(input: { park: Polygon; streets: readonly BesideStreet[]; params?: PlantParams; /** Ground to leave open: paths, play and fields. */ keep?: readonly Polygon[] }): ParkPlanting {
  const { park, streets, params: p = plantParams(), keep = [] } = input, area = difference(offset([park], -OFF_LINE), keep), o = park.outer, b = bounds(o), c0 = centroid(o);
  const sides = o.map((a, i) => ({ a, b: o[(i + 1) % o.length]! })).filter((s) => Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y) > 0.5);
  const roadOf = (q: Pt) => streets.find((r) => nearest(q, r.points) < r.width / 2 + 1.5), sided = sides.map((s) => ({ ...s, road: roadOf(pt((s.a.x + s.b.x) / 2, (s.a.y + s.b.y) / 2)) }));
  const corners = sided.flatMap((s, i) => (s.road && sided[(i + 1) % sided.length]!.road && sided[(i + 1) % sided.length]!.road !== s.road ? [s.b] : []));
  // The width of the park, as the square of the same area, sets how deep the planted edge is.
  const across = Math.min(Math.sqrt(polygonArea(park)), b.maxX - b.minX, b.maxY - b.minY), rim = rimOf(park);

  const main = [...streets].sort((x, y) => y.width - x.width)[0], berms: Berm[] = [], long = 3 * p['gap.least'];
  if (main) {
    const f = frontOf(park, main.points, main.points[0]!), room = difference(offset([park], -1), keep);
    for (let i = 0, k = Math.floor(f.length / long); i < k; i++) {
      const at = ((i + 0.5) * f.length) / k, deep = p['berm.height'] * p['berm.slope'] + 2.5 + (i % 2) * 2, side = pointInPolygon(pt(f.a.x + f.u.x * at + f.n.x, f.a.y + f.u.y * at + f.n.y), park) ? 1 : -1;
      const m = bermAt(pt(f.a.x + f.u.x * at + f.n.x * deep * side, f.a.y + f.u.y * at + f.n.y * deep * side), f.u, room, p, i % 2 ? 1 : -1);
      if (m) berms.push(m);
    }
  }

  const place = (c: Pt): GroupPlace | null => {
    const s = sided.reduce((x, y) => (nearest(c, [y.a, y.b]) < nearest(c, [x.a, x.b]) ? y : x)), d = nearest(c, [s.a, s.b]);
    if (d > rim || corners.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < p['corner.clear'])) return null;
    const angle = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x), cold = c.y - c0.y > c.x - c0.x;
    if (corners.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < 1.5 * p['gap.least'])) return { rank: 0, main: 'small', second: 'large', angle };
    // Evergreens stay off the street sides, so the park can be seen into.
    if (!s.road && cold) return { rank: 1, main: 'evergreen', second: 'large', angle };
    return s.road ? { rank: 2, main: 'large', second: 'small', angle, most: 5 } : { rank: 2, main: 'large', second: 'medium', angle };
  };
  const allowed = (c: Pt) => corners.every((q) => Math.hypot(q.x - c.x, q.y - c.y) >= p['corner.clear']);
  const small = across < 4 * p['gap.least'];
  const groups = plantGroups({ area, trees: [], place, allowed, between: (small ? 1.4 : 2.2) * p['gap.least'], step: small ? 1 : 3, params: p });
  const beds = groups.flatMap((t) => bedFor(t, p, [park], [...keep]));
  return { trees: groups.flat(), beds, shrubs: shrubsIn(beds, groups.flat(), p, 0.45), berms };
}
