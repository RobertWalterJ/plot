/**
 * What the person wants round a block of the programme (SPEC 25.1), read the same way on a sketch of streets and lanes and
 * on a finished plan. The streets are compared by it before any lot is cut, and the plan is checked by it afterwards, so
 * the two cannot mean different things.
 *
 * Nothing here is a standard. A wish is the person's own, and where the land does not allow it that is said, with figures.
 * Pure functions. The values in ROUND are drawing tolerances and reading steps.
 */
import { bounds, closestOnSegment, polygonArea, pt, type Polygon, type Pt } from '../geometry/index.ts';

/** lane: a rear lane runs along the block. rear: homes that face it across a street have their garages on a lane. open: no back yard against it. */
export const ROUND_WANTS = ['lane', 'rear', 'open'] as const;
export type RoundWant = (typeof ROUND_WANTS)[number];
export const sanitiseWants = (raw: unknown): RoundWant[] => ROUND_WANTS.filter((w) => Array.isArray(raw) && raw.includes(w));

/** How firm the person says a wish is: a requirement, a preference, or a question not settled yet. */
export const NEEDS = ['must', 'prefer', 'open'] as const;
export type Need = (typeof NEEDS)[number];
export const isNeed = (v: unknown): v is Need => (NEEDS as readonly unknown[]).includes(v);

export const ROUND = {
  /** Reading step along the outline, and how far off it land is read (m). */
  step: 2, off: 0.3,
  /** The widest street or space homes still face a block across (m). */
  across: 45,
  /** A lane beside a block runs along at least this much of it (m), as in laneNetwork.ts. */
  beside: 20,
  /** The end of a side left out, where a corner is rounded (m). */
  corner: 4,
  /** Two directions this alike are one (cosine), and how near an edge a point is on it (m). */
  alike: 0.9, touch: 0.1,
  /** A length or a share this small is only rounding (m, share). */
  least: 3, all: 0.95,
} as const;

/** What lies along the outline of a block (m). `rear`, `front` and `side` are the homes across a street: on a lane, with garages at the street, and with only a side to it. */
export interface Round { length: number; lane: number; street: number; rear: number; front: number; side: number; /** Land for lots right against it. */ land: number; /** Other blocks, land kept open and the site edge. */ other: number }

type Edge = [Pt, Pt];
const edgesOf = (ps: readonly Polygon[]): Edge[] => ps.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i): Edge => [a, r[(i + 1) % r.length]!])));
const inRing = (p: Pt, r: readonly Pt[]) => { let on = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i]!, b = r[j]!; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on; } return on; };
const inside = (p: Pt, ps: readonly { p: Polygon; b: ReturnType<typeof bounds> }[]) => ps.find(({ p: g, b }) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY && inRing(p, g.outer) && !g.holes.some((h) => inRing(p, h)))?.p;
const boxed = (ps: readonly Polygon[]) => ps.map((p) => ({ p, b: bounds(p.outer) }));

/** The nearest edge a ray meets. */
function meets(es: readonly Edge[], p: Pt, d: Pt): { t: number; e: Edge } | null {
  let best: { t: number; e: Edge } | null = null;
  for (const e of es) {
    const vx = e[1].x - e[0].x, vy = e[1].y - e[0].y, wx = e[0].x - p.x, wy = e[0].y - p.y, den = d.x * vy - d.y * vx;
    if (Math.abs(den) < 1e-12) continue;
    const t = (wx * vy - wy * vx) / den, s = (wx * d.y - wy * d.x) / den;
    if (t > 1e-6 && s >= -1e-9 && s <= 1 + 1e-9 && (!best || t < best.t)) best = { t, e };
  }
  return best;
}

export interface RoundInput {
  row: readonly Polygon[];
  /** Rear lanes: their land and the line each follows. */
  lanes: readonly { polygon: readonly Polygon[]; line: readonly Pt[] }[];
  /** Land for lots, before or after they are cut. */
  land: readonly Polygon[];
  /** The deepest a lot on a lane may be (m). */
  most: number;
}

/** What lies round a block. */
export function roundOf(block: Polygon, input: RoundInput): Round {
  const near = (ps: readonly Polygon[], by: number) => { const b = bounds(block.outer); return ps.filter((p) => { const c = bounds(p.outer); return c.minX < b.maxX + by && c.maxX > b.minX - by && c.minY < b.maxY + by && c.maxY > b.minY - by; }); };
  const reach = ROUND.across + input.most + 20, row = near(input.row, 1), land = near(input.land, reach), lanes = input.lanes.filter((l) => near(l.polygon, reach).length);
  const strips = lanes.flatMap((l) => [...l.polygon]), rowEdges = edgesOf(row), stripEdges = edgesOf(strips), R = boxed(row), L = boxed(strips), A = boxed(land);
  const out: Round = { length: 0, lane: 0, street: 0, rear: 0, front: 0, side: 0, land: 0, other: 0 };
  block.outer.forEach((a, i) => {
    const b = block.outer[(i + 1) % block.outer.length]!, l = Math.hypot(b.x - a.x, b.y - a.y), clear = l > 4 * ROUND.corner ? ROUND.corner : 0;
    if (l < 1e-6) return;
    const d = pt((b.x - a.x) / l, (b.y - a.y) / l), n = pt(d.y, -d.x), many = Math.max(1, Math.round((l - 2 * clear) / ROUND.step)), step = (l - 2 * clear) / many;
    for (let k = 0; k < many; k++) {
      const s = clear + (k + 0.5) * step, p = pt(a.x + d.x * s + n.x * ROUND.off, a.y + d.y * s + n.y * ROUND.off);
      out.length += step;
      if (inside(p, L)) { out.lane += step; continue; }
      if (!inside(p, R)) { if (inside(p, A)) out.land += step; else out.other += step; continue; }
      out.street += step;
      // Across the street to the homes on the far side, and in from there to what is behind them.
      const over = meets(rowEdges, p, n);
      if (!over || over.t > ROUND.across) continue;
      const q = pt(p.x + n.x * (over.t + ROUND.off), p.y + n.y * (over.t + ROUND.off));
      if (!inside(q, A)) continue;
      // Homes face the block where the street line lies across the way to it, and a lane runs along behind them.
      const back = meets(stripEdges, q, n), before = meets(rowEdges, q, n);
      const along = back && back.t <= input.most + ROUND.touch && (!before || back.t < before.t) && facing(back.e, d);
      if (along) { out.rear += step; continue; }
      // A lane that comes out here, or runs the way we look, serves homes on other streets: these have a side to the block.
      const ends = lanes.some((x) => x.line.slice(1).some((v, j) => { const u = x.line[j]!, m = Math.hypot(v.x - u.x, v.y - u.y); return m > 1 && Math.abs(((v.x - u.x) * n.x + (v.y - u.y) * n.y) / m) > ROUND.alike && closestOnSegment(q, u, v).dist < input.most + 20; }));
      out[ends ? 'side' : 'front'] += step;
    }
  });
  return out;
}
const facing = ([a, b]: Edge, d: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return Math.abs(((b.x - a.x) * d.x + (b.y - a.y) * d.y) / l) > ROUND.alike; };

export interface WantRead { want: RoundWant; met: boolean; /** How far it is met (0 to 1), for comparing ways. */ share: number; said: string }
const m = (v: number) => `${Math.round(v)} m`;
/** Whether each wish is met, in figures. */
export function readWants(wants: readonly RoundWant[], r: Round): WantRead[] {
  return wants.map((want): WantRead => {
    if (want === 'lane') return { want, met: r.lane >= ROUND.beside, share: Math.min(1, r.lane / ROUND.beside), said: r.lane >= ROUND.least ? `A lane runs along ${m(r.lane)} of its ${m(r.length)} outline.` : 'No lane runs along it.' };
    if (want === 'rear') {
      const homes = r.rear + r.front, share = homes > ROUND.least ? r.rear / homes : 0;
      return { want, met: share >= ROUND.all, share, said: homes <= ROUND.least ? 'No homes face it across a street.' : `Homes face it along ${m(homes)}, with garages on a lane along ${m(r.rear)} of that.` };
    }
    const share = r.length ? 1 - r.land / r.length : 1;
    return { want, met: r.land < ROUND.least, share, said: r.land < ROUND.least ? 'Only streets, lanes and other blocks touch it.' : `Lots or land for lots lie against ${m(r.land)} of its ${m(r.length)} outline.` };
  });
}

/** The parts of wishes met, over every block, to compare street layouts by: whole ones first. */
export function wantsWorth(blocks: readonly { polygon: Polygon; wants: readonly RoundWant[] }[], input: RoundInput): { met: number; share: number } {
  let met = 0, share = 0;
  for (const b of blocks) if (b.wants.length && polygonArea(b.polygon) > 0) for (const w of readWants(b.wants, roundOf(b.polygon, input))) { met += w.met ? 1 : 0; share += w.share; }
  return { met, share };
}
