/**
 * Other arrangements of the whole site (SPEC 26.18). Land left over in a block is often a sign that the block is the wrong size,
 * and a block is the size its streets make it. So here the streets are set out again in a few ways, the blocks each way makes
 * are read, and the best few are laid out in full by the plan's own engines. Nothing changes until the person takes one up,
 * and what is taken up is the plan that was shown, lot for lot.
 *
 * The number of ways is fixed. They are read first by a quick cut of the lots, which leaves out the slow search for lots on
 * land left over. Only those that leave less land without a use than the plan now are laid out in full.
 */
import { polygon, polygonArea, totalArea, type Pt } from '../geometry/index.ts';
import { sharedOutAgain, withProgramme } from './blockProgramme.ts';
import type { Doc } from './docmodel.ts';
import { BLOCK_LABELS as USE_LABELS } from './brief.ts';
import { defaultPresetIds } from './docmodel.ts';
import type { Accepted } from './localRedesign.ts';
import { curvedStreets, type ProposeDoc } from './pattern.ts';
import { drivewaysOnMain, rowDrivesOnMain } from './measures.ts';
import { against, programmeFit, type Fit } from './programmeFit.ts';
import { evaluatePlan, withoutUse, type Evaluation } from './planEvaluation.ts';
import { findPattern } from '../principles/presets.ts';
import { loadCombined, roadClasses } from './rulesets.ts';
import { unkept } from './acceptedDesigns.ts';
import { finishedPlan } from './heldDesigns.ts';
import { layoutRequest, type FabricResult } from './subdivide.ts';
import { versionChanges } from './versionChanges.ts';
import type { RoadResult } from '../generators/roads/index.ts';

export interface PlanTry { id: string; title: string; change: string; other?: NonNullable<ProposeDoc['other']>; /** The streets stay, and the kinds of home are shared out among the blocks again. */ homes?: true }
/** Ways the streets are set out. Rows a little shallower or deeper than usual change how many whole rows fit across the site; another end changes where the odd one falls. */
export const STREET_TRIES: readonly PlanTry[] = [
  { id: 'usual', title: 'Streets for the usual depth of lot', change: 'The streets Plot proposes first.', other: {} },
  { id: 'shallow', title: 'Streets a little closer together', change: 'Blocks set out for rows about 8% shallower than usual.', other: { depth: 0.92 } },
  { id: 'shallower', title: 'Streets closer together', change: 'Blocks set out for rows about 15% shallower than usual.', other: { depth: 0.85 } },
  { id: 'deep', title: 'Streets a little farther apart', change: 'Blocks set out for rows about 8% deeper than usual.', other: { depth: 1.08 } },
  { id: 'far', title: 'Streets set out from the other end', change: 'The usual depth, planned from the other end of the site.', other: { end: { far: true } } },
  { id: 'over', title: 'Streets set out from the other side', change: 'The usual depth, planned from the other side of the site.', other: { end: { over: true } } },
];
export const HOMES_AGAIN: PlanTry = { id: 'homes', title: 'Homes shared out again', change: 'The streets stay. Each block takes a new share of the housing mix.', homes: true };
/** Most laid out in full, and the least land (m2, and share of what has no use now) one has to find a use for. Search settings. */
export const PLAN_OPTIONS = { full: 3, least: 200, gain: 0.1, /** A corner moved by less than a survey can measure (m), to see how much of a figure is chance. */ hair: 0.001 } as const;

type Plan = { roads: RoadResult; fabric: FabricResult };
/** The project with one set of streets in place of those Plot proposed. What the person fixed stays. Null where none fit. */
export function withStreets(doc: Doc, t: PlanTry, levels?: ProposeDoc['levels']): Partial<Doc> | null {
  if (t.homes) return sharedOutAgain(doc);
  const own = doc.principles.pattern ? findPattern(doc.principles.pattern) : undefined, preset = own?.curve && own.streets.kind !== 'crescent' ? own : findPattern('curvilinear')!, ids = defaultPresetIds(doc);
  const r = curvedStreets({ ...doc, ...(levels ? { levels } : {}), ...(t.other ? { other: t.other } : {}) }, preset, loadCombined(ids), roadClasses(ids)); if (!r.streets.length) return null;
  // Every block is a new one, so none keeps the share of the one that stood there.
  return { streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [], frame: r.frame, programme: undefined };
}

/** A set of streets read by a quick cut of its lots. */
export interface QuickLook { try: PlanTry; patch: Partial<Doc>; /** Land without a use (m2), and lots, before the search for lots on land left over. */ waste: number; /** Of that, what streets can change (loose). */ loose?: number; lots: number; /** Alike for alike streets. */ mark: string; /** How far that land moves with the site a hair different (m2): only for the plan now. */ swing?: number }
const mark = (s: Doc['streets']): string => s.map((x) => x.points.map((p: Pt) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ')).sort().join('|');
export function quickLook(doc: Doc, t: PlanTry | null, levels?: ProposeDoc['levels']): QuickLook | null {
  const patch = t ? withStreets(doc, t, levels) : {}; if (!patch) return null;
  const next = { ...doc, ...patch }, { roads, request } = layoutRequest(next, true, 'defer'), f = finishedPlan(request);
  const e = evaluatePlan(next, roads, f), waste = withoutUse(e);
  return { try: t ?? { id: 'now', title: '', change: '' }, patch, waste, loose: loose(e), lots: f.lots.length, mark: mark(next.streets), ...(t ? {} : { swing: swingOf(next, waste) }) };
}
/**
 * How far the land without a use moves on the same streets when a corner of the site moves a hair (SPEC 26.17). A gain smaller
 * than this may be chance. It is said beside the gain, and takes nothing off the list.
 */
export function swingOf(doc: Doc, waste: number): number {
  return Math.max(...[0, doc.boundary.length >> 1].map((c) => {
    const near = { ...doc, boundary: doc.boundary.map((p, i) => (i === c ? { ...p, x: p.x + PLAN_OPTIONS.hair } : p)) }, { roads, request } = layoutRequest(near, true, 'defer');
    return Math.abs(withoutUse(evaluatePlan(near, roads, finishedPlan(request))) - waste);
  }));
}
/**
 * Undecided land and idle land in lots (m2). Land held for a later phase, and development blocks with nothing planned on them,
 * count as land without a use too, but a gain is not a share of them: a large one would hide what the streets do.
 */
const loose = (e: Evaluation): number => e.undecided.open + e.deep.idle;
const gains = (now: number, then: number, of = now): boolean => now - then >= Math.max(PLAN_OPTIONS.least, PLAN_OPTIONS.gain * of);
/** Those worth laying out in full: less land without a use than the streets now, read the same quick way, the least first, and no streets twice. */
export function promising(now: QuickLook, all: readonly QuickLook[]): QuickLook[] {
  const seen = new Set([now.mark]), better = [...all].sort((a, b) => a.waste - b.waste).filter((q) => gains(now.waste, q.waste, now.loose) && !seen.has(q.mark) && !!seen.add(q.mark));
  return better.slice(0, PLAN_OPTIONS.full);
}

/** What the five readings of a plan come to, each on its own (SPEC 26.16). None makes up for another. */
export interface PlanFigures { short: number; noHouse: number; deepByChoice: number; idle: number; undecided: number; /** Of idle and undecided land, what streets can change (loose). */ loose: number; lots: number; homes: number; sound: number; street: number; streetLength: number; laneHomes: number; walkways: number; ownLaneHomes: number; driveways: number; blocks: number; mixGap: number }
export function planFigures(doc: Doc, p: Plan, e: Evaluation = evaluatePlan(doc, p.roads, p.fabric)): PlanFigures {
  return {
    short: e.rules.lots, noHouse: e.buildings.lots, deepByChoice: e.deep.chosen, idle: e.deep.idle, undecided: e.undecided.open + e.undecided.held + e.undecided.unplanned + e.buildings.land, loose: loose(e),
    lots: e.lots, homes: e.homes, sound: e.sound, street: totalArea(p.roads.row), streetLength: doc.streets.reduce((n, s) => n + s.points.slice(1).reduce((m, q, i) => m + Math.hypot(q.x - s.points[i]!.x, q.y - s.points[i]!.y), 0), 0),
    laneHomes: e.access.publicLaneHomes, ownLaneHomes: e.access.privateLaneHomes, driveways: (drivewaysOnMain(doc, p.fabric.lots) ?? 0) + (p.fabric.placed ?? []).reduce((n, b) => n + rowDrivesOnMain(doc, b.town?.rows ?? []), 0), walkways: e.access.walkways, blocks: p.roads.blocks.length, mixGap: p.fabric.maxMixGap,
  };
}
export interface PlanOption {
  id: string; title: string; change: string;
  /** What the project takes, and the plan it gives: the one shown. */
  taken: Accepted;
  now: PlanFigures; then: PlanFigures;
  /** Lots of the plan now that stay as they are, of how many. */
  same: number; of: number;
  /** How far the land without a use moves, on either plan, with the site a hair different (m2). */
  swing: number;
  /** What the person decided that this would undo, in words. */
  undoes: string[];
  /** How it stands to what the plan is for: lanes, main streets, what is wanted round each block, the mix (programmeFit.ts). */
  fit: Fit[];
  show: { label: string; ring: Pt[]; street?: true; home?: number }[];
}
export interface PlanRefusal { title: string; why: string }
/** One arrangement laid out in full and read against the plan now. */
export function fullLook(doc: Doc, sub: Plan, t: PlanTry, patch: Partial<Doc>, look?: { waste: number; /** The plan now. */ swing: number }): PlanOption | PlanRefusal {
  const next = { ...doc, ...patch }, { roads, request, zones } = layoutRequest(next, true), fabric = finishedPlan(request), after = { ...next, zones };
  const now = planFigures(doc, sub), then = planFigures(after, { roads, fabric }), n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), left = (f: PlanFigures) => f.idle + f.undecided;
  if (fabric.validity.some((v) => v.kind !== 'lot-rule') && !sub.fabric.validity.some((v) => v.kind !== 'lot-rule')) return { title: t.title, why: 'Its lots could not all be made whole.' };
  if (!t.homes && !gains(left(now), left(then), now.loose)) return { title: t.title, why: `Laid out in full it leaves ${n0(left(then))} m\u00b2 without a use, where the plan now leaves ${n0(left(now))} m\u00b2.` };
  if (t.homes && !(then.mixGap < now.mixGap - 0.5)) return { title: t.title, why: 'It comes no nearer to the housing mix you asked for.' };
  const change = versionChanges({ doc, fabric: sub.fabric }, { doc: after, fabric }), had = new Set(unkept(doc, sub.fabric).map((u) => u.design.id));
  const undoes = [...unkept(after, fabric).filter((u) => !had.has(u.design.id)).map((u) => `The layout you chose for a block: ${u.design.title}`), ...change.stale];
  const { programme } = withProgramme(after, fabric);
  // The same reading a layout of one block gets, over the whole site. Decisions about lots are in the list above.
  const fit = programmeFit({ doc, next: after, roads: sub.roads, nextRoads: roads, fabric: sub.fabric, then: fabric, land: [polygon([...doc.boundary])], counts: { now, then }, designs: [] }).filter((f) => f.id !== 'accepted');
  return {
    id: t.id, title: t.title, change: t.change, taken: { patch: { ...patch, zones, ...(programme ? { programme } : {}) }, roads, fabric }, now, then, same: change.lots.same, of: sub.fabric.lots.length, undoes, fit, swing: look ? Math.max(look.swing, swingOf(next, look.waste)) : 0,
    show: [...roads.row.map((p) => ({ label: '', ring: p.outer, street: true as const })), ...[...fabric.lanes, ...fabric.walkways].flatMap((w) => w.polygon.map((p) => ({ label: '', ring: p.outer, street: true as const }))), ...fabric.lots.map((l) => ({ label: '', ring: l.polygon.outer, home: Math.max(0, doc.lotMix.typologies.findIndex((k) => k.id === l.typology)) })), ...fabric.openSpace.map((p) => ({ label: 'Park', ring: p.outer })), ...fabric.remnants.filter((r) => polygonArea(r.polygon) > 20).map((r) => ({ label: r.use ? USE_LABELS[r.use as keyof typeof USE_LABELS] ?? r.use : `Undecided: ${n0(polygonArea(r.polygon))} m\u00b2`, ring: r.polygon.outer }))],
  };
}
/** Whether what it gains is no more than the site a hair different could give or take. */
export const closeCall = (o: Pick<PlanOption, 'now' | 'then' | 'swing'>): boolean => o.now.idle + o.now.undecided - o.then.idle - o.then.undecided <= o.swing;
/** Whether it goes against something required or decided: it is then listed apart. */
export const goesAgainst = (o: Pick<PlanOption, 'undoes' | 'fit'>): number => o.undoes.length + against(o.fit).length;
/** Least decisions undone first, then those that leave no more lots short of a rule or without a house, then the least land without a use. The figures behind each are shown beside it. */
export const planOrder = (o: readonly PlanOption[]): PlanOption[] => { const bad = (x: PlanOption) => Math.max(0, x.then.short - x.now.short) + Math.max(0, x.then.noHouse - x.now.noHouse); return [...o].sort((a, b) => goesAgainst(a) - goesAgainst(b) || bad(a) - bad(b) || a.then.idle + a.then.undecided - b.then.idle - b.then.undecided); };
