/**
 * How one arrangement of a block stands to what the plan is for (SPEC 26.8): the lanes, the main streets, what the person
 * wants round their blocks, the housing asked for, and what they have already decided. Every item is a figure now and a
 * figure with the arrangement, so one that moves away from the programme says by how much.
 *
 * Each has a firmness. A requirement or a decision made is never traded for land or homes: an arrangement that goes against
 * one is kept apart, and is used only if the person sets that aside. A preference is reported. An open question is asked.
 */
import { labelPoint, pointInPolygon, polygon, polygonArea, type Polygon } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { Need } from '../principles/programme.ts';
import type { AcceptedDesign } from './acceptedDesigns.ts';
import { decisionOf } from './decisionMarks.ts';
import type { Doc } from './docmodel.ts';
import { streetLabel } from './streetFaults.ts';
import { programmeOn, WANT_LABEL } from './programmeRead.ts';
import { siteMix, type FabricResult } from './subdivide.ts';

export const NEED_LABEL: Record<Need, string> = { must: 'Required for every home', prefer: 'Preferred', open: 'Not decided' };
export type Firm = Need | 'decided';
export const FIRM_LABEL: Record<Firm, string> = { must: 'Requirement', decided: 'Decision made', prefer: 'Preference', open: 'Not decided' };
export interface Fit { id: string; firm: Firm; what: string; said: string; now: number; then: number; /** Whether it moves away from what is wanted, and whether toward it. A requirement is not a matter of more or less: one still not met is `away`, however near it comes. */ away: boolean; toward: boolean }

/** Drawing and reading tolerances, not standards: a share that moves less than this has not moved. */
const STILL = 0.01;
/** The lanes are a preference once the plan has them; driveways on main streets are a question until the person answers it. */
export const needOf = (doc: Pick<Doc, 'principles'>, what: 'need' | 'mainDrives'): Need => doc.principles.lanes[what] ?? (what === 'need' ? 'prefer' : 'open');

/** What an arrangement holds, for the items read from counts: homes, those with their garage on a lane, and driveways on streets above a local one. */
export interface FitCounts { homes: number; laneHomes: number; /** On a lane of a development block's own, which is private. */ ownLaneHomes: number; driveways: number; walkways: number }

/** The same, for something required outright: every home on a lane, no driveway on a main street. */
const firmly = (f: Fit, met: boolean): Fit => (f.firm === 'must' ? { ...f, away: !met, said: met ? f.said : `${f.said} The requirement is not met.` } : f);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : 'none');
const item = (id: string, firm: Firm, what: string, said: string, now: number, then: number, up: boolean, still = STILL): Fit => ({ id, firm, what, said, now, then, away: up ? then < now - still : then > now + still, toward: up ? then > now + still : then < now - still });

export interface FitInput {
  doc: Doc; next: Doc; roads: RoadResult; nextRoads: RoadResult;
  /** The plan as it stands, and the plan with this block laid out again. */
  fabric: Pick<FabricResult, 'lots' | 'lanes'>; then: Pick<FabricResult, 'lots' | 'lanes'>;
  land: readonly Polygon[]; counts: { now: FitCounts; then: FitCounts };
  /** What a new outline does to the block that adapts. */ adapts?: Fit[];
  designs: readonly AcceptedDesign[]; /** Homes of a form the programme does not have, where a development block adds one. */ added?: { label: string; homes: number };
}
export function programmeFit(q: FitInput): Fit[] {
  const { now, then } = q.counts, out: Fit[] = [], lanes = q.doc.principles.lanes, on = (p: Polygon) => { const c = labelPoint(p); return q.land.some((l) => pointInPolygon(c, l)); };
  if (lanes.on && (now.homes || then.homes)) {
    // Either lane keeps the garage off the street, which is what is asked for. Which kind it is stays in view: a private lane is not a public one.
    const all = (c: FitCounts) => c.laneHomes + c.ownLaneHomes, kinds = (c: FitCounts) => (c.ownLaneHomes ? `, ${c.ownLaneHomes} of them on a private lane` : '');
    out.push(firmly(item('lanes', needOf(q.doc, 'need'), 'Homes with their garage on a lane', `${all(now)} of ${now.homes} (${pct(all(now), now.homes)}${kinds(now)}) now, ${all(then)} of ${then.homes} (${pct(all(then), then.homes)}${kinds(then)}) with it.`, now.homes ? all(now) / now.homes : 0, then.homes ? all(then) / then.homes : 0, true), all(then) >= then.homes - STILL));
  }
  if (now.driveways || then.driveways) out.push(firmly(item('drives', needOf(q.doc, 'mainDrives'), 'Driveways on main streets', `${now.driveways} now, ${then.driveways} with it.`, now.driveways, then.driveways, false), !then.driveways));
  if (q.doc.principles.midblock.on && (now.walkways || then.walkways)) out.push(item('walks', 'prefer', 'Walkways through the block', `${now.walkways} now, ${then.walkways} with it.`, now.walkways, then.walkways, true));
  // What the person asked for round each block, read on both plans the same way.
  const after = programmeOn(q.next, q.nextRoads, q.then);
  for (const b of programmeOn(q.doc, q.roads, q.fabric)) for (const w of b.wants) {
    const t = after.find((x) => x.id === b.id)?.wants.find((x) => x.want === w.want); if (!t || (Math.abs(t.share - w.share) < STILL && t.met === w.met)) continue;
    out.push({ ...item(`${b.id}:${w.want}`, 'prefer', `${WANT_LABEL[w.want]}, ${b.label.toLowerCase()}`, t.said, w.share, t.share, true), ...(w.met !== t.met ? { away: w.met, toward: t.met } : {}) });
  }
  const gap = (lots: FitInput['fabric']['lots']) => (lots.length ? siteMix(lots, q.doc.lotMix.typologies, q.doc.lotMix.mixBasis).mix.reduce((n, r) => n + Math.abs(r.achieved - r.target), 0) / 2 : 0), g0 = gap(q.fabric.lots), g1 = gap(q.then.lots);
  // Points of a percentage, over the whole plan.
  if (Math.abs(g1 - g0) >= 1) out.push(item('mix', 'prefer', 'Lots of a type other than the mix asked for', `${g0.toFixed(1)}% of the plan now, ${g1.toFixed(1)}% with it.`, g0, g1, false, 1));
  out.push(...(q.adapts ?? []));
  if (q.added) out.push({ id: 'housing', firm: 'open', what: `${q.added.label} are not in the programme`, said: `${q.added.homes} homes.`, now: 0, then: q.added.homes, away: true, toward: false });
  for (const s of q.doc.streets) {
    const t = q.next.streets.find((x) => x.id === s.id), how = decisionOf(s); if (t && JSON.stringify(t.points) === JSON.stringify(s.points)) continue;
    if (how === 'fixed' || how === 'preferred') out.push({ id: `street:${s.id}`, firm: how === 'fixed' ? 'decided' : 'prefer', what: `Moves ${streetLabel(q.doc.streets, s.id)}, which you ${how === 'fixed' ? 'fixed where it is' : 'preferred where it is'}`, said: '', now: 1, then: 0, away: true, toward: false });
  }
  const taken = q.fabric.lots.filter((l) => l.accepted && on(l.polygon)).length;
  if (taken) out.push({ id: 'accepted', firm: 'decided', what: taken === 1 ? 'Replaces a lot you accepted as it is' : `Replaces ${taken} lots you accepted as they are`, said: '', now: taken, then: 0, away: true, toward: false });
  for (const d of q.designs) if (d.land.some((r) => { const p = polygon([...r]); return polygonArea(p) > 0 && on(p); })) out.push({ id: `design:${d.id}`, firm: 'decided', what: 'Replaces a layout you chose', said: `${d.title}, ${d.date}.`, now: 1, then: 0, away: true, toward: false });
  return out;
}

/** What an arrangement goes against that is not Plot's to trade. */
export const against = (fit: readonly Fit[]): Fit[] => fit.filter((f) => f.away && (f.firm === 'must' || f.firm === 'decided'));
/** Preferences an arrangement moves away from. */
export const departs = (fit: readonly Fit[]): Fit[] => fit.filter((f) => f.away && f.firm === 'prefer');
