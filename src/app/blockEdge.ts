/**
 * Land left beside a fixed block (SPEC 25.4). Rows of lots are laid from the streets, so a strip can be left between a row
 * and a block that may not move. Here the land is cut again with both in mind: a row runs from its street back to the
 * block's edge, or is turned to face another street the land meets, for each type of home the plan uses. Every division
 * is measured by the plan's own rules, and none is offered with a lot that falls short. Where none fits, that is said
 * with the sizes that show why. Nothing here changes the plan, moves a block or gives land a use.
 */
import { bounds, bufferLine, closestOnSegment, difference, intersection, offset, polygon, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { editable } from '../generators/lots/hand.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { Doc } from './docmodel.ts';
import { ccw, stitch } from '../generators/lots/edit.ts';
import { cellsOfPlan, editLots, type PieceRef } from './lotEdits.ts';
import { previewLots } from './lotPreview.ts';
import { planRow, type RowPlan } from './lotRows.ts';
import { DEFAULTS } from './defaults.ts';
import type { FabricResult } from './subdivide.ts';

/** Drawing tolerances and search limits, not standards: how near two pieces stand to touch (m), the shortest edge shared with the block that counts (m), the smallest piece looked at (m2), and the most of the plan's pieces tried. */
const TOUCH = 0.3, EDGE = 8, LEAST = 150, MOST = 12;
/** Room for a corner or a slant in a lot's depth (share), how much wider than usual a lot may be, and the shallowest lots of the plan passed over when its least depth is read (share). */
const ROOM = 1.1, WIDE = 1.6, TENTH = 0.1;

type Sub = { fabric: FabricResult; roads: RoadResult };
export interface EdgeRow { plan: RowPlan; typology: string; /** Facing the street its lots face now, or another the land meets. */ turned: boolean; /** Homes on the land before and after. */ was: number; now: number; of: PieceRef[] }
export interface EdgeLand {
  piece: number; polygon: Polygon; area: number;
  /** The fixed block beside it. */
  block: string;
  /** The widest circle that fits, across the strip (m). */
  across: number;
  /** From the street the lots in front of it face, through the strip, to the block (m); null where no lot stands in front. */
  deep: number | null;
  /** The lots in front of it. */
  lots: string[];
  /** The strip meets a street of its own, or only a lane. */
  street: boolean; lane: boolean;
  /** The best division found, or null. */
  row: EdgeRow | null;
  tried: number;
  /** The least depth the plan's own lots have (m); null where it has none to go by. */
  least: number | null;
}

const near = (a: Polygon, b: Polygon) => { const p = bounds(a.outer), q = bounds(b.outer); return p.minX <= q.maxX + 1 && p.maxX >= q.minX - 1 && p.minY <= q.maxY + 1 && p.maxY >= q.minY - 1; };
/** Length of the edge two pieces share (m). */
function shared(a: Polygon, bs: readonly Polygon[]): number {
  const close = bs.filter((b) => near(a, b)); if (!close.length) return 0;
  return a.outer.reduce((s, p, i) => { const q = a.outer[(i + 1) % a.outer.length]!, l = Math.hypot(q.x - p.x, q.y - p.y); return l < 0.05 ? s : s + totalArea(intersection(bufferLine([p, q], TOUCH), close)) / TOUCH; }, 0);
}
function acrossOf(p: Polygon): number { let lo = 0, hi = 120; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (offset([p], -m / 2).length) lo = m; else hi = m; } return lo; }
const toLine = (p: Pt, lines: readonly (readonly [Pt, Pt])[]) => Math.min(Infinity, ...lines.map(([a, b]) => closestOnSegment(p, a, b).dist));

/** The sides of a piece of land that lie on a street, one list for each way they face. */
function streetSides(land: Polygon, row: readonly Polygon[]): [Pt, Pt][][] {
  const edges = row.flatMap((r) => [r.outer, ...r.holes].flatMap((h) => h.map((p, i): [Pt, Pt] => [p, h[(i + 1) % h.length]!]))), o = land.outer, out: { t: number; of: [Pt, Pt][] }[] = [];
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1 || toLine({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, edges) > TOUCH) return;
    const t = Math.atan2(b.y - a.y, b.x - a.x), one = out.find((x) => Math.abs(Math.atan2(Math.sin(x.t - t), Math.cos(x.t - t))) < Math.PI / 9);
    if (one) one.of.push([a, b]); else out.push({ t, of: [[a, b]] });
  });
  return out.map((x) => x.of);
}

/** The parts of a piece past each long side of the block: a piece that goes round a corner of it has one along each side. */
function arms(piece: Polygon, block: readonly Pt[]): { land: Ring; rest: Ring[] }[] {
  const o = ccw([...block]), far = 1000, out: { land: Ring; rest: Ring[] }[] = [];
  o.forEach((a, i) => {
    const b = o[(i + 1) % o.length]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (l < EDGE) return;
    const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, n = { x: u.y, y: -u.x }, q = (x: number, y: number) => ({ x: a.x + u.x * x + n.x * y, y: a.y + u.y * x + n.y * y });
    const side = polygon([q(-far, 0), q(far, 0), q(far, far), q(-far, far)]), parts = intersection([piece], [side]).filter((p) => polygonArea(p) > 1);
    for (const p of parts) {
      if (p.holes.length || polygonArea(p) < LEAST || shared(p, [polygon([...block])]) < EDGE) continue;
      const rest = difference([piece], [p]).filter((r) => polygonArea(r) > 1);
      if (rest.length && !rest.some((r) => r.holes.length)) out.push({ land: p.outer, rest: rest.map((r) => r.outer) });
    }
  });
  return out;
}

/** Every piece of undecided land beside a fixed block, the most land first, with the best division that meets every rule. */
export function edgeLand(doc: Doc, sub: Sub): EdgeLand[] {
  const { fabric: f, roads } = sub, fixed = doc.planned.filter((b) => b.keep).map((b) => ({ id: b.id, polygon: polygon([...b.ring]) })), types = doc.lotMix.typologies.filter((t) => t.share > 0);
  const pieces = f.remnants.flatMap((r, i) => (editable(r) && !r.kept && polygonArea(r.polygon) >= LEAST ? [{ r, i, block: fixed.map((b) => ({ b, on: shared(r.polygon, [b.polygon]) })).sort((x, y) => y.on - x.on)[0] }] : [])).filter((x) => (x.block?.on ?? 0) >= EDGE).sort((a, b) => polygonArea(b.r.polygon) - polygonArea(a.r.polygon)).slice(0, MOST);
  if (!pieces.length) return [];
  const cells = cellsOfPlan(f, doc.handLots), deepest = doc.maxLotDepth ?? DEFAULTS.maxLotDepth;
  // A lot can meet every rule and still be a poor one, made long, shallow or wide to use up a strip. New lots stay within the
  // depths the plan's own lots have and near the width usual for their type.
  const good = f.lots.filter((l) => l.status === 'pass' && !l.corner), depths = good.map((l) => l.area / l.frontage).sort((a, b) => a - b), least = depths[Math.floor(depths.length * TENTH)] ?? 0;
  const usual = (id: string) => { const w = good.filter((l) => l.typology === id).map((l) => l.frontage).sort((a, b) => a - b); return w[Math.floor(w.length / 2)] ?? types.find((t) => t.id === id)?.targetFrontage ?? 0; };
  const sound = (plan: RowPlan) => {
    const p = previewLots(doc, sub, plan.edit), w = usual(plan.edit.typology);
    return !('refused' in p) && w > 0 && p.lots.every((l) => { if (!l.lot?.hand) return true; const d = l.lot.area / l.lot.frontage; return d >= least && d <= deepest * ROOM && l.lot.frontage <= w * WIDE; });
  };
  return pieces.map(({ r, i, block }): EdgeLand => {
    // The lots whose rear backs onto the strip, by the street they face.
    const behind = f.lots.filter((l) => !l.accepted && near(l.polygon, r.polygon) && l.lines.some((x) => x.role === 'rear' && shared({ outer: [x.a, x.b, { x: x.b.x + 1e-3, y: x.b.y }], holes: [] }, [r.polygon]) > 1));
    const front = (l: (typeof behind)[number]) => { const x = l.lines.find((q) => q.role === 'front'); return x ? Math.atan2(x.b.y - x.a.y, x.b.x - x.a.x) : 0; }, rows: (typeof behind)[] = [];
    for (const l of behind) { const one = rows.find((q) => q[0]!.blockId === l.blockId && Math.cos(front(q[0]!) - front(l)) > 0.9); if (one) one.push(l); else rows.push([l]); }
    rows.sort((a, b) => b.length - a.length);
    const piece: PieceRef = { piece: i }, sets: { of: PieceRef[]; lots: typeof behind; part?: { land: Ring; rest: Ring[] } }[] = [...rows.map((q) => ({ of: [...q.map((l) => ({ lot: l.id })), piece], lots: q })), { of: [piece], lots: [] }, ...arms(r.polygon, fixed.find((b) => b.id === block!.b.id)!.polygon.outer).map((part) => ({ of: [piece], lots: [], part }))];
    let best: EdgeRow | null = null, tried = 0;
    for (const s of sets) {
      const own = s.of.map((x) => cells.get('lot' in x ? x.lot : `piece-${x.piece}`)), land = s.part ? ccw(s.part.land) : own.every(Boolean) ? stitch(own.map((c) => ccw(c!.ring))) : null; if (!land) continue;
      const was = s.lots.reduce((n, l) => n + l.units, 0), now = s.lots.length ? front(s.lots[0]!) : null;
      const ways: { street?: [Pt, Pt][]; turned: boolean }[] = [...(s.lots.length ? [{ turned: false }] : []), ...streetSides({ outer: land, holes: [] }, roads.row).filter((w) => now === null || Math.abs(Math.cos(Math.atan2(w[0]![1].y - w[0]![0].y, w[0]![1].x - w[0]![0].x) - now)) < 0.9).map((street) => ({ street, turned: s.lots.length > 0 }))];
      for (const w of ways) for (const t of types) {
        tried++;
        const plan = planRow(doc, sub, s.of, t.id, undefined, w.street, s.part); if (!plan || plan.short || !sound(plan)) continue;
        const homes = plan.count;
        // Fewer homes than stand there now is not an answer to land left over.
        if (homes < was || (best && homes - was <= best.now - best.was)) continue;
        best = { plan, typology: t.id, turned: w.turned, was, now: homes, of: s.of };
      }
    }
    const main = rows[0] ?? [], fronts = main.flatMap((l) => l.lines.filter((x) => x.role === 'front').map((x) => [x.a, x.b] as const)), ring = fixed.find((b) => b.id === block!.b.id)!.polygon.outer;
    // Measured at the strip's own corners on the block's edge, so a street that bends away does not set it.
    const at = r.polygon.outer.filter((p) => toLine(p, ring.map((a, k) => [a, ring[(k + 1) % ring.length]!] as const)) <= TOUCH).map((p) => toLine(p, fronts)).filter(Number.isFinite).sort((a, b) => a - b);
    return { piece: i, polygon: r.polygon, area: polygonArea(r.polygon), block: block!.b.id, across: acrossOf(r.polygon), deep: at.length ? at[Math.floor(at.length / 2)]! : null, lots: main.map((l) => l.id), street: shared(r.polygon, roads.row) > 1, lane: shared(r.polygon, f.lanes.flatMap((l) => l.polygon)) > 1, row: best, tried, least: least || null };
  });
}

/** The edits a division makes, ready to take up; null where it can no longer be drawn. */
const handFor = (doc: Doc, sub: Sub, row: EdgeRow) => { let k = 0; const r = editLots(sub.fabric, doc.handLots, row.plan.edit, () => `edge${Date.now().toString(36)}${++k}`); return 'refused' in r ? null : r.hand; };
export interface EdgeFinding extends EdgeLand { hand: Doc['handLots'] | null }
export const edgeFindings = (doc: Doc, sub: Sub): EdgeFinding[] => edgeLand(doc, sub).map((e) => ({ ...e, hand: e.row && handFor(doc, sub, e.row) }));
