/**
 * Rear lanes (SPEC section 7.5): a public lane down the middle of a block, joined to a street at both ends. Lots face the
 * streets on either side and back onto the lane, where their garages open. A block takes a lane only where both ends reach
 * a street near square and the lots left on each side are deep enough; otherwise it takes none and the result says why.
 *
 * The lane's width is the caller's (the road standards' lane class, or the person's own figure). The other limits are design
 * defaults (rulesets/plot-design-defaults/lanes.json). Pure functions.
 */
import laneDefaults from '../../rulesets/plot-design-defaults/lanes.json' with { type: 'json' };
import { bufferLine, closestOnSegment, difference, intersection, lineLength, offset, polygonArea, pt, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import { laneNetwork, laneValue, type LaneNetInput } from './laneNetwork.ts';
import { blockFaces, rayExit } from './midblock.ts';

export const LANE_DEFAULTS: LoadedRuleset = loadRuleset(laneDefaults);
export const laneLimit = (id: 'width' | 'lotDepth.min' | 'lotDepth.target' | 'lotDepth.max' | 'length.min' | 'maxSkew' | 'maxTurn'): number => resolve(LANE_DEFAULTS, `design.lane.${id}`).value;

export interface Lane {
  id: string;
  /** From street line to street line. */
  centreline: Pt[];
  polygon: Polygon[];
  /** Index of the block it was cut from. */
  block: number;
  width: number;
  /** The band to cut land with: the lane run a little into the streets at both ends. */
  band: Polygon[];
}

export type NoLane = 'one-street' | 'shallow' | 'deep' | 'end' | 'bent' | 'short' | 'split';

export const NO_LANE: Record<NoLane, string> = {
  'one-street': 'no streets on two opposite sides',
  shallow: 'too shallow for lots on both sides of a lane',
  deep: 'too deep for one lane',
  end: 'a lane would not reach a street at both ends',
  bent: 'too curved for a lane',
  short: 'too short for a lane',
  split: 'a lane would leave odd pieces',
};

export interface LaneInput {
  blocks: readonly Polygon[]; row: readonly Polygon[]; width: number;
  /** Placed blocks and parks lanes may run beside, and the least depth of a lot with its garage at the street. */
  fixed?: { land: readonly { polygon: Polygon; park: boolean }[]; streetDepth: number };
  /** Roads outside the site that homes face (siteEdges.ts). Lots there need a lane, and no lane opens onto one. */
  outside?: readonly Polygon[];
  /** Lanes open onto streets only, never onto another lane. */
  streetsOnly?: boolean;
  /** Blocks (by index) whose lanes are chosen for the land on both sides of them (laneNetwork.ts). */
  whole?: readonly number[];
  /** Rows run as deep as it takes to use the land (SPEC 27.A2). */
  reach?: boolean;
  /** The greatest lot depth the person fixed (m): no lane is laid for deeper lots. */
  deepest?: number;
}

/** Drawing and search settings (m), not standards: how near an edge lies to a street to count as on it, the step along a face, how far the lane's line may stand off the true middle, and the end of a face left out because the block's corner is rounded there. */
const TOUCH = 0.05, STEP = 4, STRAIGHTEN = 0.3, CORNER = 10;
/** A placed block this near is beside the land (m). A drawing tolerance. */
const BESIDE = 0.2;
/** The shortest stretch of a road outside that homes can face (m). A search setting. */
const FACE = 10;
/** The least depth of a lot with its garage at the street, against the depth asked for. A search setting. */
export const STREET_LOT = 0.85;
/** How nearly opposite two faces must run (cosine, about 25 degrees). A search setting. */
const OPPOSITE = 0.9;
/** The streets run side by side where the depth between them is within this share of its middle value, the evenest stretch tried first. Search settings. */
const EVEN = [0.01, 0.05];

const onRow = (p: Pt, row: readonly Polygon[]) => row.some((g) => [g.outer, ...g.holes].some((r) => r.some((a, i) => closestOnSegment(p, a, r[(i + 1) % r.length]!).dist < TOUCH)));
const dirOf = (a: Pt, b: Pt): Pt => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return pt((b.x - a.x) / l, (b.y - a.y) / l); };
const degrees = (a: Pt, b: Pt) => (Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y))) * 180) / Math.PI;

/** Points every STEP along a face, with the direction there. */
function stations(face: readonly Pt[]): { at: Pt; dir: Pt }[] {
  const out: { at: Pt; dir: Pt }[] = [];
  const total = lineLength(face), clear = total > 4 * CORNER ? CORNER : 0;
  let next = clear + STEP / 2, run = 0;
  for (let i = 1; i < face.length; i++) {
    const a = face[i - 1]!, b = face[i]!, l = Math.hypot(b.x - a.x, b.y - a.y), dir = dirOf(a, b);
    for (; next <= run + l && next <= total - clear; next += STEP) out.push({ at: pt(a.x + dir.x * (next - run), a.y + dir.y * (next - run)), dir });
    run += l;
  }
  return out;
}

/** Fewest points that keep the line within `tol` of itself. */
function simplify(ps: readonly Pt[], tol: number): Pt[] {
  if (ps.length < 3) return [...ps];
  const a = ps[0]!, b = ps[ps.length - 1]!;
  let far = 0, at = 0;
  for (let i = 1; i < ps.length - 1; i++) { const d = closestOnSegment(ps[i]!, a, b).dist; if (d > far) { far = d; at = i; } }
  return far <= tol ? [a, b] : [...simplify(ps.slice(0, at + 1), tol).slice(0, -1), ...simplify(ps.slice(at), tol)];
}

/** The longest stretch of a list that passes a test. */
function longestRun<T>(list: readonly T[], ok: (x: T) => boolean): T[] {
  let best: T[] = [], cur: T[] = [];
  for (const x of list) { cur = ok(x) ? [...cur, x] : []; if (cur.length > best.length) best = cur; }
  return best;
}

type Through = { centreline: Pt[]; strip: Polygon; band: Polygon[]; sides: Polygon[] };
/** A lane along the middle points given, run on to the streets at both ends. */
function through(block: Polygon, row: readonly Polygon[], width: number, line: readonly { at: Pt; gap: number }[], most: number): Through | NoLane {
  const gaps = line.map((l) => l.gap), square = Math.cos((laneLimit('maxSkew') * Math.PI) / 180);
  if (Math.min(...gaps) < 2 * laneLimit('lotDepth.min') + width) return 'shallow';
  if (Math.max(...gaps) > 2 * most + width) return 'deep';
  const mid = simplify(line.map((l) => l.at), STRAIGHTEN), n = mid.length;
  if (degrees(dirOf(mid[0]!, mid[1]!), dirOf(mid[n - 2]!, mid[n - 1]!)) > laneLimit('maxTurn')) return 'bent';
  const [s, e] = [[mid[1]!, mid[0]!], [mid[n - 2]!, mid[n - 1]!]].map(([a, b]) => {
    const d = dirOf(a!, b!), hit = rayExit(block, b!, d);
    if (!hit || Math.abs(d.x * hit.edge.y - d.y * hit.edge.x) < square) return null;
    const at = pt(b!.x + d.x * hit.t, b!.y + d.y * hit.t), across = pt(hit.edge.x * (width / 2), hit.edge.y * (width / 2));
    // The whole mouth of the lane opens on the street, not only its middle.
    return [at, pt(at.x + across.x, at.y + across.y), pt(at.x - across.x, at.y - across.y)].every((p) => onRow(p, row)) ? { at, d } : null;
  });
  if (!s || !e) return 'end';
  const centreline = [s.at, ...mid.slice(1, -1), e.at];
  // A lane runs the long way of its block.
  if (lineLength(centreline) < Math.max(laneLimit('length.min'), gaps[gaps.length >> 1]!)) return 'short';
  // Cut with the band run past the street lines: the lane's own ends lie on them, and rounding there would leave a hair joining the two sides.
  const band = bufferLine([pt(s.at.x + s.d.x * width, s.at.y + s.d.y * width), ...mid.slice(1, -1), pt(e.at.x + e.d.x * width, e.at.y + e.d.y * width)], width / 2), strip = intersection([block], band);
  const sides = difference([block], band).filter((p) => polygonArea(p) > 1e-6);
  return strip.length === 1 && sides.length === 2 ? { centreline, strip: strip[0]!, band, sides } : 'split';
}

/** The lane down one block and the land left on each side, or why there is none. */
export function laneThrough(block: Polygon, row: readonly Polygon[], width: number, most = laneLimit('lotDepth.max')): Through | NoLane {
  if (block.holes.length) return 'one-street';
  const faces = blockFaces(block).filter((f) => { const s = stations(f); return s.length > 1 && s.filter((x) => onRow(x.at, row)).length > s.length / 2; }).sort((a, b) => lineLength(b) - lineLength(a));
  const reasons: NoLane[] = [];
  // The longest street face with another street opposite it leads.
  for (const face of faces) {
    const line: { at: Pt; gap: number }[] = [];
    for (const { at, dir } of stations(face)) {
      // The block's ring runs counter-clockwise, so the block is on the left.
      const n = pt(-dir.y, dir.x), hit = rayExit(block, pt(at.x + n.x * 1e-3, at.y + n.y * 1e-3), n);
      if (!hit || Math.abs(dir.x * hit.edge.x + dir.y * hit.edge.y) < OPPOSITE) continue;
      if (!onRow(pt(at.x + n.x * (hit.t + 1e-3), at.y + n.y * (hit.t + 1e-3)), row)) continue;
      line.push({ at: pt(at.x + (n.x * hit.t) / 2, at.y + (n.y * hit.t) / 2), gap: hit.t });
    }
    if (line.length < 2 || line.length < stations(face).length / 2) { reasons.push('one-street'); continue; }
    // The body of the block, where its two streets run side by side, sets the line; a flared or rounded end is left to the
    // run on to the street. Where that finds no way out, the whole face is tried.
    const mean = [...line].map((l) => l.gap).sort((x, y) => x - y)[line.length >> 1]!, evens = EVEN.map((share) => longestRun(line, (l) => Math.abs(l.gap - mean) <= mean * share)).filter((e) => e.length > Math.max(2, line.length / 3) && e.length < line.length);
    for (const run of [...evens, line]) {
      const r = through(block, row, width, run, most);
      if (typeof r !== 'string') return r;
      reasons.push(r);
    }
  }
  // The reason nearest to working is the most use to the person.
  return (['end', 'split', 'bent', 'shallow', 'deep', 'short'] as const).find((r) => reasons.includes(r)) ?? 'one-street';
}

/** The roads outside that run along a block, not only past its corner. */
const besideOf = (b: Polygon, outside: readonly Polygon[] = []) => outside.filter((f) => totalArea(intersection(offset([f], BESIDE), [b])) > BESIDE * FACE);
const netInput = (block: Polygon, row: readonly Polygon[], width: number, fixed: LaneNetInput['fixed'], streetDepth: number, outside: readonly Polygon[] = [], streetsOnly = false, whole = false, reach = false, deepest = Infinity): LaneNetInput => ({ block, row, width, fixed, ...(streetsOnly ? { streetsOnly } : {}), ...(whole ? { whole } : {}), ...(reach ? { reach } : {}), ...(outside.length ? { outside } : {}), depth: { least: laneLimit('lotDepth.min'), target: Math.min(deepest, laneLimit('lotDepth.target')), most: Math.min(deepest, laneLimit('lotDepth.max')), street: streetDepth }, length: laneLimit('length.min'), skew: laneLimit('maxSkew') });
/** How well streets and rear lanes work together (m2 of lot land, lots on a lane counting for more): each street block with the best lanes it can take. Street layouts are compared by it; `known` keeps what was read for the next one. */
export function laneLand({ blocks, row, width, fixed, outside, streetsOnly }: LaneInput, known = new Map<string, number>()): number {
  return blocks.reduce((sum, b) => {
    // Layouts share many blocks, so each is read once.
    const key = b.outer.map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`).sort().join(' ');
    if (!known.has(key)) known.set(key, laneValue(netInput(b, row, width, fixed?.land.filter((f) => totalArea(intersection(offset([f.polygon], BESIDE), [b])) > BESIDE * width) ?? [], fixed?.streetDepth ?? laneLimit('lotDepth.min'), besideOf(b, outside), streetsOnly)));
    return sum + known.get(key)!;
  }, 0);
}

/** Whether a rear lane would run beside a placed block, once the lanes are laid. */
export function laneBeside(input: LaneInput, land: Polygon): boolean {
  const near = offset([land], BESIDE);
  return insertLanes({ ...input, blocks: input.blocks.filter((b) => totalArea(intersection(near, [b])) > BESIDE * input.width) }).lanes.some((l) => totalArea(intersection(near, l.polygon)) > BESIDE * input.width);
}

/**
 * A lane in every block that can take one, between two rows of lots that both back onto it, or beside a placed block (laneNetwork.ts): a lane along the edge of
 * the site would be a road with homes on one side only, so a single row there keeps its garages at the street. Blocks without one come with the reason. */
export function insertLanes({ blocks, row, width, fixed, outside, streetsOnly, whole, reach, deepest }: LaneInput): { lanes: Lane[]; none: { block: number; reason: NoLane }[] } {
  const lanes: Lane[] = [], none: { block: number; reason: NoLane }[] = [];
  blocks.forEach((b, block) => {
    const by = fixed?.land.filter((f) => totalArea(intersection(offset([f.polygon], BESIDE), [b])) > BESIDE * width) ?? [];
    const out = besideOf(b, outside);
    if (by.length || out.length) {
      const net = laneNetwork(netInput(b, row, width, by, fixed?.streetDepth ?? laneLimit('lotDepth.min'), out, streetsOnly, whole?.includes(block), reach, deepest));
      for (const l of net) lanes.push({ id: `LN${lanes.length + 1}`, centreline: l.centreline, polygon: [l.strip], block, width, band: l.band });
      if (net.length) return;
    }
    const r = laneThrough(b, row, width, reach ? Infinity : deepest === undefined ? undefined : Math.min(deepest, laneLimit('lotDepth.max')));
    if (typeof r === 'string') none.push({ block, reason: r });
    else lanes.push({ id: `LN${lanes.length + 1}`, centreline: r.centreline, polygon: [r.strip], block, width, band: r.band });
  });
  return { lanes, none };
}

/** How far past its own end a lane cuts (m): ten steps of the coordinate grid, enough to part the land on either side of it and still rounding to the land check. */
const LANE_END = 1e-5;
/**
 * What lanes cut out of the land for lots. A band runs a lane's width past each end so that the ends cut clean. Where a lane meets
 * another at a slant, a corner of that reaches over the far side of the other and would shave the block there, so a band cuts only
 * where its own lane is, and a hair beyond.
 */
export const laneCuts = (lanes: readonly { polygon: readonly Polygon[]; band: readonly Polygon[] }[]): Polygon[] => lanes.flatMap((l) => intersection(l.band, offset(l.polygon, LANE_END)));
