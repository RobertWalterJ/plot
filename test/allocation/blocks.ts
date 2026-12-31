/** Test blocks with a street on every side and nothing else on the site, so that only the block's own layout is in question. Invented land. (0,0) is the south-west corner of the block. */
import type { Pt } from '../../src/geometry/index.ts';
import { applyPattern } from '../../src/app/pattern.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { blocksWithProgram, freshDoc, makeRoot, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { frameFor } from '../../src/app/framed.ts';
import { layoutRequest } from '../../src/app/subdivide.ts';

type Pair = readonly [number, number];
export interface Case { id: string; ring: readonly Pair[]; planned?: { id: string; use: string; ring: readonly Pair[]; /** Plot's own block, whose outline may change. */ loose?: true }[]; lanes?: true; streets?: { id: string; pts: readonly Pair[]; /** Plot may move it. */ free?: true }[] }
export const box = (x0: number, y0: number, x1: number, y1: number): Pair[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const P = (a: readonly Pair[]): Pt[] => a.map(([x, y]) => ({ x, y })), ROW = 16.5, CLASS = 'minor-local';

export function blockDoc(c: Case): Doc {
  const n = c.ring.length, mid = [c.ring.reduce((s, p) => s + p[0], 0) / n, c.ring.reduce((s, p) => s + p[1], 0) / n] as const;
  // The block's outline pushed out by a distance: by a street's width it is the site, by half of one the centrelines.
  const out = (by: number): Pt[] => {
    const lines = c.ring.map((a, i) => { const b = c.ring[(i + 1) % n]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as const, s = (a[0] - mid[0]) * d[1] - (a[1] - mid[1]) * d[0] < 0 ? -1 : 1; return { p: [a[0] + s * d[1] * by, a[1] - s * d[0] * by] as const, d }; });
    return lines.map((l1, i) => { const l0 = lines[(i + n - 1) % n]!, den = l0.d[0] * l1.d[1] - l0.d[1] * l1.d[0], t = ((l1.p[0] - l0.p[0]) * l1.d[1] - (l1.p[1] - l0.p[1]) * l1.d[0]) / den; return { x: l0.p[0] + l0.d[0] * t, y: l0.p[1] + l0.d[1] * t }; });
  };
  const boundary = out(ROW), centre = out(ROW / 2), d: Doc = { ...freshDoc(), mode: 'subdivision', boundary, engineeringId: 'toronto-dips/local-streets', streets: [], zones: makeRoot(boundary, 'subdivision'), accessPoints: [] }, p = { ...d, ...applyPattern(d, findPattern('curvilinear')!) };
  const doc = { ...p, principles: { ...p.principles, layout: { ...p.principles.layout, style: 'hierarchy' }, lanes: { ...p.principles.lanes, on: !!c.lanes } },
    streets: [...centre.map((a, i) => ({ id: `s${i}`, points: [a, centre[(i + 1) % n]!], roadClass: CLASS, keep: true })), ...(c.streets ?? []).map((s) => ({ id: s.id, points: P(s.pts), roadClass: CLASS, keep: !s.free }))],
    planned: (c.planned ?? []).map((b) => ({ id: b.id, item: b.id, use: b.use, ring: P(b.ring), ...(b.loose ? {} : { keep: true }) })), brief: (c.planned ?? []).map((b) => ({ id: b.id, use: b.use, count: 1, area: null })) } as unknown as Doc;
  const frame = frameFor(doc), m = migrateDoc({ ...doc, ...(frame ? { frame } : {}) }); return { ...m, zones: blocksWithProgram(m.zones, m.boundary, layoutRequest(m).roads.blocks) };
}

const PARK = (ring: readonly Pair[]) => ({ id: 'p', use: 'park', ring }), PARCEL = (ring: readonly Pair[]) => ({ id: 'm', use: 'condo_townhouse', ring, loose: true as const });
/** The blocks the allocation of land is tested on. */
export const BLOCKS = {
  /** Two streets may move and nothing else is the matter: a control. */
  control: { id: 'control', ring: box(0, 0, 200, 64) },
  /** A fixed park 1.5 m short of its street. */
  park: { id: 'park', ring: box(0, 0, 200, 144.5), planned: [PARK(box(70, 66, 130, 106))], streets: [{ id: 'mid', pts: [[-8.25, 56.25], [208.25, 56.25]], free: true }] },
  /** A development parcel that leaves a strip behind it. */
  parcel: { id: 'parcel', ring: box(0, 0, 210, 90), planned: [PARCEL(box(80, 20, 130, 90))] },
  /** A deep block that is not square, with a park, a parcel and rear lanes. */
  uneven: { id: 'uneven', ring: [[0, 0], [210, 0], [210, 126], [0, 112]], lanes: true, planned: [PARK([[24, 66], [92, 66], [92, 118.1333], [24, 113.6]]), PARCEL([[132, 74], [186, 74], [186, 124.4], [132, 120.8]])] },
  uneven2: { id: 'uneven2', ring: [[0, 0], [218, 0], [218, 122], [0, 115]], lanes: true, planned: [PARK([[32, 64], [99, 64], [99, 118.1789], [32, 116.0275]]), PARCEL([[139, 72], [194, 72], [194, 121.2294], [139, 119.4633]])] },
  /** A park in the middle of a block, 20 m from both streets. */
  parkMid: { id: 'parkMid', ring: box(0, 0, 200, 90), planned: [PARK(box(75, 20, 125, 70))] },
  /** Land trapped between a fixed park and a rear lane. */
  bend: { id: 'bend', ring: [[0, 0], [130, 0], [240, 30], [240, 150], [0, 118]], lanes: true, planned: [PARK([[96, 72], [160, 72], [160, 139.33], [96, 130.8]]), PARCEL([[10, 20], [64, 20], [64, 68.6], [10, 68.6]])] },
  /** Land trapped between a fixed pond and a rear lane. */
  pond: { id: 'pond', ring: [[0, 0], [210, 0], [210, 126], [0, 112]], lanes: true, planned: [PARK([[24, 66], [92, 66], [92, 118.1333], [24, 113.6]]), PARCEL([[132, 74], [186, 74], [186, 124.4], [132, 120.8]]), { id: 'w', use: 'stormwater', ring: box(112, 0, 146, 30) }] },
  /** A parcel near the end of a block. The first layout gives it the land out to the corner, where few lots would fit. */
  corner: { id: 'corner', ring: [[0, 0], [204, 0], [204, 90], [0, 86]], lanes: true, planned: [PARK([[40, 46], [100, 46], [100, 87.9608], [40, 86.7843]]), PARCEL([[112, 46], [176, 46], [176, 89.451], [112, 88.1961]])] },
} satisfies Record<string, Case>;
