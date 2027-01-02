/**
 * A plan put together from two: what was laid out on one piece of land, and everything else as another plan has it (SPEC
 * 26.6, 26.9). Used when a layout of a block is taken up, and again after every later edit, so a layout the person chose
 * stays as it was chosen while its land is the land it was laid out on. No lot is cut here. Pure functions.
 */
import { bounds, difference, intersection, labelPoint, offset, pointInPolygon, polygonArea, totalArea, type Polygon } from '../geometry/index.ts';
import { gapsFilled, worsened, wrongsOf, type LandPiece, type Wrongs } from '../geometry/landCheck.ts';
import { undecided } from '../generators/lots/hand.ts';
import type { LotCache } from '../generators/lots/index.ts';
import { besidePairs, frontOf, layOver } from '../generators/lots/hand.ts';
import type { KeptDesign, Laid, Missed } from './acceptedDesigns.ts';
import { computeFabric, lotMeasure, sayUnheld, type FabricRequest, type FabricResult } from './subdivide.ts';

/** Drawing tolerance: land that changes less than this is the same land (m2). */
export const SAME = 2;
/** Whether the boxes round two shapes come within `by` metres. */
export const boundsOverlap = (a: Polygon, b: Polygon, by = 0): boolean => { const p = bounds(a.outer), q = bounds(b.outer); return p.minX <= q.maxX + by && p.maxX >= q.minX - by && p.minY <= q.maxY + by && p.maxY >= q.minY - by; };
export const inside = (p: Polygon, land: readonly Polygon[]) => { const near = land.filter((l) => boundsOverlap(p, l)); return near.length ? totalArea(intersection([p], near)) : 0; };
const apart = (p: Polygon, q: Polygon) => totalArea(difference([p], [q])) + totalArea(difference([q], [p]));

type Whole = Omit<NonNullable<FabricRequest['as']>, 'hand'>;
/** The same lot under another number. */
const as = (l: FabricResult['lots'][number], number: number): FabricResult['lots'][number] => { const id = `L${number}`; return { ...l, number, id, violations: l.violations.map((v) => ({ ...v, geometryRef: v.geometryRef === l.id ? id : v.geometryRef })) }; };
const piecesOf = (w: Whole): LandPiece[] => {
  const of = (sort: string, ps: readonly Polygon[]): LandPiece[] => ps.map((polygon) => ({ name: '', polygon, sort }));
  return [...of('lots', w.lots.map((l) => l.polygon)), ...w.remnants.map((r) => ({ name: '', polygon: r.polygon, sort: r.planned ?? r.use ?? 'unresolved' })), ...of('lanes', w.lanes.flatMap((l) => l.polygon)), ...of('walkways', w.walkways.flatMap((x) => x.polygon)), ...of('open', w.openSpace)];
};
/** The land lots are cut from. */
const groundOf = (blocks: FabricRequest['blocks']) => blocks.filter((b) => b.program === 'lot_fabric').map((b) => b.polygon);
const wrongsIn = (ground: readonly Polygon[], w: Whole): Wrongs => wrongsOf(ground, piecesOf(w));

/**
 * Null where the two do not make up the whole of the lot land between them, or lie over each other. `was`: the lot land the plan
 * in `base` was laid out on, where that is not the land asked for now.
 */
export function compose(request: FabricRequest, base: Whole, d: { land: readonly Polygon[]; laid: Laid }, /** The layout was chosen before and is put back: the lots on this land keep the numbers they have, and others make way. */ numbered = false, was: FabricRequest['blocks'] = request.blocks): Whole | null {
  const land = [...d.land], here = (p: Polygon) => inside(p, land) > polygonArea(p) / 2, hereAll = (ps: readonly Polygon[]) => ps.reduce((n, p) => n + inside(p, land), 0) > ps.reduce((n, p) => n + polygonArea(p), 0) / 2;
  let n = Math.max(0, ...base.lots.map((l) => l.number));
  const kept = base.lots.filter((l) => !here(l.polygon)), free = base.lots.filter((l) => here(l.polygon)).map((l) => l.number).sort((a, b) => a - b);
  // Lots elsewhere keep their numbers; the new ones take those set free, then the next.
  const added = d.laid.lots.filter((l) => here(l.polygon)).map((l) => as(l, free.shift() ?? ++n));
  if (numbered) {
    const own = d.laid.lots.filter((l) => here(l.polygon)), held = new Set(own.map((l) => l.number)), used = new Set([...held, ...kept.map((l) => l.number)]); let next = 0;
    const spare = () => { do next++; while (used.has(next)); return next; };
    added.splice(0, added.length, ...own.map((l) => ({ ...l })));
    kept.forEach((l, i) => { if (held.has(l.number)) kept[i] = as(l, spare()); });
  }
  // A block that is the same before and after is kept whole, once, wherever the edge of the land runs. One that differs, and lies
  // partly on this land and partly beyond it, is parted there: each side keeps its own part.
  const stays = base.remnants.filter((r) => !undecided(r) && d.laid.remnants.some((x) => x.use === r.use && boundsOverlap(x.polygon, r.polygon) && apart(x.polygon, r.polygon) < SAME)).map((r) => r.polygon);
  const parted = (all: Whole['remnants'], own: boolean) => all.flatMap((r) => {
    if (!undecided(r) && stays.some((p) => boundsOverlap(p, r.polygon) && apart(p, r.polygon) < SAME)) return own ? [] : [r];
    const size = polygonArea(r.polygon), part = inside(r.polygon, land); return part < SAME || size - part < SAME ? (part > size / 2 === own ? [r] : []) : (own ? intersection([r.polygon], land) : difference([r.polygon], land)).map((polygon) => ({ ...r, polygon }));
  });
  const out: Whole = {
    lots: [...kept, ...added].sort((a, b) => a.number - b.number), remnants: [...parted(base.remnants, false), ...parted(d.laid.remnants, true)],
    lanes: [...base.lanes.filter((l) => !hereAll(l.polygon)), ...d.laid.lanes.filter((l) => hereAll(l.polygon))].map((l, i) => ({ ...l, id: `LN${i + 1}` })), walkways: [...base.walkways.filter((x) => !hereAll(x.polygon)), ...d.laid.walkways.filter((x) => hereAll(x.polygon))], openSpace: base.openSpace,
  };
  // What the plan had wrong already, two fixed blocks over each other say, is not the doing of this, and stays named on it. Everything else must be right.
  const ground = groundOf(request.blocks), known = [gapsFilled(wrongsIn(groundOf(was), base), land)];
  // A layout the person chose earlier is put back as it was, with any fault it had: the plan names it, and it is theirs to mend.
  if (numbered) { const own = { ...d.laid, openSpace: [] } as Whole; known.push({ ...wrongsIn(ground, own), gap: wrongsIn(intersection(ground, land), own).gap }); }
  return worsened(wrongsIn(ground, out), ...known).length ? null : out;
}
/** Whether working the rest of a plan out from its pieces left them as they were: nothing wrong now that was not wrong in them. */
const intact = (request: FabricRequest, from: Whole, made: Whole): boolean => { const ground = groundOf(request.blocks); return !worsened(wrongsIn(ground, made), wrongsIn(ground, from)).length; };

/** Whether the land a layout was chosen on is as it was: the same land between the streets, holding the same blocks. */
function stands(request: FabricRequest, base: Whole, d: KeptDesign): boolean {
  const land = d.land as Polygon[], laid = [...d.laid.lots.map((l) => l.polygon), ...d.laid.lanes.flatMap((l) => l.polygon), ...d.laid.walkways.flatMap((w) => w.polygon), ...d.laid.remnants.map((r) => r.polygon)].filter((p) => inside(p, land) > SAME);
  const ground = request.blocks.filter((b) => b.program === 'lot_fabric').map((b) => b.polygon).filter((b) => land.some((l) => boundsOverlap(l, b)));
  // Land for lots here now that the layout did not have, or that it had and is now street.
  if (Math.abs(ground.reduce((s, b) => s + inside(b, land), 0) - laid.reduce((s, p) => s + inside(p, land), 0)) > SAME || laid.reduce((s, p) => s + polygonArea(p) - inside(p, ground), 0) > SAME) return false;
  // Every block and piece of kept land on it is one the layout went round, and every one it went round is still there.
  const was = d.laid.remnants.filter((r) => r.planned && inside(r.polygon, land) > SAME);
  const asked = (request.principles?.reserved ?? []).filter((r) => inside(r.polygon, land) > SAME);
  if (was.some((r) => !asked.some((a) => a.planned?.id === r.planned && a.use === r.use))) return false;
  if (asked.some((a) => !d.laid.remnants.some((r) => (a.planned ? r.planned === a.planned.id : !r.planned) && r.use === a.use))) return false;
  const lots = d.laid.lots.map((l) => l.polygon); if (asked.some((a) => inside(a.polygon, lots) > SAME)) return false;
  // Nothing outside reaches in by more than a hair, nor out.
  const edge = offset(land, -0.1), whole = [...base.lots.map((l) => [l.polygon]), ...base.lanes.map((l) => l.polygon), ...base.walkways.map((w) => w.polygon)];
  return whole.every((ps) => { const a = ps.reduce((s, p) => s + polygonArea(p), 0), i = ps.reduce((s, p) => s + inside(p, edge), 0); return i < SAME || a - ps.reduce((s, p) => s + inside(p, land), 0) < SAME; });
}

/**
 * A chosen layout under rules that have changed since: every lot where it was, measured again as lots shaped by hand are
 * (the generator's own measuring, SPEC Phase 13), and what they no longer meet. No line is moved.
 */
function judgedAgain(request: FabricRequest, plan: Whole, d: KeptDesign): { plan: Whole; missed: Missed[] } {
  const land = d.land as Polygon[], own = plan.lots.filter((l) => inside(l.polygon, land) > polygonArea(l.polygon) / 2), was = new Map(own.map((l) => [l.number, l]));
  if (!own.length) return { plan, missed: [] };
  const known = new Set(request.typologies.map((t) => t.id)), at = lotMeasure({ ...request, typologies: [...request.typologies, ...(d.types ?? []).filter((t) => !known.has(t.id)).map((t) => ({ ...t, share: 0 }))] }, plan.lanes, plan.walkways);
  const apart = besidePairs(own).filter((p) => !p.walled);
  const cells = own.map((l) => { const f = frontOf(l); return { id: l.id, ring: l.polygon.outer, typology: l.typology, apart: apart.flatMap((p) => (p.a === l ? [p.b.id] : p.b === l ? [p.a.id] : [])), ...(f ? { front: f } : {}) }; });
  const over = layOver({ lots: plan.lots, remnants: plan.remnants, cells, fixed: [], ...at }); if (!over) return { plan, missed: [] };
  const missed = new Map<string, Missed>(), lots = over.lots.map((l) => {
    const first = l.hand ? was.get(l.number) : undefined; if (!first) return l;
    const { hand: _, ...now } = l, met = new Set(first.violations.map((v) => v.ruleId));
    for (const v of now.violations) if (!v.unconfirmed && !met.has(v.ruleId)) { met.add(v.ruleId); missed.set(v.ruleId, { ruleId: v.ruleId, title: v.title, lots: (missed.get(v.ruleId)?.lots ?? 0) + 1 }); }
    // How it came to be, which measuring does not tell.
    return { ...now, merged: first.merged, ...(first.folded ? { folded: true } : {}), ...(first.review && !now.review ? { review: first.review } : {}), ...(first.knuckle ? { knuckle: true } : {}), ...(first.pocket ? { pocket: true } : {}), ...(first.splitRefused ? { splitRefused: true } : {}) };
  });
  // A lot whose shape cannot be measured (its type no longer allowed in any zone here) stays as it was, and is counted.
  const gone = own.filter((l) => !lots.some((x) => x.number === l.number)); if (gone.length) { missed.set('type', { ruleId: 'type', title: 'A type of home the rules here allow', lots: gone.length }); lots.push(...gone); }
  const none = gone.map((l) => l.polygon), remnants = none.length ? over.remnants.filter((r) => !none.some((p) => labelPointIn(r.polygon, p))) : over.remnants;
  return { plan: { ...plan, lots: lots.sort((a, b) => a.number - b.number), remnants }, missed: [...missed.values()].sort((a, b) => b.lots - a.lots || (a.ruleId < b.ruleId ? -1 : 1)) };
}
const labelPointIn = (p: Polygon, q: Polygon) => pointInPolygon(labelPoint(p), q);

/** A finished layout with the chosen layouts of its blocks put back. One whose land has changed is left out, and is then listed for the person (acceptedDesigns.ts). */
export function holdDesigns(q: FabricRequest, plan: FabricResult): FabricResult {
  const { designs, hand, ...given } = q; if (!designs?.length) return plan;
  // One whose lots came with the request is not among those missing.
  const sent = new Set(designs.map((d) => d.id)), { unheld: listed = [], ...rest } = given, unheld = listed.filter((id) => !sent.has(id)), laid = listed.length ? sayUnheld(plan, unheld) : plan;
  let all: Whole = laid; const kept: KeptDesign[] = [];
  for (const d of designs) { const next = stands(rest, all, d) ? compose(rest, all, d, true) : null; if (!next) continue; if (!d.again) { all = next; kept.push(d); continue; } const { plan: judged, missed } = judgedAgain(rest, next, d); all = judged; kept.push({ ...d, laid: { ...d.laid, lots: judged.lots.filter((l) => inside(l.polygon, d.land) > polygonArea(l.polygon) / 2) }, missed }); }
  // The plan sent here has no lots shaped by hand on it, where there are designs: they go over whatever comes out.
  const finish = (w: Whole): FabricResult => { const { lots, remnants, lanes, walkways, openSpace } = w; return computeFabric({ ...rest, ...(unheld.length ? { unheld } : {}), ...(hand ? { hand } : {}), as: { lots, remnants, lanes, walkways, openSpace, ...(hand ? { hand: true as const } : {}) } }); };
  if (!kept.length) return hand?.cells.length ? finish(laid) : laid;
  // What is shown is the finished plan, so that is what is looked at. Lots shaped by hand can still part it where the block they were
  // drawn on has changed. If the plan is right without the chosen layouts, they give way and are listed; if not, they are not the cause.
  const made = finish(all);
  if (!intact(rest, all, made)) { const without = finish(laid); if (intact(rest, laid, without)) return without; }
  return { ...made, designs: kept };
}

/** A plan worked out in one go, with the chosen layouts of its blocks on it: what a version, a comparison and an export measure is what the person sees. */
export function finishedPlan(q: FabricRequest, store?: LotCache): FabricResult {
  if (!q.designs?.length) return computeFabric(q, store);
  const { hand: _, ...plain } = q; return holdDesigns(q, computeFabric(plain, store));
}
