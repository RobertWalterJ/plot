/**
 * One reading of a finished plan (SPEC 26.16), whatever made it: a first layout, an alternative, a block laid out again, a
 * layout that was chosen, lots cut by hand, or a file. The statistics, the versions, a redesign and the exports all take
 * their figures from here, so none can call land used that another calls idle.
 *
 * Five things are kept apart, because each has a different answer:
 *   rules        a lot short of a rule in force. It needs a change or relief.
 *   buildings    a lot no house plan fits, or a development block no arrangement of buildings was found for.
 *   preferences  a lot that works and that the person chose to make deeper than the depth they set. Nothing to fix.
 *   idle         land in a lot, past the depth wanted, that nobody chose: the lot works, and the land behind it has no use.
 *   undecided    land with no lots and no use, land held for later, and open land in a development block with nothing planned.
 * No total stands in for the five, and none is a score.
 */
import { difference, intersection, offset, polygonArea, totalArea, type Polygon } from '../geometry/index.ts';
import { landPast } from '../generators/lots/depth.ts';
import { undecided } from '../generators/lots/hand.ts';
import { laneUse, lotForm, type LaneUse, type LotForm } from '../generators/lots/lotForm.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { landOf, landOfTown, type BlockUseOfLand } from '../principles/blockWings.ts';
import { takesHouse } from '../principles/houses.ts';
import { townhouseParams } from '../principles/townhouseBlock.ts';
import { missedBy, type Missed } from './acceptedDesigns.ts';
import { HOME_USES, LATER_USES } from './brief.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc } from './docmodel.ts';
import { inside, SAME } from './heldDesigns.ts';
import { otherBlocks } from './landAccount.ts';
import type { FabricResult, PlacedBrief } from './subdivide.ts';

type Laid = Pick<FabricResult, 'lots' | 'remnants'> & Partial<Pick<FabricResult, 'placed' | 'designs' | 'lanes' | 'walkways'>>;
type Lot = FabricResult['lots'][number];

/** A lot with land past the depth wanted. */
export interface DeepLot {
  id: string; number: number; area: number;
  /** Its land past that depth (m2). */
  past: number;
  /** How many lots of its own kind that land has the area for, were a street or a lane to reach it. None: it is only a long back yard. */
  room: number;
  /** The person chose it: cut or accepted by hand, in a layout they took up, or with no depth limit set. */
  chosen: boolean;
}
export interface Evaluation {
  /** The depth lots are measured against (m). */
  depth: number;
  lots: number; homes: number;
  /** Lots that meet every rule in force and take a house. */
  sound: number;
  rules: { lots: number; missed: Missed[] };
  buildings: { /** Lots no house plan fits. */ lots: number; /** Development blocks with no arrangement of buildings, by name, and their land (m2). */ blocks: string[]; land: number };
  /** Lots past the depth wanted, and the land of theirs that is (m2). `chosen` is a preference. `idle` is not. */
  deep: { lots: DeepLot[]; idle: number; chosen: number };
  /**
   * How cars and people get about inside the blocks, as four facts that do not stand for one another. A public rear lane is a
   * street the town keeps. A lane in a development block belongs to its owners. A garage on either is a fact about a home. A
   * walkway is a public way for people on foot, and says nothing about the other three.
   */
  access: {
    /** Public rear lanes between lots: land (m2), and homes with their garage on one. */ publicLanes: number; publicLaneHomes: number;
    /** Lanes, drives and parking inside development blocks: land (m2), and homes with their garage on one. */ privateLanes: number; privateLaneHomes: number;
    /** Public walkways between lots: how many, and their land (m2). */ walkways: number; walkwayLand: number;
  };
  /** How plain each lot is, and what each rear lane is used for. Reported and never scored: how much either should count is not settled (SPEC 26.20). */
  form: { lots: LotForm[]; lanes: LaneUse[] };
  undecided: {
    /** No lots and no use (m2). */ open: number;
    /** The part of that farther than the depth of a lot from any street: only a street or a use of its own settles it. */ beyond: number;
    /** Held for a later phase, or with no use chosen yet. A decision to wait is not a use. */ held: number;
    /** In development blocks: open land no building or lane is beside, past what the homes need. */ unplanned: number;
  };
}

const FLATS_REACH = () => { const p = townhouseParams(); return { p, reach: { yard: p['setback.rear'], strip: p.strip } }; };
/** Uses with no buildings of homes to arrange. */
const OPEN_USES: readonly string[] = ['park', 'stormwater'];

/** What the land of a laid-out development block is for. A block with no layout has none of it planned. */
export function usesOf(b: PlacedBrief): BlockUseOfLand[] {
  const { p, reach } = FLATS_REACH();
  if (b.town) return [landOfTown(b.polygon, b.town, p)];
  return OPEN_USES.includes(b.use) ? [] : [landOf(b.polygon, { bodies: (b.flats?.buildings ?? []).map((x) => x.polygon), paved: b.flats?.parking ?? [], walks: b.flats?.walkways ?? [], green: b.flats?.yard ?? [], needs: b.flats?.amenity?.need.aim.outdoor ?? 0 }, reach)];
}
/** Homes of a townhouse block with their garage on its own lane. A row with driveways has half its homes on the street. */
const laneHomesOf = (b: PlacedBrief): number => (b.town?.rows ?? []).reduce((m, r) => m + r.homes - (r.drives ? r.homes / 2 : 0), 0);
const fits = new WeakMap<object, boolean>();
/** No house plan fits the lot. Asked of the lot itself, so one cut by hand or measured under other rules is read the same way. */
export function noHouseFits(l: Lot): boolean { if (l.status === 'action') return false; let ok = fits.get(l); if (ok === undefined) { ok = takesHouse(l); fits.set(l, ok); } return !ok; }
const forms = new WeakMap<object, LotForm>();
const formOf = (l: Lot): LotForm => { let f = forms.get(l); if (!f) { f = lotForm(l); forms.set(l, f); } return f; };
/** Whether buildings are drawn for a block. Homes estimated from its size are not a design. */
export const arranged = (b: PlacedBrief): boolean => !!(b.town || b.flats || b.plan || b.shops);

/** The depth lots are measured against: the one the person set, else the usual limit. */
export const depthWanted = (doc: Pick<Doc, 'maxLotDepth'>): number => doc.maxLotDepth ?? DEFAULTS.maxLotDepth;

/** One lot against the depth wanted, or null where all of it is within it. */
export function deepLot(l: Lot, doc: Pick<Doc, 'maxLotDepth'>, chosenLand: readonly Polygon[] = []): DeepLot | null {
  const past = totalArea(landPast(l, depthWanted(doc))); if (past < 1) return null;
  const least = l.requirements.area?.value ?? 0;
  return { id: l.id, number: l.number, area: l.area, past, room: least > 0 ? Math.floor(past / least) : 0, chosen: doc.maxLotDepth === null || !!l.hand || !!l.accepted || (chosenLand.length > 0 && inside(l.polygon, chosenLand) > l.area / 2) };
}

/**
 * The plan, or the part of it on `land`. A lot counts where most of it is; land counts by what is inside.
 * `blocks`: the development blocks to read, by id. All of them where none are given.
 */
export function evaluatePlan(doc: Doc, roads: Pick<RoadResult, 'row'>, f: Laid, land?: readonly Polygon[], blocks?: readonly string[]): Evaluation {
  const on = (p: Polygon) => (land ? inside(p, land) : polygonArea(p)), depth = depthWanted(doc), chosen = (f.designs ?? []).flatMap((d) => d.land);
  const lots = land ? f.lots.filter((l) => inside(l.polygon, land) > l.area / 2) : f.lots, short = lots.filter((l) => l.status !== 'pass'), noHouse = lots.filter(noHouseFits);
  const deep = lots.flatMap((l) => deepLot(l, doc, chosen) ?? []), sum = (of: readonly DeepLot[]) => of.reduce((s, d) => s + d.past, 0);
  const placed = (f.placed ?? []).filter((b) => (blocks ? blocks.includes(b.id) : !land || inside(b.polygon, land) > polygonArea(b.polygon) / 2)), build = placed.filter((b) => (HOME_USES as readonly string[]).includes(b.use)), empty = build.filter((b) => !arranged(b));
  // A whole block nobody has given a use is undecided too, as the land account has it.
  const others = otherBlocks(doc), open = [...f.remnants.filter(undecided), ...others.filter((b) => !b.program)].flatMap((r) => (land ? intersection([r.polygon], [...land]) : [r.polygon])).filter((p) => polygonArea(p) > 0);
  const held = [...f.remnants.filter((r) => !!r.use && LATER_USES.includes(r.use!)).map((r) => r.polygon), ...others.filter((b) => LATER_USES.includes(b.program ?? '')).map((b) => b.polygon)];
  const laid = build.filter(arranged).flatMap(usesOf);
  return {
    depth, lots: lots.length, homes: lots.reduce((n, l) => n + l.units, 0) + build.filter(arranged).reduce((n, b) => n + b.homes, 0),
    sound: lots.filter((l) => l.status === 'pass' && !noHouseFits(l)).length,
    rules: { lots: short.length, missed: missedBy(lots) },
    buildings: { lots: noHouse.length, blocks: empty.map((b) => b.label), land: empty.reduce((s, b) => s + on(b.polygon), 0) },
    deep: { lots: deep, idle: sum(deep.filter((d) => !d.chosen)), chosen: sum(deep.filter((d) => d.chosen)) },
    access: {
      publicLanes: (f.lanes ?? []).flatMap((l) => l.polygon).reduce((s, p) => s + on(p), 0), publicLaneHomes: lots.reduce((n, l) => n + (l.lane ? l.units : 0), 0),
      privateLanes: laid.reduce((s, u) => s + u.paved, 0), privateLaneHomes: build.reduce((n, b) => n + laneHomesOf(b), 0),
      walkways: (f.walkways ?? []).filter((w) => w.polygon.some((p) => on(p) > SAME)).length, walkwayLand: (f.walkways ?? []).flatMap((w) => w.polygon).reduce((s, p) => s + on(p), 0),
    },
    form: { lots: lots.map(formOf), lanes: (f.lanes ?? []).filter((l) => !land || l.polygon.some((p) => on(p) > SAME)).map((l) => laneUse(l, roads.row, f.lots, (f.placed ?? []).filter((b) => !OPEN_USES.includes(b.use)).map((b) => b.polygon))) },
    undecided: {
      open: totalArea(open), beyond: open.length ? totalArea(difference(open, offset([...roads.row], depth))) : 0,
      held: held.reduce((s, p) => s + on(p), 0), unplanned: laid.reduce((s, u) => s + u.unplanned, 0),
    },
  };
}

/** Land with no use found for it (m2), in whatever it is held. Land moved from one of these to another is no better used, so an arrangement gains nothing by it. A lot the person chose to make deep is not counted. */
export const withoutUse = (e: Evaluation): number => e.undecided.open + e.undecided.held + e.undecided.unplanned + e.buildings.land + e.deep.idle;

const m2 = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;
/** Less than this is not worth a line (m2): it prints as 0.00 ha. */
const SAID = 50;
/** What is still to settle, in words, for a drawing or a table: nothing that is a preference. */
export function openMatters(e: Evaluation): string[] {
  const u = e.undecided, n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`, idle = e.deep.lots.filter((d) => !d.chosen).length;
  return [
    ...(u.open >= SAID ? [`Developable land with no lots or use yet: ${m2(u.open)}${u.beyond >= SAID ? `, of which ${m2(u.beyond)} is more than ${e.depth} m from a street` : ''}.`] : []),
    ...(u.held >= SAID ? [`Held for a later phase or decision: ${m2(u.held)}.`] : []),
    ...(u.unplanned >= SAID ? [`Open land in development blocks with nothing planned on it: ${m2(u.unplanned)}.`] : []),
    ...(e.buildings.blocks.length ? [`No building arrangement yet: ${e.buildings.blocks.join(', ')} (${m2(e.buildings.land)}).`] : []),
    ...(e.deep.idle >= SAID ? [`Land at the back of ${n(idle, 'lot', 'lots')}, more than ${e.depth} m from the front: ${m2(e.deep.idle)}.`] : []),
    ...(e.rules.lots ? [`${n(e.rules.lots, 'lot is', 'lots are')} short of a rule.`] : []),
    ...(e.buildings.lots ? [`${n(e.buildings.lots, 'lot has', 'lots have')} no house plan that fits.`] : []),
  ];
}
