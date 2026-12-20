/**
 * Lot fabric generator (SPEC section 7.3).
 *
 *  1. Find each block's frontage chains: runs of boundary on a right-of-way,
 *     split where the block turns a tight corner (a street intersection).
 *  2. Give each chain a band of land measured perpendicular to the street. A
 *     ray from each point of the frontage runs inward until it meets the
 *     locus equidistant from the frontage facing it across the block (the
 *     medial line), so double-loaded lots back onto each other along a true
 *     rear line. Where the block is deeper than two maximum lot depths the
 *     band stops at the target depth and the interior is left as one block,
 *     except where the site boundary is within the maximum depth: lots that
 *     back onto it run to it rather than leave a strip of back land.
 *     Chains are settled longest first, so at a corner one street's corner
 *     lot takes the corner and the other street's lots start behind it.
 *  3. Measure frontage where the by-law does (Toronto: the chord at the
 *     required front yard setback, 800.50(445)), walk that line and place
 *     typology modules, always choosing the typology furthest below its mix
 *     target, then spread the remainder evenly along the run. A corner lot is
 *     widened by the ruleset's flanking street setback where one applies.
 *  4. Cut side lot lines along the frontage normal: square on straight runs,
 *     radial on arcs, so lots around a turning circle are pies.
 *  5. Measure each lot as the by-law defines it and against the shape rules.
 *     A lot that falls short is reshaped first: widened from the lots along
 *     the whole run, given free land between its own side lines, or cut back
 *     by a straight rear line square to its centreline. Only then is it
 *     merged into its neighbour, or left out if the merged lot would still
 *     fail. Fold leftover pieces below the minimum lot area into a touching
 *     lot where the result still complies. What is left becomes a labelled
 *     block (walkway, park or future development).
 *  6. Draw each side lot line as one edge, moving shared points together in
 *     every neighbour, and measure again any lot whose outline moved.
 *  7. Place the building envelope from the setbacks and check every lot.
 *
 * Every dimension comes from the ruleset or the user's design choices.
 * Pure function.
 */
import {
  bufferLine, chordLength, closestOnSegment, difference, intersection, pointInPolygon, polygonArea, pt, totalArea, union, bounds, offset, TOL,
  type Polygon, type Pt,
} from '../../geometry/index.ts';
import {
  check, effectiveSettings, resolve, resolveIfApplicable, resolveParameter, type ComplianceMode, type LoadedRuleset, type Requirement,
  type ResolveOptions, type Violation,
} from '../../rules/index.ts';
import { polygonIndex, subtractNear, type PolygonIndex } from '../../geometry/spatial.ts';
import { lotFrontageAtSetback } from './frontage.ts';
import { DEFAULT_SHAPE_PARAMS, measureShape, type ShapeParams } from './shape.ts';
import { DEFAULT_VALIDITY_PARAMS, WORKING_VALIDITY_PARAMS, lotFailsGate, lotLineShape, lotLineTurns, lotVertices } from './validity.ts';

export { DEFAULT_SHAPE_PARAMS, type ShapeParams } from './shape.ts';

export type TypologyKind = 'detached' | 'semi-detached' | 'townhouse';

export interface Typology {
  id: string;
  kind: TypologyKind;
  label?: string;
  /** Zone the typology is placed in (by-law zone code, e.g. RD, RS, RT). */
  zone: string;
  /** Zone label values from the zoning map (0 when absent). */
  labelFrontage?: number;
  labelArea?: number;
  /** Lot Coverage Overlay value (0 when absent). */
  overlayCoverage?: number;
  /** The frontage the designer wants per lot; never below the by-law minimum unless in relief mode. */
  targetFrontage?: number;
  /** Design choice: the lot depth the designer wants (m). Lots run deeper only to meet a rear line within the maximum depth. */
  targetDepth?: number;
  /** Townhouse only: units per row, and whether each unit has its own driveway. */
  unitsPerRow?: { min: number; max: number };
  individualDriveway?: boolean;
  /** Target share in the mix, any positive numbers (normalised). */
  share: number;
}

export type MixBasis = 'units' | 'frontage' | 'lots';

export interface LotInput {
  blocks: Polygon[];
  /** Right-of-way polygons: block edges facing these are street frontage. */
  row: Polygon[];
  typologies: Typology[];
  mixBasis: MixBasis;
  rules: LoadedRuleset;
  mode: ComplianceMode;
  resolveOptions?: ResolveOptions;
  /** Lots drawn or pinned by hand; generation works around them. */
  pinned?: Polygon[];
  /** First lot number. */
  startNumber?: number;
  /** Design choice: deepest lot to cut from a street (m). Land beyond it is left as back land. */
  maxLotDepth?: number;
  /** Design choice: lot depth to aim for (m) where a typology gives none. Defaults to the maximum depth. */
  lotDepth?: number;
  /** Design choice: the deepest a lot may be for its frontage (depth over frontage). Lots are widened to keep within it. */
  maxDepthRatio?: number;
  /** Design choice: lot shape tolerances (necks, spikes, wedges). Not by-law standards; see DEFAULT_SHAPE_PARAMS. */
  shape?: Partial<ShapeParams>;
  /** Design choice: when leftover land is a usable park or walkway block. Not by-law standards; see DEFAULT_OPEN_SPACE_PARAMS. */
  openSpace?: Partial<OpenSpaceParams>;
  /** Land that is not lot land (SPEC 21.13): conveyed widenings, reserves and daylight triangles, limit-line areas, through-ways. Taken out of the blocks before lots are cut, so lot areas exclude it. */
  exclusions?: Polygon[];
  /** Regions that constrain buildings, not lots (SPEC 21.13): easements and kept rights-of-way. Lots run over them; building envelopes keep off. */
  buildingKeepClear?: Polygon[];
  /** The person's lot line roles (SPEC 4.5): each replaces the role `lotLineRoles` gives the edge of that lot whose middle is at `at`. */
  lotLineOverrides?: LotLineOverride[];
}

/** A user override of one lot line's role, pinned like any hand edit (SPEC 4.5). */
export interface LotLineOverride { lot: string; at: Pt; role: LotLineRole }

/** A lot line with its role and the setback applied to it (SPEC 7.4). `auto` is the role before any override. */
export interface LotLine { a: Pt; b: Pt; role: LotLineRole; auto: LotLineRole; setback: number; open: boolean }

/** How near an override's point must lie to an edge's middle to name that edge (m): a drafting tolerance, not a standard. */
export const OVERRIDE_MATCH = 0.05;

export interface Lot {
  id: string;
  number: number;
  block: number;
  typology: string;
  kind: TypologyKind;
  zone: string;
  polygon: Polygon;
  envelope: Polygon | null;
  /** Each lot line with its role and setback (SPEC 4.5, 7.4). Empty until the envelope is placed. */
  lines: LotLine[];
  /** The building envelope was cut back to keep off an easement or right-of-way (SPEC 21.13). */
  keptClear?: boolean;
  /** Measured as the ruleset's frontage option says. */
  frontage: number;
  /** Measured along the lot centreline. */
  depth: number;
  area: number;
  corner: boolean;
  units: number;
  /** Merged with a neighbour that fell below a minimum, or took in a leftover piece. */
  merged: boolean;
  /**
   * Took in leftover land over a sliver but under FOLD_MERGE_SHARE of its own area, so it is not counted as merged.
   * Kept so the earlier counting (merged or folded) can still be reported.
   */
  folded?: boolean;
  status: 'pass' | 'relief';
  requirements: Record<string, Requirement>;
  violations: Violation[];
}

export interface MixRow {
  typology: string;
  target: number;
  achieved: number;
  units: number;
  lots: number;
  frontage: number;
}

/**
 * Land in a block that is not a lot: a labelled block for open space, a walkway or later development, or a small remnant.
 * `use` marks a block laid out on purpose: a park block wide enough to use and open to a street, or a walkway
 * joining two streets (see OpenSpaceParams). A block without one is back land.
 */
export interface Remnant { polygon: Polygon; reason: string; kind?: 'block' | 'remnant'; use?: 'park' | 'walkway' | 'landscape' | 'conservation' }

/**
 * When a leftover block counts as a deliberate park or walkway block. Generator parameters (design judgement),
 * not by-law standards: see rulesets/OPEN_QUESTIONS.md.
 */
export interface OpenSpaceParams {
  /** A park block is at least this wide wherever it is used, and opens onto a street for at least `accessWidth` (m). */
  parkMinWidth: number;
  /** A walkway block joins two separate street frontages and is at least this wide (m). */
  walkwayMinWidth: number;
  /** Street frontage a park block needs for access (m). */
  accessWidth: number;
  /** Share of the block's area that must lie within the usable width (the rest is ragged edge). */
  minUsableShare: number;
  /** Street frontage, or public walkway width to a street, a conservation or natural heritage block needs for access (m; maintainer-suggested design default, OPEN_QUESTIONS). */
  conservationAccessWidth: number;
}

export const DEFAULT_OPEN_SPACE_PARAMS: OpenSpaceParams = { parkMinWidth: 20, walkwayMinWidth: 6, accessWidth: 6, minUsableShare: 0.85, conservationAccessWidth: 10 };

export interface LotResult {
  lots: Lot[];
  remnants: Remnant[];
  mix: MixRow[];
  /** Largest gap between achieved and target share, percentage points. */
  maxMixGap: number;
  metrics: { lots: number; units: number; blockArea: number; lotArea: number; unitsPerHa: number };
  violations: Violation[];
  notes: string[];
}

/** A polyline with arc-length lookup. */
interface Path { pts: Pt[]; cum: number[]; length: number }

/** A ray into the block from a point on the frontage. */
interface Ray { p: Pt; n: Pt }

/** A frontage segment of a block, with its inward normal and chain (-1 for none), for the medial line. */
interface Seg { a: Pt; b: Pt; m: Pt; chain: number }

/**
 * A frontage band: one chain of street frontage and the land it serves.
 * `ext` is the chain extended along its end tangents, so end lots take in
 * the land at an irregular block end or along a flanking street.
 */
interface Strip {
  block: number;
  piece: number;
  poly: Polygon[];
  /** The real frontage chain, in ring direction (interior on the left). */
  front: Pt[];
  /** The block has curved frontage (a turning circle, a curved street), so the medial line bends along straight runs too. */
  curved: boolean;
  ext: Path;
  /** Inward normal of each segment of `ext`, and the signed turn at each vertex (left, convex, is positive). */
  normals: Pt[];
  turns: number[];
  /** Usable stretch of `ext` (arc length), and of the measuring line. */
  sLo: number;
  sHi: number;
  measure: Path;
  uLo: number;
  uHi: number;
  /** Rear depth along a ray. */
  rear: (r: Ray) => number;
  /** Does this chain take the corner at its start or end (a flanking street)? */
  cornerStart: boolean;
  cornerEnd: boolean;
  /** Front setback the measuring line is offset by (m). */
  setback: number;
  /** Stretches of the measuring line through a pinch (see squarePinch), with their width square to the side lot lines (m). */
  zones: { u0: number; u1: number; width: number }[];
}

interface Sizing { typology: Typology; width: number; module: number }

interface Slot { s0: number; s1: number; t: Typology; openStart: boolean; openEnd: boolean; merged: boolean; /** Took in a little leftover land, not counted as merged (see Lot.folded). */ folded?: boolean; /** No lot: the land joins the leftover. */ void?: boolean }

/** What a built lot needs to be measured again after it takes in a leftover piece. */
/** Options carried through lot building: the ruleset resolve options and the shape tolerances. */
type BuildOpts = ResolveOptions & {
  shape: ShapeParams;
  /** Right-of-way polygons, to confirm a front lot line really faces a street. */
  row: Polygon[];
  /** Land in each block piece that no band will cut lots from, which a notched lot may take in to square itself up. */
  free?: Map<number, Polygon[]>;
  /** Building-only keep-clear regions (SPEC 21.13), indexed. */
  keepClear?: PolygonIndex;
};

interface EnvelopeResult { envelope: Polygon | null; lines: LotLine[]; keptClear: boolean; extra: Record<string, Requirement> }

interface Built { lot: Lot; short: boolean; /** Makes the building envelope, once the lot is final. */ envelope: (overrides?: readonly LotLineOverride[]) => EnvelopeResult; /** Failed a shape rule (landlocked, neck, spike, wedge) rather than a size standard. */ shapeBad: boolean; strip: Strip; slot: Slot; u0: number; u1: number; corner: boolean; /** Area before any leftover was folded in (m²). */ base?: number; /** Took in a hairline tail, so keeps its vertices (see straighten). */ tail?: boolean }

interface Design {
  /** Depth the band stops at when the block is deep (m). */
  target: number;
  /** Deepest lot (m). */
  max: number;
  ratio: number;
  setback: number;
}

/** Largest a lot may grow by folding in leftover pieces, as a multiple of its laid-out area. A layout choice, not a standard. */
const FOLD_GROWTH = 1.5;
/** Bands shallower on average than this share of the target depth get no lots: their land is folded into neighbours or labelled. A layout choice, not a standard. */
const SHALLOW = 0.5;
const PROBE = 0.05;                  // how far inside a frontage edge to test which band owns it (m)
/** A run of more lots than this loses one lot, its width spread over the rest, before a short lot is merged; a shorter run would leave its lots oversized. A layout choice, not a standard. */
const RESPREAD_MIN = 3;
/** Margin on the width moved into a short lot from its neighbours, so one nudge usually clears it. */
const NUDGE = 1.1;
/** Mitred offsets on a curve differ from true distance by millimetres (m). */
const REACH_TOLERANCE = 0.05;
const FAR = 1e4;                     // length used to extend construction lines (m)
/** Frontage counts as facing a ray when its normal is more than about 107 degrees from the ray: opposite streets, not a corner. A geometric test, not a standard. */
const FACING = 0.3;
/** Widening a short lot: tries before it is merged instead (a lot short of a size standard, of a shape rule), and the share of its width a shape fix asks for at least. Search settings. */
const SIZE_TRIES = 3;
const SHAPE_TRIES = 2;
const SHAPE_NUDGE = 0.15;
/** A run of frontage counts as straight while it turns less than this (radians): a drawing tolerance. */
const STRAIGHT_TURN = Math.PI / 18;
/** Block outline edges shorter than this (m) are dropped when finding frontage chains: a drawing tolerance. */
const MICRO_EDGE = 1e-4;
/** Rays along a straight run of frontage at most this far apart (m), so the rear follows the medial line: a drawing tolerance. */
const RAY_STEP = 4;
/** Consecutive frontage edges turning less than this (radians, and more than nothing) are a sampled curve: a turning circle or a curved street. */
const CURVE_TURN = Math.PI / 6;
/** Convex turn within a corner's arc length that makes a pinch, where side lot lines would converge (see frontChains). A geometric setting, not a standard. */
const PINCH_TURN = Math.PI / 6;
/** The by-law reading of a lot's lines agrees with the chain reading when their frontages differ by less than this share. A tolerance, not a standard. */
const BYLAW_AGREE = 0.005;
/** Reflex corners are filled with rays at most this far apart (radians): a drawing tolerance. */
const FAN_STEP = Math.PI / 18;
/** Notches in a frontage line: a detour no longer than NOTCH (m), at least NOTCH_MIN, whose ends are closer than NOTCH_RATIO of its length. Drawing tolerances. */
const NOTCH = 3, NOTCH_MIN = 0.5, NOTCH_RATIO = 0.8;
/** A chain's end extension at a street corner turns square to the street across by at most this (radians): a drawing choice. */
/** How far past the end of a back edge a ray may pass and still count as reaching it (m): a drawing tolerance. */
const BACK_SLACK = 2;

/**
 * The lot depth the fabric aims for: the deepest target depth among the typologies in the mix,
 * else the design default `lotDepth`, never past the maximum depth. The street proposers use the
 * same depth (SPEC 7.3), so block depth follows the lot typology rather than a pattern preset.
 */
export function designLotDepth(typologies: readonly Pick<Typology, 'share' | 'targetDepth'>[], lotDepth: number | undefined, maxDepth = Infinity): number {
  const depths = typologies.filter((t) => t.share > 0).map((t) => t.targetDepth).filter((d): d is number => typeof d === 'number' && d > 0);
  return Math.min(maxDepth, depths.length ? Math.max(...depths) : lotDepth ?? maxDepth);
}

export function generateLots(input: LotInput): LotResult {
  const { rules, mode, typologies } = input;
  const keepClear = (input.buildingKeepClear ?? []).filter((p) => p.outer.length >= 3);
  const opts: BuildOpts = { ...(input.resolveOptions ?? {}), shape: { ...DEFAULT_SHAPE_PARAMS, ...input.shape }, row: input.row, ...(keepClear.length ? { keepClear: polygonIndex(keepClear) } : {}) };
  const openSpace: OpenSpaceParams = { ...DEFAULT_OPEN_SPACE_PARAMS, ...input.openSpace };
  const notes: string[] = [];
  const rowUnion = union(input.row);
  const active = typologies.filter((t) => t.share > 0);
  const totalShare = active.reduce((s, t) => s + t.share, 0) || 1;
  const target = new Map(typologies.map((t) => [t.id, Math.max(0, t.share) / totalShare]));
  const settings = effectiveSettings(rules, opts.settings);
  const atLotLine = settings.frontageMeasurement === 'front-lot-line';

  const frontSet = Math.max(0, ...active.map((t) => param(rules, 'lot.setback.front.min', { zone: t.zone, neighbourAverage: 0 }, mode, opts, t.id).value));
  const maxDepth = input.maxLotDepth ?? Infinity;
  const targetDepth = designLotDepth(typologies, input.lotDepth, maxDepth);
  const relief = mode === 'relief';
  const design: Design = { target: targetDepth, max: maxDepth, ratio: input.maxDepthRatio ?? Infinity, setback: atLotLine ? 0 : frontSet };
  // The smallest lot any active typology may have: leftover pieces below it are folded into lots where they can be.
  const minLotArea = Math.min(...active.map((t) => {
    const f = resolve(rules, 'lot.frontage.min', inputsFor(t), { settings: opts.settings });
    return resolve(rules, 'lot.area.min', { ...inputsFor(t), frontageRequired: f.value }, { settings: opts.settings }).value;
  }));
  const minFrontage = Math.min(...active.map((t) => resolve(rules, 'lot.frontage.min', inputsFor(t), { settings: opts.settings }).value));

  // Blocks, less any pinned lots.
  const pieces: { block: number; poly: Polygon }[] = [];
  const exclusions = (input.exclusions ?? []).filter((p) => p.outer.length >= 3);
  input.blocks.forEach((b, bi) => {
    const open = exclusions.length ? subtractNear([b], exclusions) : [b];
    const usable = input.pinned?.length ? difference(open, input.pinned) : open;
    for (const poly of usable) if (polygonArea(poly) >= 1e-6) pieces.push({ block: bi + 1, poly });
  });

  const achieved = new Map<string, number>(typologies.map((t) => [t.id, 0]));
  const built: Built[][] = pieces.map(() => []);

  /** Allocate typology modules along each strip (longest first, so long runs set the mix), then cut. */
  const layout = (strips: Strip[]) => {
    const pending: { strip: Strip; slots: Slot[] }[] = [];
    const order = [...strips].sort((a, b) => (b.uHi - b.uLo) - (a.uHi - a.uLo));
    for (const strip of order) {
      const len = strip.uHi - strip.uLo;
      if (len <= 1e-6 || !active.length) continue;
      const depth = totalArea(strip.poly) / len;
      // A sliver left between deeper bands (a short run between two court stems) is no place for a lot.
      if (Number.isFinite(design.target) && depth < SHALLOW * design.target) continue;
      const sizing = active.map((t) => size(t, depth, design.ratio, rules, mode, opts));
      // A corner lot is widened by the flanking street setback, less the interior side yard it replaces.
      const extraStart = strip.cornerStart ? cornerWidening(active, rules, opts) : 0;
      const extraEnd = strip.cornerEnd ? cornerWidening(active, rules, opts) : 0;
      // A pinch stretch (see squarePinch) is laid out on its own, by its width across the side lot lines; one
      // narrower than any lot stays part of the run beside it.
      const narrowest = Math.min(...sizing.map((z) => z.width));
      const zones = strip.zones.filter((z) => z.width >= narrowest).map((z) => ({ u0: z.u0 - strip.uLo, u1: z.u1 - strip.uLo, width: z.width })).sort((a, b) => a.u0 - b.u0);
      const runs: { from: number; to: number; width?: number }[] = [];
      let at = 0;
      for (const z of zones) {
        if (z.u0 > at + 1e-6) runs.push({ from: at, to: z.u0 });
        runs.push({ from: Math.max(at, z.u0), to: z.u1, width: z.width });
        at = z.u1;
      }
      if (len > at + 1e-6) runs.push({ from: at, to: len });
      const slots: Slot[] = [];
      runs.forEach((run, ri) => {
        const eStart = ri === 0 ? extraStart : 0, eEnd = ri === runs.length - 1 ? extraEnd : 0;
        // Along the measuring line, or square to the side lot lines through a pinch.
        const span = run.to - run.from, scale = run.width ? span / run.width : 1;
        const avail = (run.width ?? span) - eStart - eEnd;
        const own: Slot[] = [];
        let s = 0;
        for (;;) {
          const remaining = avail - s;
          const total = [...achieved.values()].reduce((a, v) => a + v, 0);
          const deficit = (t: Typology) => (target.get(t.id) ?? 0) - (total ? (achieved.get(t.id) ?? 0) / total : 0);
          const pick = sizing.map((z) => ({ z, n: moduleFor(z, remaining) })).filter((c) => c.n > 0).sort((a, b) => deficit(b.z.typology) - deficit(a.z.typology))[0];
          if (!pick) break;
          const { z, n } = pick;
          for (let k = 0; k < n; k++) {
            const detached = z.typology.kind === 'detached';
            own.push({ s0: s + k * z.width, s1: s + (k + 1) * z.width, t: z.typology, openStart: detached || k === 0, openEnd: detached || k === n - 1, merged: false });
          }
          achieved.set(z.typology.id, (achieved.get(z.typology.id) ?? 0) + (input.mixBasis === 'frontage' ? n * z.width : n));
          s += n * z.width;
        }
        if (!own.length) return;
        // Spread the remainder evenly, so no lot along the run is a leftover runt; corner lots keep their extra width.
        const extra = (avail - s) / own.length;
        let shift = 0;
        own.forEach((sl, k) => {
          sl.s0 += shift + (k > 0 ? eStart : 0);
          shift += extra;
          sl.s1 += shift + eStart + (k === own.length - 1 ? eEnd : 0);
          if (input.mixBasis === 'frontage') achieved.set(sl.t.id, (achieved.get(sl.t.id) ?? 0) + extra);
          sl.s0 = run.from + sl.s0 * scale;
          sl.s1 = run.from + sl.s1 * scale;
        });
        // A run that came out empty leaves its land to the lot beside it.
        if (slots.length && slots[slots.length - 1]!.s1 < own[0]!.s0 - 1e-9) slots[slots.length - 1]!.s1 = own[0]!.s0;
        else if (!slots.length) own[0]!.s0 = 0;
        slots.push(...own);
      });
      if (!slots.length) continue;
      slots[slots.length - 1]!.s1 = len;
      // Slot positions are along the measuring line: move them to its usable stretch.
      for (const sl of slots) { sl.s0 += strip.uLo; sl.s1 += strip.uLo; }
      pending.push({ strip, slots });
    }
    // Land no band will cut lots from: a lot notched by it can take it in.
    const free = new Map<number, Polygon[]>();
    for (const i of new Set(pending.map((p) => p.strip.piece))) {
      free.set(i, difference([pieces[i]!.poly], [...built[i]!.map((b) => b.lot.polygon), ...pending.filter((p) => p.strip.piece === i).flatMap((p) => p.strip.poly)]).filter((q) => polygonArea(q) > 1e-6));
    }
    opts.free = free;
    for (const p of pending) {
      const memo = new Map<string, Built>();
      const recut = () => cutStrip(p.strip, p.slots, rules, mode, opts, memo);
      let cut = recut();
      const widened = new Map<Slot, number>();
      // As-of-right never leaves a short lot. First widen it into the slack of its neighbours (side lines
      // converge where a court stem meets its bulb); failing that, merge it into a neighbour. Re-cut each time.
      for (let guard = 0; mode !== 'relief' && guard < 4 * p.slots.length; guard++) {
        const bad = cut.findIndex((b) => b.short);
        if (bad < 0) break;
        const b = cut[bad]!, w = p.slots[bad]!.s1 - p.slots[bad]!.s0;
        const reqF = b.lot.requirements.frontage?.value ?? 0, reqA = b.lot.requirements.area?.value ?? 0;
        let need = NUDGE * Math.max(reqF - b.lot.frontage, b.lot.area > 0 ? (reqA / b.lot.area - 1) * w : w, 0) + 1e-3;
        const slack = (k: number) => {
          const o = cut[k];
          if (!o || o.short) return 0;
          const ow = p.slots[k]!.s1 - p.slots[k]!.s0;
          const f = o.lot.frontage - (o.lot.requirements.frontage?.value ?? 0);
          const a = o.lot.area > 0 ? (1 - (o.lot.requirements.area?.value ?? 0) / o.lot.area) * ow : 0;
          return Math.max(0, Math.min(f, a) / NUDGE);
        };
        // Take the width from the nearest lots that can spare it, along the whole run if need be, by moving
        // every side line between them. A lot short of a shape rule gets a couple of tries before it is merged.
        const gives = p.slots.map((_, k) => (k === bad ? 0 : slack(k)));
        const tries = widened.get(p.slots[bad]!) ?? 0;
        if (b.shapeBad) {
          const wv = b.lot.violations.find((v) => v.ruleId === 'lot.shape.width.min');
          need = Math.max(need, wv ? NUDGE * (wv.required - wv.provided) : 0, SHAPE_NUDGE * w);
        }
        const take = (b.shapeBad ? tries < SHAPE_TRIES : tries < SIZE_TRIES) && gives.reduce((a, v) => a + v, 0) >= need ? spread(gives, bad, need) : null;
        if (take) {
          widened.set(p.slots[bad]!, tries + 1);
          const before = p.slots.map((x) => [x.s0, x.s1] as const);
          // Side line between slot k and k+1 moves by the width passed across it toward the short lot.
          let moved = 0;
          for (let k = 0; k < bad; k++) { moved += take[k]!; p.slots[k]!.s1 -= moved; p.slots[k + 1]!.s0 -= moved; }
          moved = 0;
          for (let k = p.slots.length - 1; k > bad; k--) { moved += take[k]!; p.slots[k]!.s0 += moved; p.slots[k - 1]!.s1 += moved; }
          const next = recut();
          // Keep the move only if no lot that complied falls short.
          if (next.every((x, k) => !x.short || cut[k]!.short)) { cut = next; continue; }
          for (let k = 0; k < p.slots.length; k++) { p.slots[k]!.s0 = before[k]![0]; p.slots[k]!.s1 = before[k]![1]; }
        }
        if (p.slots.length < 2) break;
        // Rather than double one lot, take one lot out of the run and spread its width evenly over the rest,
        // so the run stays a row of like lots; kept only if fewer lots then fall short.
        if (p.slots.length > RESPREAD_MIN) {
          const before = p.slots.map((x) => ({ ...x }));
          const lo = p.slots[0]!.s0, hi = p.slots[p.slots.length - 1]!.s1;
          p.slots.splice(bad, 1);
          const wsum = p.slots.reduce((a, x) => a + (x.s1 - x.s0), 0);
          let x0 = lo;
          for (const sl of p.slots) { const w = ((sl.s1 - sl.s0) * (hi - lo)) / wsum; sl.s0 = x0; sl.s1 = x0 + w; x0 += w; }
          const next = recut();
          if (next.filter((x) => x.short).length < cut.filter((x) => x.short).length) { cut = next; continue; }
          p.slots.splice(0, p.slots.length, ...before);
        }
        // Merge with the neighbour it shares the longest edge with.
        const prev = bad > 0 ? sharedLength(b.lot.polygon, cut[bad - 1]!.lot.polygon) : -1;
        const next = bad + 1 < p.slots.length ? sharedLength(b.lot.polygon, cut[bad + 1]!.lot.polygon) : -1;
        const i = next >= prev ? bad : bad - 1;
        const keep = bad === i ? p.slots[i + 1]! : p.slots[i]!;
        const pair = p.slots.slice(i, i + 2);
        p.slots.splice(i, 2, { s0: p.slots[i]!.s0, s1: p.slots[i + 1]!.s1, t: keep.t, openStart: p.slots[i]!.openStart, openEnd: p.slots[i + 1]!.openEnd, merged: true });
        const merged = recut();
        // A short lot that is still short when merged would only spoil its neighbour: leave its land
        // out instead, to join the lot behind or a labelled block.
        if (merged[i]!.short && !pair.some((x) => x.void)) {
          p.slots.splice(i, 1, ...pair);
          p.slots[bad] = { ...p.slots[bad]!, void: true };
          cut = recut();
          continue;
        }
        cut = merged;
      }
      // The design ratio, likewise: widen a lot that came out too deep for its width, where its neighbours can spare it.
      const narrow = (b: Built) => !b.short && b.lot.frontage > 0 && b.lot.depth / b.lot.frontage > design.ratio;
      for (let guard = 0; Number.isFinite(design.ratio) && guard < 2 * p.slots.length; guard++) {
        const bad = cut.findIndex(narrow);
        if (bad < 0) break;
        const b = cut[bad]!;
        const need = NUDGE * (b.lot.depth / design.ratio - b.lot.frontage) + 1e-3;
        const spare = (k: number) => {
          const o = cut[k];
          if (!o || o.short || narrow(o)) return 0;
          const ow = p.slots[k]!.s1 - p.slots[k]!.s0;
          const f = o.lot.frontage - Math.max(o.lot.requirements.frontage?.value ?? 0, o.lot.depth / design.ratio);
          const a = o.lot.area > 0 ? (1 - (o.lot.requirements.area?.value ?? 0) / o.lot.area) * ow : 0;
          return Math.max(0, Math.min(f, a) / NUDGE);
        };
        const left = spare(bad - 1), right = spare(bad + 1);
        if (left + right < need) break;
        const fromLeft = need * left / (left + right), fromRight = need - fromLeft;
        if (bad > 0) { p.slots[bad]!.s0 -= fromLeft; p.slots[bad - 1]!.s1 -= fromLeft; }
        if (bad + 1 < p.slots.length) { p.slots[bad]!.s1 += fromRight; p.slots[bad + 1]!.s0 += fromRight; }
        const next = recut();
        if (next.some((x) => x.short) && !cut.some((x) => x.short)) { // undo a nudge that broke a standard
          if (bad > 0) { p.slots[bad]!.s0 += fromLeft; p.slots[bad - 1]!.s1 += fromLeft; }
          if (bad + 1 < p.slots.length) { p.slots[bad]!.s1 -= fromRight; p.slots[bad + 1]!.s0 -= fromRight; }
          break;
        }
        cut = next;
      }
      for (const b of cut) if (b.lot.polygon.outer.length >= 3) built[p.strip.piece]!.push(b);
      // What this band left uncut is free for the bands after it; what its lots took in is not.
      const lots = cut.filter((b) => b.lot.polygon.outer.length >= 3 && (!b.short || mode === 'relief')).map((b) => b.lot.polygon);
      free.set(p.strip.piece, difference(union(free.get(p.strip.piece) ?? [], difference(p.strip.poly, lots)), lots).filter((q) => polygonArea(q) > 1e-6));
    }
  };

  // Pass 1: the frontage bands of every block.
  const strips: Strip[] = [];
  pieces.forEach((pc, i) => strips.push(...stripsOf(pc.poly, rowUnion, pc.block, i, design)));
  layout(strips);

  // Pass 2: leftover land with enough street frontage for a lot of its own (a short run, an irregular end).
  const leftover = (i: number) => difference([pieces[i]!.poly], built[i]!.filter((b) => !b.short || mode === 'relief').map((b) => b.lot.polygon)).filter((p) => polygonArea(p) > 1e-9);
  const second: Strip[] = [];
  pieces.forEach((pc, i) => {
    for (const part of leftover(i)) {
      if (polygonArea(part) < minLotArea) continue;
      for (const s of stripsOf(part, rowUnion, pc.block, i, design)) if (s.uHi - s.uLo >= minFrontage) second.push(s);
    }
  });
  layout(second);

  // Lots still short after merging are dropped, so their land joins the leftover.
  if (mode !== 'relief') built.forEach((list, i) => { built[i] = list.filter((b) => !b.short); });
  const lotsBefore = built.map((list) => list.map((b) => b.lot.polygon));
  // Straighten the lots now, so the leftover is cut from them as they will be drawn (see straighten below).
  straighten(built.flat().map((b) => b.lot), pieces.map((pc) => pc.poly));

  // Leftover pieces: fold small ones into a touching lot if it still complies, else label them.
  // A piece beyond the maximum lot depth from every street stays out of the lots.
  const reach = Number.isFinite(design.max) ? offset(rowUnion, design.max + REACH_TOLERANCE) : null;
  const withinReach = (part: Polygon) => !reach || totalArea(difference([part], reach)) < 1e-3;
  const remnants: Remnant[] = [];
  // Land left behind the lots within the maximum depth deepens the lots it lies behind, each taking what lies
  // between its own side lot lines carried on, so a strip of back land becomes a little more depth for a row
  // of lots rather than a merged lot or a sliver.
  pieces.forEach((_, i) => {
    for (const part of leftover(i)) if (polygonArea(part) >= SLIVER_AREA) spreadInto(part, built[i]!, rowUnion, design, rules, mode, opts);
  });
  pieces.forEach((pc, i) => {
    const local: Remnant[] = [];
    const parts = leftover(i).sort((a, b) => polygonArea(a) - polygonArea(b));
    for (const part of parts) {
      const area = polygonArea(part);
      if (area < minLotArea && !thin(part) && withinReach(part) && foldInto(part, built[i]!, rowUnion, design, rules, mode, opts)) continue;
      // A small piece that no lot can take within its growth limit may still join one that keeps every rule.
      // Beyond the reach of the street line but within a lot's maximum depth along its centreline (behind a pie lot), likewise.
      if (area < minLotArea && area >= SLIVER_AREA && !thin(part) && foldInto(part, built[i]!, rowUnion, design, rules, mode, opts, Infinity)) continue;
      // A crumb of the boolean cutting goes to settle as dust, which joins it to whatever it touches.
      if (area < CRUMB) { local.push({ polygon: part, kind: 'remnant', reason: REMNANT }); continue; }
      // Frontage too short for any lot counts as none: the piece is back land.
      const fronting = part.outer.reduce((sum, a, k) => {
        const b = part.outer[(k + 1) % part.outer.length]!;
        return sum + (fronts(a, b, rowUnion, true) ? Math.hypot(b.x - a.x, b.y - a.y) : 0);
      }, 0) >= minFrontage;
      if (area >= minLotArea) {
        const use = openSpaceUse(part, rowUnion, openSpace);
        if (use) {
          local.push({
            polygon: part, kind: 'block', use,
            reason: use === 'park'
              ? `Park block: at least ${openSpace.parkMinWidth} m wide and open to a street. Lay out as a park or open space.`
              : `Walkway block: joins two streets and is at least ${openSpace.walkwayMinWidth} m wide.`,
          });
          continue;
        }
        local.push({
          polygon: part, kind: 'block',
          reason: fronting
            ? 'Block: frontage too short or irregular for a lot. Use as a park, walkway or future development block.'
            : BACK_LAND,
        });
      } else {
        local.push({ polygon: part, kind: 'remnant', reason: REMNANT });
      }
    }
    // Nothing is left without frontage or a public purpose (SPEC 7.3 item 5): leftovers go to lots or blocks.
    remnants.push(...settle(local, built[i]!, lotsBefore[i]!, rowUnion, openSpace, design, rules, mode, opts, minLotArea, pc.poly));
  });

  // The validity gate (SPEC 7.3): a lot that still fails a frontage, area or shape rule, or has a jagged side or rear
  // lot line, gives its land to its neighbours (each taking it only within every rule) or, failing that, the land is
  // held as a block on the street. One lot fewer, never an invalid lot.
  const gate = () => pieces.forEach((_, i) => {
    for (let guard = 0; guard < 4 * built[i]!.length + 4; guard++) {
      const bad = built[i]!.findIndex((b) => lotFailsGate(b.lot, input.row, WORKING_VALIDITY_PARAMS, mode === 'relief'));
      if (bad < 0) break;
      const freed = built[i]![bad]!.lot.polygon;
      built[i]!.splice(bad, 1);
      lotsBefore[i]!.splice(bad, 1);
      remnants.push(...settle([{ polygon: freed, kind: 'remnant', reason: REMNANT }], built[i]!, lotsBefore[i]!, rowUnion, openSpace, design, rules, mode, opts, minLotArea, pieces[i]!.poly));
    }
  });
  gate();

  // Park access (SPEC 22.1): a park block is reached from a public street, by its own frontage (openSpaceUse) or
  // through a public walkway block that fronts one. A block wide enough for a park with neither stays a block.
  for (const r of remnants) {
    if (r.kind !== 'block' || r.use || usableShare(r.polygon, openSpace.parkMinWidth) < openSpace.minUsableShare) continue;
    const viaWalkway = remnants.some((w) => w.use === 'walkway' && sharedLength(r.polygon, w.polygon) >= openSpace.accessWidth);
    if (viaWalkway) {
      r.use = 'park';
      r.reason = `Park block: at least ${openSpace.parkMinWidth} m wide, reached from a street through a public walkway block. Lay out as a park or open space.`;
    } else if (r.reason === BACK_LAND) {
      r.reason = `${NO_PUBLIC_ACCESS} Use as a future development block, or add a street or a public walkway to it.`;
    }
  }

  // Each side lot line as one edge: drop straight-through vertices, moving the same point in every neighbour so edges stay shared.
  straighten([...built.flatMap((list) => list.map((b) => b.lot)), ...remnants], pieces.map((pc) => pc.poly), true, new Set(built.flat().filter((b) => b.tail).map((b) => b.lot)));
  // A lot whose corner moved onto a neighbour's straightened line is measured again as drawn.
  built.forEach((list, i) => list.forEach((b, k) => {
    const was = lotsBefore[i]![k]!.outer, now = b.lot.polygon.outer;
    if (was.length === now.length && was.every((q, j) => q.x === now[j]!.x && q.y === now[j]!.y)) return;
    const again = buildLot(b.strip, { ...b.slot, merged: b.lot.merged }, b.lot.polygon, b.u0, b.u1, b.corner, rules, mode, opts);
    list[k] = { ...b, lot: again.lot };
  }));
  // Measured as drawn, a lot can fail where it passed before straightening: the gate holds again.
  gate();
  const despikeAll = (blocks: boolean) => {
    for (const list of built) for (let k = 0; k < list.length; k++) {
      const ring = despike(list[k]!.lot.polygon.outer);
      if (ring.length !== list[k]!.lot.polygon.outer.length) list[k] = { ...list[k]!, lot: { ...list[k]!.lot, polygon: { outer: ring, holes: list[k]!.lot.polygon.holes } } };
    }
    if (blocks) for (const r of remnants) { const ring = despike(r.polygon.outer); if (ring.length !== r.polygon.outer.length) r.polygon = { outer: ring, holes: r.polygon.holes }; }
  };
  // Outlines are cleaned before the last pass, so a block cannot pass for fronting through a spike of no width.
  // Polygons as measured, so lots the last passes reshape (by a lattice step or a joined crumb) are measured again.
  const measured = new WeakMap<object, Polygon>();
  for (const b of built.flat()) measured.set(b.slot, b.lot.polygon);
  despikeAll(true);
  const latticeClean = (whole = false) => {
    // Each lot stays inside its block: the lattice wobble of a straightened edge past the block line is cut off.
    pieces.forEach((pc, i) => {
      const list = built[i]!;
      for (let k = 0; k < list.length; k++) {
        const p = list[k]!.lot.polygon;
        const cut = intersection([p], [pc.poly]).sort((x, y) => polygonArea(y) - polygonArea(x));
        if (cut.length < 1 || polygonArea(p) - polygonArea(cut[0]!) > CRUMB || polygonArea(p) - polygonArea(cut[0]!) <= 0) continue;
        list[k] = { ...list[k]!, lot: { ...list[k]!.lot, polygon: { outer: despike(cut[0]!.outer), holes: cut[0]!.holes } } };
      }
    });
    // Neighbours that each cut a shared line on Clipper's lattice can overlap by a lattice sliver: the later one gives
    // it up, so the partition has no overlaps.
    pieces.forEach((pc, i) => {
      const list = built[i]!;
      const mine = remnants.filter((r) => totalArea(intersection([r.polygon], [pc.poly])) > polygonArea(r.polygon) / 2);
      const items: { get: () => Polygon; set: (p: Polygon) => void }[] = [
        ...list.map((_, k) => ({ get: () => list[k]!.lot.polygon, set: (p: Polygon) => { list[k] = { ...list[k]!, lot: { ...list[k]!.lot, polygon: p } }; } })),
        ...mine.map((r) => ({ get: () => r.polygon, set: (p: Polygon) => { r.polygon = p; } })),
      ];
      const box = items.map((it) => bounds(it.get().outer));
      for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
        const A = box[a]!, B = box[b]!;
        if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY) continue;
        const ov = totalArea(intersection([items[a]!.get()], [items[b]!.get()]));
        if (ov <= 0 || (!whole && ov > CRUMB)) continue;
        // In the last clean-up an overlap of any size goes: a block gives it up to a lot, else the later lot does.
        const [keep, give] = whole && b >= list.length && a < list.length ? [a, b] : whole && a >= list.length && b < list.length ? [b, a] : [a, b];
        const tryCut = (keep: number, give: number) => {
          const pb = items[give]!.get();
          const cut = difference([pb], [items[keep]!.get()]).sort((x, y) => polygonArea(y) - polygonArea(x));
          if (!cut.length || totalArea(cut.slice(1)) > CRUMB || (!whole && polygonArea(pb) - polygonArea(cut[0]!) > CRUMB)) return null;
          const poly = { outer: despike(cut[0]!.outer), holes: cut[0]!.holes };
          const g = give < list.length ? list[give]! : null;
          const bad = whole && !!g && lotFailsGate(buildLot(g.strip, { ...g.slot, merged: g.lot.merged, folded: g.lot.folded }, poly, g.u0, g.u1, g.corner, rules, mode, opts).lot, input.row, WORKING_VALIDITY_PARAMS, relief);
          return { give, poly, bad };
        };
        // Where giving it up would cut the one in two, or fail the lot, the other gives it up.
        const first = tryCut(keep, give);
        const pick = !whole || (first && !first.bad) ? first : [first, tryCut(give, keep)].filter((x) => x !== null).sort((x, y) => Number(x!.bad) - Number(y!.bad))[0] ?? null;
        if (pick) items[pick.give]!.set(pick.poly);
      }
      // The lattice gaps these cuts open, and any left before, join the lot or block beside them.
      const gaps = difference([pc.poly], [...list.map((x) => x.lot.polygon), ...mine.map((r) => r.polygon)]).filter((q) => polygonArea(q) > 0 && polygonArea(q) < CRUMB);
      if (gaps.length) {
        const homes = [...mine];
        absorbDust(gaps, list, homes, pc.poly);
        mine.forEach((r, k) => { r.polygon = homes[k]!.polygon; });
      }
    });
  };
  latticeClean();
  // The partition is exact (SPEC 7.3): every lot and block stays inside its block, and the lattice crumbs the boolean
  // operations leave between them join their neighbours.
  // Each piece of leftover land belongs to the block piece that holds most of it, so none is passed over.
  const ownerOf = (r: Remnant) => {
    let best = -1, most = 0;
    pieces.forEach((pc, j) => { const a = totalArea(intersection([r.polygon], [pc.poly])); if (a > most) { most = a; best = j; } });
    // Land outside every piece (a corner the pieces were cut without) goes with the piece it touches most.
    if (best < 0) pieces.forEach((pc, j) => { const a = totalArea(intersection(offset([r.polygon], LATTICE_BRIDGE), [pc.poly])); if (a > most) { most = a; best = j; } });
    if (best < 0) built.forEach((list, j) => { if (list.some((b) => touches(r.polygon, b.lot.polygon))) best = j; });
    return best;
  };
  // A ring that pinches to a point is two pieces of land: each is settled on its own.
  const normalise = () => {
    for (let k = remnants.length - 1; k >= 0; k--) {
      const r = remnants[k]!, parts = union([r.polygon]).filter((q) => polygonArea(q) > 0);
      if (parts.length < 2) continue;
      // Crumbs and hairlines among the parts join the lots beside them; the rest are pieces of land.
      const land = parts.filter((q) => polygonArea(q) >= SLIVER_AREA && !thin(q));
      const crumbs = parts.filter((q) => !land.includes(q));
      remnants.splice(k, 1, ...land.map((q) => ({ ...r, polygon: q })));
      for (const q of crumbs) {
        const j = ownerOf({ ...r, polygon: q });
        if (j < 0) continue;
        const left = absorbDust([q], built[j]!, [], pieces[j]!.poly);
        for (const x of left) if (polygonArea(x) >= CRUMB) remnants.push({ ...r, polygon: x });
      }
    }
  };
  const reconcile = () => { normalise(); reconcileEach(); };
  const reconcileEach = () => pieces.forEach((pc, i) => {
    const owners = new Map<Polygon, number>();
    const inPiece = (r: Remnant) => { if (!owners.has(r.polygon)) owners.set(r.polygon, ownerOf(r)); return owners.get(r.polygon) === i; };
    // A sliver labelled as a block (no neighbour could take it whole) is dust here too.
    const specks = remnants.filter((r) => !r.use && polygonArea(r.polygon) < SLIVER_AREA && inPiece(r));
    for (const r of specks) remnants.splice(remnants.indexOf(r), 1);
    const at = remnants.map((r, k) => (inPiece(r) ? k : -1)).filter((k) => k >= 0);
    const mine = at.map((k) => remnants[k]!);
    const crumbs = difference([pc.poly], [...built[i]!.map((b) => b.lot.polygon), ...remnants.map((r) => r.polygon)]).filter((q) => polygonArea(q) > 0 && (polygonArea(q) < CRUMB || thin(q) || polygonArea(q) < SLIVER_AREA));
    const kept = absorbDust([...crumbs, ...specks.map((r) => r.polygon)], built[i]!, mine, pc.poly);
    at.forEach((k, m) => { remnants[k] = mine[m]!; });
    for (const q of kept) if (polygonArea(q) >= CRUMB) remnants.push({ polygon: q, kind: 'block', reason: BACK_LAND });
    // A piece left without frontage joins a touching park, walkway or fronting block (settled in another pass), across
    // a lattice gap if need be; failing that, the lot beside it gives up its land and the two become a block on the
    // street (one lot fewer, never an orphan).
    const fronting = (r: Remnant) => !!r.use || (r.kind === 'block' && blockFrontage(r.polygon, rowUnion) >= openSpace.accessWidth);
    // A hairline block is no block, whatever it fronts or is labelled: it goes the same way.
    for (const r of remnants.filter((x) => inPiece(x) && (!fronting(x) || thin(x.polygon)))) {
      const homes = remnants.filter((x) => x !== r && fronting(x));
      // A hairline or speck may also join a lot beside it: it changes no frontage, depth or shape rule.
      const dusty = thin(r.polygon) || polygonArea(r.polygon) < SLIVER_AREA;
      // A hairline on the line between two pieces may sit against the lots of the next piece instead.
      const absorbed = !absorbDust([r.polygon], dusty ? built[i]! : [], homes, pc.poly).length
        || (dusty && built.some((list, j) => j !== i && list.some((b) => touches(r.polygon, b.lot.polygon)) && !absorbDust([r.polygon], list, [], union([pieces[j]!.poly], [r.polygon])[0] ?? pieces[j]!.poly).length));
      if (absorbed) {
        remnants.splice(remnants.indexOf(r), 1);
        // absorbDust replaced entries of `homes`; carry them back by position.
        let h = 0;
        for (let k = 0; k < remnants.length; k++) if (remnants[k] !== r && fronting(remnants[k]!)) remnants[k] = homes[h++] ?? remnants[k]!;
        continue;
      }
      const taken = () => [...built.flat().map((b) => b.lot.polygon), ...remnants.filter((x) => x !== r).map((x) => x.polygon), ...rowUnion];
      // Whole, it joins a fronting block beside it (a block held for future development first, then a park or walkway).
      const host = remnants.filter((x) => x !== r && fronting(x) && touches(r.polygon, x.polygon)).sort((x, y) => Number(!!x.use) - Number(!!y.use))
        .map((x) => ({ x, j: bridgedUnion(x.polygon, r.polygon, taken().filter((q) => q !== x.polygon), pc.poly) })).find((h) => h.j);
      if (host) {
        host.x.polygon = host.j!.poly;
        remnants.splice(remnants.indexOf(r), 1);
        if (host.j!.rest.length) { const home = [host.x]; absorbDust(host.j!.rest, built[i]!, home, pc.poly); host.x.polygon = home[0]!.polygon; }
        continue;
      }
      // The lot beside it gives up its land and the two become a block on the street, joined across a lattice gap
      // if need be (one lot fewer, never an orphan).
      // A lot beside it, in this block piece or the next, takes it in whole where it keeps every rule.
      const order = [i, ...pieces.map((_, j) => j).filter((j) => j !== i)];
      if (order.some((j) => built[j]!.some((b) => touches(r.polygon, b.lot.polygon)) && foldInto(r.polygon, built[j]!, rowUnion, design, rules, mode, opts, Infinity, true))) {
        remnants.splice(remnants.indexOf(r), 1);
        continue;
      }
      let u: { poly: Polygon; rest: Polygon[] } | null = null, lot = -1, at = i;
      for (const j of order) {
        const within = j === i ? pc.poly : union([pieces[j]!.poly], [r.polygon])[0] ?? pieces[j]!.poly;
        for (const k of built[j]!.map((b, k) => k).filter((k) => touches(r.polygon, built[j]![k]!.lot.polygon))) {
          const got = bridgedUnion(built[j]![k]!.lot.polygon, r.polygon, taken().filter((q) => q !== built[j]![k]!.lot.polygon), within);
          // Measured as the gate measures it: the run of its outline along the right-of-way.
          if (got && skinFrontage(got.poly, rowUnion) >= openSpace.accessWidth) { u = got; lot = k; at = j; break; }
        }
        if (u) break;
      }
      if (!u) {
        // Last: the lot beside it takes it in all the same, and the gate (run again below) judges the lot as drawn.
        for (const j of order) {
          const k = built[j]!.findIndex((b) => touches(r.polygon, b.lot.polygon) && bridgedUnion(b.lot.polygon, r.polygon, taken().filter((q) => q !== b.lot.polygon), union([pieces[j]!.poly], [r.polygon])[0] ?? pieces[j]!.poly) !== null);
          if (k < 0) continue;
          const b = built[j]![k]!, got = bridgedUnion(b.lot.polygon, r.polygon, taken().filter((q) => q !== b.lot.polygon), union([pieces[j]!.poly], [r.polygon])[0] ?? pieces[j]!.poly)!;
          built[j]![k] = { ...b, lot: { ...b.lot, polygon: got.poly } };
          remnants.splice(remnants.indexOf(r), 1);
          if (got.rest.length) absorbDust(got.rest, built[j]!, [], pieces[j]!.poly);
          break;
        }
        continue;
      }
      built[at]!.splice(lot, 1);
      lotsBefore[at]?.splice(lot, 1);
      const block: Remnant = { polygon: u.poly, kind: 'block', reason: FUTURE_BLOCK };
      remnants.splice(remnants.indexOf(r), 1, block);
      // Crumbs the join left apart go to the lots or the new block beside them.
      if (u.rest.length) { const home = [block]; absorbDust(u.rest, built[at]!, home, pieces[at]!.poly); block.polygon = home[0]!.polygon; }
    }
  });

  // No leftover land (SPEC 7.3 item 5): a piece that is not a lot, a park block or a walkway block goes to the lots beside
  // it. Each lot first takes what lies between its own side lot lines carried on; a piece no side line reaches then
  // joins whole the lot it shares the longest line with. Either way only where the lot still passes the gate: a larger
  // regular lot beats a leftover piece, so a lot may grow past the maximum depth or the 1.6 times median area.
  // A lot reshaped stays on the streets it was on: it never becomes a through lot (see frontageRuns).
  const sameStreets = (was: Lot, now: Lot) => frontageRuns(now.polygon, rowUnion) <= Math.max(1, frontageRuns(was.polygon, rowUnion));
  // A reshaped lot passes the gate, or, where it failed only for a notch or a bend the last pass squares off, is no
  // worse for one: it passes the working gate with no more notches or bends than before.
  const keepsShape = (was: Lot, now: Lot): boolean => {
    if (!lotFailsGate(now, input.row, {}, relief)) return true;
    if (lotFailsGate(now, input.row, WORKING_VALIDITY_PARAMS, relief)) return false;
    const a = lotLineShape(was.polygon.outer, input.row), b = lotLineShape(now.polygon.outer, input.row);
    return b.reflex <= a.reflex && b.turns <= Math.max(a.turns, DEFAULT_VALIDITY_PARAMS.maxTurns);
  };
  // A piece with no use of its own that only one lot touches can go nowhere else: that lot takes it wherever it keeps
  // every rule, before the passes after reshape the lot and the chance is gone.
  const sole = (r: Remnant) => openSpaceUse(r.polygon, rowUnion, openSpace) !== r.use && built.flat().filter((x) => touches(r.polygon, x.lot.polygon)).length === 1;
  const joinInto = (j: number, i: number, extra: Polygon[], r: Remnant, loose: boolean | 'any' = false): boolean => {
    const b = built[j]![i]!;
    const within = union([pieces[j]!.poly], [r.polygon])[0] ?? pieces[j]!.poly;
    const taken = [...built.flat().filter((x) => x !== b).map((x) => x.lot.polygon), ...remnants.filter((x) => x !== r).map((x) => x.polygon), ...rowUnion];
    let cur = b.lot.polygon;
    const crumbs: Polygon[] = [];
    for (const e of extra) {
      const got = bridgedUnion(cur, e, taken, within);
      if (!got) return false;
      cur = got.poly;
      crumbs.push(...got.rest);
    }
    if (cur.holes.some((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB)) return false;
    cur = { outer: despike(cur.outer), holes: [] };
    const next = buildLot(b.strip, { ...b.slot, merged: b.lot.merged, folded: true }, cur, b.u0, b.u1, b.corner, rules, mode, opts);
    if (next.lot.polygon.outer.length < 3 || (loose !== 'any' && !sameStreets(b.lot, next.lot)) || !(loose === 'any' ? !lotFailsGate(next.lot, input.row, { maxTurns: Infinity, reflexTurnDeg: 180 }, relief) : loose || sole(r) ? !lotFailsGate(next.lot, input.row, WORKING_VALIDITY_PARAMS, relief) : keepsShape(b.lot, next.lot))) return false;
    built[j]![i] = { ...b, lot: next.lot, base: b.base ?? b.lot.area };
    measured.set(b.slot, next.lot.polygon);
    if (crumbs.length) absorbDust(crumbs, built[j]!, [], within);
    return true;
  };
  // Re-cutting a run: where no lot can take a piece whole, the lots of one frontage run beside it are cut again across
  // the run and the piece together, each between its own side lot lines carried on to the far side, so the run keeps
  // straight side lines and one rear line and the piece is shared out among them.
  const recut = (q: Polygon, r: Remnant, loose: boolean | 'any'): boolean => {
    if (polygonArea(q) < SLIVER_AREA) return false;
    const touching = built.flatMap((list, j) => list.map((b, i) => ({ j, i, b }))).filter(({ b }) => touches(q, b.lot.polygon));
    const strips = [...new Set(touching.map((t) => t.b.strip))];
    for (const strip of strips) {
      const run = touching.filter((t) => t.b.strip === strip).sort((x, y) => x.b.u0 - y.b.u0);
      const j = run[0]!.j;
      if (run.some((t) => t.j !== j)) continue;
      const U = union(run.map((t) => t.b.lot.polygon), [q]);
      if (U.length !== 1) continue;
      const bb = bounds(U[0]!.outer);
      const reachTo = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY);
      const shares: Polygon[] = [];
      let ok = true;
      for (const t of run) {
        const b = t.b;
        const sa = b.u0 <= strip.uLo + 1e-6 ? strip.sLo : sOf(strip.ext, strip.measure, b.u0);
        const sb = b.u1 >= strip.uHi - 1e-6 ? strip.sHi : sOf(strip.ext, strip.measure, b.u1);
        const own = union(quads(strip.ext, strip.normals, strip.turns, () => reachTo, sa, sb));
        // Side lines carried on far across a concave run cross: land a share before took is not taken twice.
        const got = (shares.length ? difference(intersection(U, own), shares) : intersection(U, own)).filter((x) => polygonArea(x) > CRUMB).sort((x, y) => totalArea(intersection([y], [b.lot.polygon])) - totalArea(intersection([x], [b.lot.polygon])));
        if (!got.length) { ok = false; break; }
        shares.push(got[0]!);
      }
      if (!ok) continue;
      // What the run's side lines carried on do not reach joins the share it touches most.
      const spare = difference(U, shares).filter((x) => polygonArea(x) > 1e-9);
      for (const x of spare) {
        const k = shares.map((p, n) => ({ n, l: sharedLength(x, p) })).sort((a, b) => b.l - a.l)[0];
        if (!k || k.l <= 0) { if (polygonArea(x) >= CRUMB) { ok = false; break; } continue; }
        const u = union([shares[k.n]!], [x]);
        if (u.length !== 1) { if (polygonArea(x) >= CRUMB) { ok = false; break; } continue; }
        shares[k.n] = u[0]!;
      }
      // A share round a hole would take in the lot inside it.
      if (!ok || shares.some((x) => x.holes.some((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB))) continue;
      const next = run.map((t, n) => buildLot(t.b.strip, { ...t.b.slot, merged: t.b.lot.merged, folded: true }, { outer: despike(shares[n]!.outer), holes: [] }, t.b.u0, t.b.u1, t.b.corner, rules, mode, opts));
      if (next.some((x, n) => x.lot.polygon.outer.length < 3 || !sameStreets(run[n]!.b.lot, x.lot) || lotFailsGate(x.lot, input.row, WORKING_VALIDITY_PARAMS, relief))) continue;
      const before = run.reduce((sum, t) => sum + faultsOf(t.b.lot), 0), after = next.reduce((sum, x) => sum + faultsOf(x.lot), 0);
      if (!loose && after > before) continue;
      run.forEach((t, n) => { built[j]![t.i] = { ...t.b, lot: next[n]!.lot, base: t.b.base ?? t.b.lot.area }; measured.set(t.b.slot, next[n]!.lot.polygon); });
      return true;
    }
    return false;
  };
  const foldAll = (loose: boolean | 'any' = false) => {
    for (let k = remnants.length - 1; k >= 0; k--) {
      const r = remnants[k]!;
      // A park or walkway block made of leftover land goes to the lots where they take it keeping their shape: a wedge
      // between two rows of lots is no park. One they cannot take stays, where it still meets the park or walkway rules.
      if (r.use && loose && openSpaceUse(r.polygon, rowUnion, openSpace) === r.use) continue;
      // A park or walkway goes whole, or what is left of it still meets its rules: never a scrap of park.
      const snapshot = r.use ? built.map((list) => [...list]) : null;
      let rest: Polygon[] = [r.polygon];
      const beside = (qs: Polygon[]) => built.flatMap((list, j) => list.map((b, i) => ({ j, i, b }))).filter(({ b }) => qs.some((q) => touches(q, b.lot.polygon)));
      const bb = bounds(r.polygon.outer);
      for (const { j, i } of beside(rest)) {
        if (!rest.length) break;
        const b = built[j]![i]!, strip = b.strip;
        const sa = b.u0 <= strip.uLo + 1e-6 ? strip.sLo : sOf(strip.ext, strip.measure, b.u0);
        const sb = b.u1 >= strip.uHi - 1e-6 ? strip.sHi : sOf(strip.ext, strip.measure, b.u1);
        if (sb - sa <= 1e-6) continue;
        // Far enough to carry the side lot lines across the whole piece.
        const lb = bounds(b.lot.polygon.outer);
        const reachTo = Math.hypot(Math.max(bb.maxX, lb.maxX) - Math.min(bb.minX, lb.minX), Math.max(bb.maxY, lb.maxY) - Math.min(bb.minY, lb.minY));
        const own = union(quads(strip.ext, strip.normals, strip.turns, () => reachTo, sa, sb));
        const extra = intersection(rest, own).filter((q) => polygonArea(q) > CRUMB && touches(q, b.lot.polygon));
        if (!extra.length) continue;
        const left = difference(rest, extra).filter((q) => polygonArea(q) > 1e-9);
        const okj = joinInto(j, i, extra, r, loose);
        if (okj) rest = left;
      }
      const left: Polygon[] = [];
      for (const q of rest.sort((x, y) => polygonArea(y) - polygonArea(x))) {
        if (recut(q, r, loose)) continue;
        // Beside a park, it joins the park where the park still meets the park rules.
        if (loose) {
          const park = remnants.find((x) => x !== r && x.use === 'park' && touches(q, x.polygon));
          const got = park ? bridgedUnion(park.polygon, q, [...built.flat().map((b) => b.lot.polygon), ...rowUnion], union([park.polygon], [q])[0] ?? park.polygon) : null;
          if (park && got && openSpaceUse(got.poly, rowUnion, openSpace) === 'park') { park.polygon = got.poly; continue; }
        }
        const cands = beside([q]).sort((x, y) => sharedLength(q, y.b.lot.polygon) - sharedLength(q, x.b.lot.polygon));
        if (!cands.some(({ j, i }) => joinInto(j, i, [q], r, loose))) left.push(q);
      }
      // Lattice crumbs join whatever they touch.
      const kept = left.flatMap((q) => {
        if (polygonArea(q) >= CRUMB) return [q];
        const j = ownerOf({ ...r, polygon: q });
        return j < 0 ? [q] : absorbDust([q], built[j]!, [], pieces[j]!.poly);
      });
      if (snapshot && kept.some((q) => polygonArea(q) >= CRUMB && openSpaceUse(q, rowUnion, openSpace) !== r.use)) {
        built.forEach((list, j) => list.splice(0, list.length, ...snapshot[j]!));
        continue;
      }
      remnants.splice(k, 1, ...kept.map((q) => ({ ...r, polygon: q })));
    }
  };

  // Squaring off (SPEC 7.3, regular lots): a lot with a notch, or a bend too many, trades land with a lot beside it
  // across the line of one of the notch's edges carried on, so the line becomes straight: the neighbour's tab beyond
  // the line joins the lot, or the lot's own tab beyond it joins the neighbour, whichever leaves both lots passing.
  const halves = (p: Polygon, a: Pt, b: Pt): Polygon[] => {
    const d = unit(pt(b.x - a.x, b.y - a.y)), n = leftOf(d);
    const box = (sg: number) => polygonOf([
      pt(a.x - d.x * FAR, a.y - d.y * FAR), pt(a.x + d.x * FAR, a.y + d.y * FAR),
      pt(a.x + d.x * FAR + sg * n.x * FAR, a.y + d.y * FAR + sg * n.y * FAR), pt(a.x - d.x * FAR + sg * n.x * FAR, a.y - d.y * FAR + sg * n.y * FAR),
    ]);
    return [...intersection([p], [box(1)]), ...intersection([p], [box(-1)])].filter((q) => polygonArea(q) > CRUMB);
  };
  const near = (q: Polygon, v: Pt) => q.outer.some((w, k) => closestOnSegment(v, w, q.outer[(k + 1) % q.outer.length]!).dist < 0.05);
  const transfer = (from: [number, number], to: [number, number], piece: Polygon): boolean => {
    const A = built[from[0]]![from[1]]!, B = built[to[0]]![to[1]]!;
    const rest = difference([A.lot.polygon], [piece]).filter((q) => polygonArea(q) > CRUMB);
    if (rest.length !== 1 || rest[0]!.holes.length) return false;
    const within = union([pieces[to[0]]!.poly], [piece])[0] ?? pieces[to[0]]!.poly;
    const taken = [...built.flat().filter((x) => x !== A && x !== B).map((x) => x.lot.polygon), ...remnants.map((x) => x.polygon), ...rowUnion];
    const got = bridgedUnion(B.lot.polygon, piece, taken, within);
    if (!got || got.poly.holes.some((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB)) return false;
    const nextA = buildLot(A.strip, { ...A.slot, merged: A.lot.merged }, { outer: despike(rest[0]!.outer), holes: [] }, A.u0, A.u1, A.corner, rules, mode, opts);
    const nextB = buildLot(B.strip, { ...B.slot, merged: B.lot.merged, folded: true }, { outer: got.poly.outer, holes: [] }, B.u0, B.u1, B.corner, rules, mode, opts);
    if (nextA.lot.polygon.outer.length < 3 || nextB.lot.polygon.outer.length < 3 || !sameStreets(A.lot, nextA.lot) || !sameStreets(B.lot, nextB.lot)) return false;
    const before = faultsOf(A.lot) + faultsOf(B.lot);
    const after = faultsOf(nextA.lot) + faultsOf(nextB.lot);
    const ok = (l: Lot) => !lotFailsGate(l, input.row, WORKING_VALIDITY_PARAMS, relief);
    if (after >= before || !ok(nextA.lot) || !ok(nextB.lot)) return false;
    built[from[0]]![from[1]] = { ...A, lot: nextA.lot };
    built[to[0]]![to[1]] = { ...B, lot: nextB.lot, base: B.base ?? B.lot.area };
    measured.set(A.slot, nextA.lot.polygon);
    measured.set(B.slot, nextB.lot.polygon);
    if (got.rest.length) absorbDust(got.rest, built[to[0]]!, [], within);
    return true;
  };
  const squareOne = (j: number, i: number): boolean => {
    const L = built[j]![i]!;
    for (const { at: v, prev, next } of lotLineShape(L.lot.polygon.outer, input.row).notches) {
      const others = built.flatMap((list, jj) => list.map((b, ii) => ({ jj, ii, b }))).filter(({ b }) => b !== L && near(b.lot.polygon, v));
      // The piece cut off by each edge carried on through the notch, smallest first.
      const options: { from: [number, number]; to: [number, number]; piece: Polygon }[] = [];
      for (const [a, b] of [[prev, v], [next, v]] as const) {
        for (const o of others) {
          // The neighbour's tab beyond the line joins the lot...
          for (const q of halves(o.b.lot.polygon, a, b)) if (near(q, v) && polygonArea(q) < polygonArea(o.b.lot.polygon) / 2) options.push({ from: [o.jj, o.ii], to: [j, i], piece: q });
          // ...or the lot's own tab beyond it joins the neighbour.
          for (const q of halves(L.lot.polygon, a, b)) if (near(q, v) && polygonArea(q) < polygonArea(L.lot.polygon) / 2 && touches(q, o.b.lot.polygon)) options.push({ from: [j, i], to: [o.jj, o.ii], piece: q });
        }
      }
      options.sort((x, y) => polygonArea(x.piece) - polygonArea(y.piece));
      for (const o of options) if (transfer(o.from, o.to, o.piece)) return true;
      // Against a park or walkway block made of leftover land, the same trade, where the block still meets its rules.
      for (const pk of remnants.filter((x) => x.use && near(x.polygon, v))) {
        const trades: { piece: Polygon; toLot: boolean }[] = [];
        for (const [a, b] of [[prev, v], [next, v]] as const) {
          for (const q of halves(pk.polygon, a, b)) if (near(q, v) && polygonArea(q) < polygonArea(pk.polygon) / 2) trades.push({ piece: q, toLot: true });
          for (const q of halves(L.lot.polygon, a, b)) if (near(q, v) && polygonArea(q) < polygonArea(L.lot.polygon) / 2 && touches(q, pk.polygon)) trades.push({ piece: q, toLot: false });
        }
        trades.sort((x, y) => polygonArea(x.piece) - polygonArea(y.piece));
        for (const t of trades) {
          const lotP = t.toLot ? union([L.lot.polygon], [t.piece]) : difference([L.lot.polygon], [t.piece]).filter((q) => polygonArea(q) > CRUMB);
          const pkP = t.toLot ? difference([pk.polygon], [t.piece]).filter((q) => polygonArea(q) > CRUMB) : union([pk.polygon], [t.piece]);
          if (lotP.length !== 1 || pkP.length !== 1 || lotP[0]!.holes.length || pkP[0]!.holes.length > pk.polygon.holes.length) continue;
          if (openSpaceUse(pkP[0]!, rowUnion, openSpace) !== pk.use) continue;
          const nextL = buildLot(L.strip, { ...L.slot, merged: L.lot.merged, folded: L.lot.folded || t.toLot }, { outer: despike(lotP[0]!.outer), holes: [] }, L.u0, L.u1, L.corner, rules, mode, opts);
          if (nextL.lot.polygon.outer.length < 3 || !sameStreets(L.lot, nextL.lot) || lotFailsGate(nextL.lot, input.row, WORKING_VALIDITY_PARAMS, relief) || faultsOf(nextL.lot) >= faultsOf(L.lot)) continue;
          built[j]![i] = { ...L, lot: nextL.lot };
          measured.set(L.slot, nextL.lot.polygon);
          pk.polygon = { outer: despike(pkP[0]!.outer), holes: pkP[0]!.holes };
          return true;
        }
      }
    }
    return false;
  };
  // How far a lot is from regular: its notches, and its bends past the most allowed.
  const faultsOf = (l: Lot) => { const sh = lotLineShape(l.polygon.outer, input.row); return sh.reflex + Math.max(0, sh.turns - DEFAULT_VALIDITY_PARAMS.maxTurns); };
  // The corner budget is not chased here: squaring off for it turned side lot lines off square to the street.
  const cornersOver = (l: Lot) => Math.max(0, lotVertices(l.polygon.outer, input.row) - DEFAULT_VALIDITY_PARAMS.maxVertices);
  // Fewest corners: a corner on a line two lots share, away from the street and from any third lot, is dropped from
  // both outlines at once (the small triangle it made changes hands), so both lots keep one shared straight line. The
  // gentlest corners go first; a drop is kept only where both lots still pass and the corner count falls.
  const snapShared = (j: number, i: number): boolean => {
    const L = built[j]![i]!;
    const ring = L.lot.polygon.outer, n = ring.length;
    const turnAt = (k: number) => { const a = ring[(k - 1 + n) % n]!, b = ring[k]!, c = ring[(k + 1) % n]!; const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    const order = ring.map((_, k) => k).filter((k) => turnAt(k) > 1e-9 && turnAt(k) < Math.PI / 2).sort((x, y) => turnAt(x) - turnAt(y));
    const others = [...built.flatMap((list, jj) => list.map((b, ii) => ({ jj, ii, poly: b.lot.polygon }))).filter((o) => o.poly !== L.lot.polygon), ...remnants.map((r) => ({ jj: -1, ii: -1, poly: r.polygon }))];
    for (const k of order) {
      const a = ring[(k - 1 + n) % n]!, v = ring[k]!, c = ring[(k + 1) % n]!;
      if (rowUnion.some((r) => near(r, v))) continue;
      const touching = others.filter((o) => near(o.poly, v));
      if (touching.length !== 1 || touching[0]!.jj < 0) continue;
      const { jj, ii } = touching[0]!;
      const N = built[jj]![ii]!;
      if (!near(N.lot.polygon, a) || !near(N.lot.polygon, c) || !near(N.lot.polygon, pt((a.x + v.x) / 2, (a.y + v.y) / 2)) || !near(N.lot.polygon, pt((c.x + v.x) / 2, (c.y + v.y) / 2))) continue;
      const tri = polygonOf([a, v, c]);
      if (polygonArea(tri) <= CRUMB) continue;
      const toN = intersection([tri], [L.lot.polygon]).filter((q) => polygonArea(q) > CRUMB);
      const toL = intersection([tri], [N.lot.polygon]).filter((q) => polygonArea(q) > CRUMB);
      const lp = union(difference([L.lot.polygon], toN), toL).filter((q) => polygonArea(q) > CRUMB);
      const np = union(difference([N.lot.polygon], toL), toN).filter((q) => polygonArea(q) > CRUMB);
      if (lp.length !== 1 || np.length !== 1 || lp[0]!.holes.length || np[0]!.holes.length) continue;
      const nextL = buildLot(L.strip, { ...L.slot, merged: L.lot.merged }, { outer: despike(lp[0]!.outer), holes: [] }, L.u0, L.u1, L.corner, rules, mode, opts);
      const nextN = buildLot(N.strip, { ...N.slot, merged: N.lot.merged }, { outer: despike(np[0]!.outer), holes: [] }, N.u0, N.u1, N.corner, rules, mode, opts);
      if (nextL.lot.polygon.outer.length < 3 || nextN.lot.polygon.outer.length < 3 || !sameStreets(L.lot, nextL.lot) || !sameStreets(N.lot, nextN.lot)) continue;
      if (lotFailsGate(nextL.lot, input.row, WORKING_VALIDITY_PARAMS, relief) || lotFailsGate(nextN.lot, input.row, WORKING_VALIDITY_PARAMS, relief)) continue;
      if (faultsOf(nextL.lot) + faultsOf(nextN.lot) > faultsOf(L.lot) + faultsOf(N.lot)) continue;
      if (cornersOver(nextL.lot) + cornersOver(nextN.lot) >= cornersOver(L.lot) + cornersOver(N.lot) && lotVertices(nextL.lot.polygon.outer, input.row) >= lotVertices(L.lot.polygon.outer, input.row)) continue;
      built[j]![i] = { ...L, lot: nextL.lot };
      built[jj]![ii] = { ...N, lot: nextN.lot };
      measured.set(L.slot, nextL.lot.polygon);
      measured.set(N.slot, nextN.lot.polygon);
      return true;
    }
    return false;
  };
  // A line two lots share that bends is made straight, from where it starts to where it ends: the land between the
  // old line and the new one changes hands, so a side lot line runs from front to rear without a kink and a shared
  // rear line has no step.
  const straightenShared = (j: number, i: number): boolean => {
    const L = built[j]![i]!;
    const ring = L.lot.polygon.outer, n = ring.length;
    for (const [jj, list] of built.entries()) for (let ii = 0; ii < list.length; ii++) {
      const N = list[ii]!;
      if (N === L || !near(N.lot.polygon, ring[0]!) && !ring.some((v) => near(N.lot.polygon, v))) continue;
      const on = ring.map((a, k) => { const b = ring[(k + 1) % n]!; return near(N.lot.polygon, a) && near(N.lot.polygon, b) && near(N.lot.polygon, pt((a.x + b.x) / 2, (a.y + b.y) / 2)); });
      if (!on.some(Boolean) || on.every(Boolean)) continue;
      const start = on.findIndex((f, k) => f && !on[(k - 1 + n) % n]);
      const chain: Pt[] = [ring[start]!];
      for (let k = start; on[k % n]; k++) { chain.push(ring[(k + 1) % n]!); if (chain.length > n) break; }
      if (chain.length < 3) continue;
      const c0 = chain[0]!, c1 = chain[chain.length - 1]!;
      if (Math.max(...chain.map((q) => closestOnSegment(q, c0, c1).dist)) < 0.05) continue;
      const between = union([polygonOf([...chain])]).filter((q) => polygonArea(q) > CRUMB);
      if (!between.length) continue;
      const toN = intersection(between, [L.lot.polygon]).filter((q) => polygonArea(q) > CRUMB);
      const toL = intersection(between, [N.lot.polygon]).filter((q) => polygonArea(q) > CRUMB);
      const lp = union(difference([L.lot.polygon], toN), toL).filter((q) => polygonArea(q) > CRUMB);
      const np = union(difference([N.lot.polygon], toL), toN).filter((q) => polygonArea(q) > CRUMB);
      if (lp.length !== 1 || np.length !== 1 || lp[0]!.holes.length || np[0]!.holes.length) continue;
      const nextL = buildLot(L.strip, { ...L.slot, merged: L.lot.merged }, { outer: despike(lp[0]!.outer), holes: [] }, L.u0, L.u1, L.corner, rules, mode, opts);
      const nextN = buildLot(N.strip, { ...N.slot, merged: N.lot.merged }, { outer: despike(np[0]!.outer), holes: [] }, N.u0, N.u1, N.corner, rules, mode, opts);
      if (nextL.lot.polygon.outer.length < 3 || nextN.lot.polygon.outer.length < 3 || !sameStreets(L.lot, nextL.lot) || !sameStreets(N.lot, nextN.lot)) continue;
      if (lotFailsGate(nextL.lot, input.row, WORKING_VALIDITY_PARAMS, relief) || lotFailsGate(nextN.lot, input.row, WORKING_VALIDITY_PARAMS, relief)) continue;
      if (faultsOf(nextL.lot) + faultsOf(nextN.lot) >= faultsOf(L.lot) + faultsOf(N.lot)) continue;
      built[j]![i] = { ...L, lot: nextL.lot };
      built[jj]![ii] = { ...N, lot: nextN.lot };
      measured.set(L.slot, nextL.lot.polygon);
      measured.set(N.slot, nextN.lot.polygon);
      return true;
    }
    return false;
  };
  const regularise = () => {
    for (let round = 0; round < 4; round++) {
      let changed = false;
      built.forEach((list, j) => list.forEach((b, i) => {
        if (faultsOf(built[j]![i]!.lot) === 0) return;
        if (SNAP_SHARED && cornersOver(built[j]![i]!.lot) > 0) while (snapShared(j, i)) changed = true;
        if (faultsOf(built[j]![i]!.lot) === 0) return;
        if (straightenShared(j, i) || squareOne(j, i)) changed = true;
      }));
      if (!changed) break;
    }
  };

  reconcile();
  // Joins can leave a ring with doubled points or a spike that runs out and back on itself: both carry no area and
  // are dropped from the lots, so every lot outline is clean. Lots reshaped since they were measured are measured
  // again; one that now fails a rule goes through the gate, and the land it frees is settled once more.
  for (let round = 0; round < 3; round++) {
    despikeAll(false);
    built.forEach((list) => list.forEach((b, k) => {
      if (measured.get(b.slot) === b.lot.polygon) return;
      const again = buildLot(b.strip, { ...b.slot, merged: b.lot.merged }, b.lot.polygon, b.u0, b.u1, b.corner, rules, mode, opts);
      list[k] = { ...b, lot: again.lot };
      measured.set(b.slot, again.lot.polygon);
    }));
    const orphaned = remnants.some((r) => thin(r.polygon) || (!r.use && blockFrontage(r.polygon, rowUnion) < openSpace.accessWidth));
    if (!orphaned && !built.some((list) => list.some((b) => lotFailsGate(b.lot, input.row, WORKING_VALIDITY_PARAMS, mode === 'relief')))) break;
    gate();
    reconcile();
  }
  foldAll();
  regularise();
  // What no lot could take keeping its shape, a lot takes all the same where it keeps every rule: a leftover piece is
  // never allowed, so a lot with a bend or a notch the squaring off could not remove is the lesser fault, and the gate
  // reports it.
  foldAll(true);
  regularise();
  // Last resort: a piece still left joins the lot it shares the longest line with wherever that lot keeps every lot rule,
  // whatever its outline. The gate then reports a lot with a bend or a notch, never a piece of land left out.
  foldAll('any');
  regularise();
  // The land these passes moved between lots was cut on Clipper's lattice too: the same clean-up holds the partition,
  // and lots it reshaped are measured again.
  latticeClean(true);
  // Lots of two pieces (one took land across the line between them) are held apart the same way.
  {
    const all = built.flatMap((list, j) => list.map((_, k) => ({ j, k })));
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
      if (all[a]!.j === all[b]!.j) continue;
      const pa = built[all[a]!.j]![all[a]!.k]!.lot.polygon, B = built[all[b]!.j]![all[b]!.k]!;
      const A1 = bounds(pa.outer), B1 = bounds(B.lot.polygon.outer);
      if (A1.maxX < B1.minX || B1.maxX < A1.minX || A1.maxY < B1.minY || B1.maxY < A1.minY) continue;
      if (totalArea(intersection([pa], [B.lot.polygon])) <= 0) continue;
      // The one that still passes the gate without the overlap gives it up; failing that, either does.
      const options = ([[all[a]!, all[b]!], [all[b]!, all[a]!]] as const).flatMap(([keep, give]) => {
        const G = built[give.j]![give.k]!, K = built[keep.j]![keep.k]!;
        const cut = difference([G.lot.polygon], [K.lot.polygon]).sort((x, y) => polygonArea(y) - polygonArea(x));
        if (!cut.length || totalArea(cut.slice(1)) > CRUMB) return [];
        const lot = buildLot(G.strip, { ...G.slot, merged: G.lot.merged, folded: G.lot.folded }, { outer: despike(cut[0]!.outer), holes: cut[0]!.holes }, G.u0, G.u1, G.corner, rules, mode, opts).lot;
        return [{ give, G, lot, bad: lotFailsGate(lot, input.row, WORKING_VALIDITY_PARAMS, relief) }];
      }).sort((x, y) => Number(x.bad) - Number(y.bad));
      if (options.length) { const o = options[0]!; built[o.give.j]![o.give.k] = { ...o.G, lot: o.lot }; measured.set(o.G.slot, o.lot.polygon); }
    }
  }
  built.forEach((list) => list.forEach((b, k) => {
    if (measured.get(b.slot) === b.lot.polygon) return;
    const again = buildLot(b.strip, { ...b.slot, merged: b.lot.merged, folded: b.lot.folded }, b.lot.polygon, b.u0, b.u1, b.corner, rules, mode, opts).lot;
    // A change of lattice size (a crumb) leaves the lot as drawn: where reading it again would flip a shape reading on
    // a vertex of no size, it keeps its reading.
    const lattice = Math.abs(polygonArea(b.lot.polygon) - b.lot.area) <= CRUMB;
    list[k] = { ...b, lot: lattice && lotFailsGate(again, input.row, WORKING_VALIDITY_PARAMS, relief) && !lotFailsGate(b.lot, input.row, WORKING_VALIDITY_PARAMS, relief) ? { ...b.lot, area: polygonArea(b.lot.polygon), frontage: Math.min(b.lot.frontage, again.frontage) } : again };
  }));
  remnants.splice(0, remnants.length, ...remnants.filter((r) => polygonArea(r.polygon) > 0));
  // A piece called a park or walkway is one only while it meets those rules: one that no longer does is reported for
  // what it is, land left out of the lots, so the gate sees it.
  // A park reached through a public walkway block keeps its use (SPEC 22.1).
  remnants.forEach((r, k) => { if ((r.use === 'park' || r.use === 'walkway') && openSpaceUse(r.polygon, rowUnion, openSpace) !== r.use && !remnants.some((q) => q !== r && q.use && touches(q.polygon, r.polygon))) remnants[k] = { ...r, use: undefined }; });
  // Lot numbers first, so the person's lot line roles (keyed by lot) reach the right envelope.
  {
    let n = input.startNumber ?? 1;
    const byLot = new Map<string, LotLineOverride[]>();
    for (const o of input.lotLineOverrides ?? []) byLot.set(o.lot, [...(byLot.get(o.lot) ?? []), o]);
    pieces.forEach((_, i) => {
      for (const b of built[i]!) {
        const r = b.envelope(byLot.get(`L${n++}`));
        b.lot.envelope = r.envelope;
        b.lot.lines = r.lines;
        if (r.keptClear) b.lot.keptClear = true;
        Object.assign(b.lot.requirements, r.extra);
      }
    });
  }

  // Number lots in block order, then along each block.
  const lots: Lot[] = [];
  let number = input.startNumber ?? 1;
  pieces.forEach((_, i) => {
    for (const b of built[i]!) {
      lots.push({ ...b.lot, id: `L${number}`, number, violations: b.lot.violations.map((v) => ({ ...v, geometryRef: `L${number}` })) });
      number++;
    }
  });

  const unitsBy = new Map<string, number>(), lotsBy = new Map<string, number>(), frontBy = new Map<string, number>();
  for (const l of lots) {
    unitsBy.set(l.typology, (unitsBy.get(l.typology) ?? 0) + l.units);
    lotsBy.set(l.typology, (lotsBy.get(l.typology) ?? 0) + 1);
    frontBy.set(l.typology, (frontBy.get(l.typology) ?? 0) + l.frontage);
  }
  const basisOf = (id: string) => (input.mixBasis === 'frontage' ? frontBy.get(id) ?? 0 : input.mixBasis === 'lots' ? lotsBy.get(id) ?? 0 : unitsBy.get(id) ?? 0);
  const basisTotal = typologies.reduce((s, t) => s + basisOf(t.id), 0) || 1;
  const mix: MixRow[] = typologies.map((t) => ({
    typology: t.id, target: (target.get(t.id) ?? 0) * 100, achieved: (basisOf(t.id) / basisTotal) * 100,
    units: unitsBy.get(t.id) ?? 0, lots: lotsBy.get(t.id) ?? 0, frontage: frontBy.get(t.id) ?? 0,
  }));
  const maxMixGap = Math.max(0, ...mix.map((r) => Math.abs(r.achieved - r.target)));
  if (maxMixGap > 5) notes.push(`The mix is ${maxMixGap.toFixed(1)} points from target: frontage runs are too short to balance typologies with these module sizes.`);
  const blocksLeft = remnants.filter((r) => r.kind === 'block' && !r.use).length, small = remnants.filter((r) => r.kind !== 'block').length;
  const open = remnants.filter((r) => r.use).length;
  if (open) notes.push(`${open} park or walkway block(s) laid out on leftover land.`);
  if (blocksLeft) notes.push(`${blocksLeft} block(s) without lots: assign them as park, walkway or a future development block.`);
  if (small) notes.push(`${small} remnant piece(s) too small for a lot: use as walkway or landscape, or merge by hand.`);
  const merged = lots.filter((l) => l.merged).length;
  if (merged) notes.push(`${merged} lot(s) were widened by merging a short lot or taking in a leftover piece.`);
  notes.push('Lanes and through-lot rules are not handled yet.');

  const blockArea = input.blocks.reduce((s, b) => s + polygonArea(b), 0);
  const units = lots.reduce((s, l) => s + l.units, 0);
  return {
    lots, remnants, mix, maxMixGap,
    metrics: { lots: lots.length, units, blockArea, lotArea: lots.reduce((s, l) => s + l.area, 0), unitsPerHa: blockArea ? units / (blockArea / 10000) : 0 },
    violations: lots.flatMap((l) => l.violations),
    notes,
  };
}

// ---------------------------------------------------------------------------
// Frontage chains and bands

/** Is the edge a->b of a polygon facing a right-of-way? Probe just outside its midpoint. */
function fronts(a: Pt, b: Pt, row: Polygon[], interiorLeft: boolean): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 1e-6) return false;
  const nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len; // right-hand normal
  const sgn = interiorLeft ? 1 : -1;
  const m = pt((a.x + b.x) / 2 + nx * 0.05 * sgn, (a.y + b.y) / 2 + ny * 0.05 * sgn);
  return row.some((r) => pointInPolygon(m, r));
}

interface Chain { pts: Pt[]; startCorner: boolean; endCorner: boolean; startLink: number; endLink: number; /** Pinch vertices along the chain (see frontChains). */ pinches: Pt[] }

/**
 * Runs of street frontage around a ring (counter-clockwise, interior on the
 * left), split at street corners, rounded or not: where the frontage bends
 * 60 degrees at one vertex, or within the arc length a curve of
 * `cornerRadius` would need for that turn; lots on gentler curves keep
 * radial side lines. Each chain records whether it meets another chain
 * across a corner at either end.
 */
function frontChains(r: Pt[], row: Polygon[], cornerRadius: number): Chain[] {
  const n = r.length;
  const isFront = r.map((a, i) => fronts(a, r[(i + 1) % n]!, row, true));
  if (!isFront.some(Boolean)) return [];
  const len = (i: number) => Math.hypot(r[(i + 1) % n]!.x - r[i]!.x, r[(i + 1) % n]!.y - r[i]!.y);
  const dir = (i: number) => Math.atan2(r[(i + 1) % n]!.y - r[i]!.y, r[(i + 1) % n]!.x - r[i]!.x);
  const turn = (v: number) => { let d = dir(v) - dir((v - 1 + n) % n); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  // Corner vertices: a sharp convex bend, or part of a curve that turns that much within the arc length a
  // curve of `cornerRadius` would take. Streets meet at 60 degrees or more; the bend where a court's stem
  // meets its turning circle is gentler and is followed by the circle bending back, so pie lots run round it.
  const sharp = Math.PI / 3;
  const corner = r.map((_, v) => isFront[v] && isFront[(v - 1 + n) % n] && turn(v) >= sharp);
  const curve = r.map(() => false);
  const window = cornerRadius * sharp;
  for (let v = 0; v < n; v++) {
    if (!isFront[v] || turn(v) <= 0) continue;
    // Walk out both ways along fronting edges, up to half the window each side, adding up the turns.
    const members = [v];
    let total = turn(v);
    for (const step of [1, -1]) {
      let acc = 0, k = v;
      for (let guard = 0; guard < n; guard++) {
        const e = step === 1 ? k : (k - 1 + n) % n;
        if (!isFront[e]) break;
        acc += len(e);
        if (acc > window / 2) break;
        k = (k + step + n) % n;
        if (k === v) break;
        total += turn(k);
        members.push(k);
      }
    }
    if (total >= sharp) for (const w of members) if (turn(w) > 0 && (len((w - 1 + n) % n) + len(w)) / 2 / turn(w) < cornerRadius) { corner[w] = true; curve[w] = true; }
  }
  // A street corner keeps turning the same way; where a court's stem opens into its turning circle the
  // outline turns and then bends straight back round the circle. Over a lot's half depth either side the
  // net turn there is small, so it is no corner: one chain runs on from the stem round the bulb.
  const net = (v: number) => {
    let total = turn(v);
    for (const step of [1, -1]) {
      let acc = 0, k = v;
      for (let guard = 0; guard < n; guard++) {
        const e = step === 1 ? k : (k - 1 + n) % n;
        if (!isFront[e]) break;
        acc += len(e);
        if (acc > cornerRadius) break;
        k = (k + step + n) % n;
        if (k === v) break;
        total += turn(k);
      }
    }
    return total;
  };
  for (let v = 0; v < n; v++) if (corner[v] && net(v) < sharp) { corner[v] = false; curve[v] = false; }
  // A pinch: where a court's stem opens into its turning circle the outline first bends toward the block (the curb
  // return) before it bends back round the circle. It is no corner, but radial side lot lines there would converge,
  // so a lot across the bend would taper to nothing at its rear; stripsOf keeps them square to the stem instead.
  const pinch = r.map(() => false);
  for (let v = 0; v < n; v++) {
    if (corner[v] || !isFront[v] || !isFront[(v - 1 + n) % n] || turn(v) <= 0) continue;
    let total = turn(v), most = true;
    for (const step of [1, -1]) {
      let acc = 0, k = v;
      for (let guard = 0; guard < n; guard++) {
        const e = step === 1 ? k : (k - 1 + n) % n;
        if (!isFront[e]) break;
        acc += len(e);
        if (acc > window / 2) break;
        k = (k + step + n) % n;
        if (k === v) break;
        total += Math.max(0, turn(k));
        // One pinch per bend: the vertex that turns most (the first of equals).
        if (turn(k) > turn(v) || (turn(k) === turn(v) && step === -1)) most = false;
      }
    }
    // It bends back round the circle about as far, so the net turn is small: a bend that keeps turning is where two
    // streets meet, and one that turns back much further is a notch in the outline.
    if (total >= PINCH_TURN && most && Math.abs(net(v)) < PINCH_TURN) pinch[v] = true;
  }
  // A chain edge: fronting, and not part of a rounded corner (both of its ends on the curve).
  const inChain = r.map((_, i) => isFront[i] && !(curve[i] && curve[(i + 1) % n]));
  const breakAt = (v: number) => corner[v] || !inChain[(v - 1 + n) % n];
  const starts: number[] = [];
  for (let i = 0; i < n; i++) if (inChain[i] && breakAt(i)) starts.push(i);
  if (!starts.length) {
    // One closed run: open it at the sharpest convex vertex.
    let best = 0;
    for (let v = 0; v < n; v++) if (turn(v) > turn(best)) best = v;
    starts.push(best);
  }
  const chains = starts.map((st) => {
    const pts = [r[st]!];
    let i = st;
    for (let k = 0; k < n; k++) {
      const q = (i + 1) % n;
      pts.push(r[q]!);
      if (q === st || !inChain[q] || corner[q]) break;
      i = q;
    }
    const endV = (i + 1) % n;
    return { pts, st, endV };
  });
  // Corners: walk across a corner run (all fronting) from a chain end to the next chain start.
  const startAt = new Map(chains.map((c, k) => [c.st, k]));
  const out: Chain[] = chains.map((c) => ({ pts: c.pts, startCorner: false, endCorner: false, startLink: -1, endLink: -1, pinches: c.pts.slice(1, -1).filter((q) => pinch[r.indexOf(q)]) }));
  chains.forEach((c, k) => {
    let v = c.endV;
    for (let guard = 0; guard <= n; guard++) {
      const j = startAt.get(v);
      if (j !== undefined) {
        if (corner[v] || guard > 0) { out[k]!.endCorner = true; out[k]!.endLink = j; out[j]!.startCorner = true; out[j]!.startLink = k; }
        break;
      }
      if (!isFront[v] || !corner[v]) break;
      v = (v + 1) % n;
    }
  });
  return out;
}

/** Does the edge a->b of the polygon face a right-of-way: just outside the lot, on the street side? */
function facesRow(a: Pt, b: Pt, poly: Polygon, row: Polygon[]): boolean {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1e-6) return false;
  const nx = (b.y - a.y) / l, ny = -(b.x - a.x) / l, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  return [1, -1].some((sg) => {
    const m = pt(mx + nx * 0.05 * sg, my + ny * 0.05 * sg);
    return !pointInPolygon(m, poly) && row.some((r) => pointInPolygon(m, r));
  });
}

function pathOf(pts: Pt[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return { pts, cum, length: cum[cum.length - 1]! };
}

const unit = (v: Pt) => { const l = Math.hypot(v.x, v.y) || 1; return pt(v.x / l, v.y / l); };
const leftOf = (v: Pt) => pt(-v.y, v.x);

/**
 * The frontage bands of a block (or of a leftover piece), longest chain
 * first. Each band is the land its frontage rays reach, less what earlier
 * bands took.
 */
function stripsOf(block: Polygon, row: Polygon[], blockNo: number, piece: number, design: Design): Strip[] {
  const ring = cleanRing(block.outer);
  if (ring.length < 3) return [];
  const n = ring.length;
  const frontEdges = ring.map((a, i) => fronts(a, ring[(i + 1) % n]!, row, true));
  const frontLen = ring.reduce((s, a, i) => s + (frontEdges[i] ? Math.hypot(ring[(i + 1) % n]!.x - a.x, ring[(i + 1) % n]!.y - a.y) : 0), 0);
  if (frontLen <= 1e-6) return [];
  const bb = bounds(ring);
  const diag = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY);
  // Corners are turns tighter than half a lot depth: lots on gentler curves keep radial side lines.
  const typical = polygonArea(block) / frontLen;
  const cornerRadius = 0.5 * Math.min(design.target, design.max, typical);
  const chains = frontChains(ring, row, cornerRadius);
  if (!chains.length) return [];
  // Frontage segments for the medial line, each tagged with its chain (-1: a rounded corner or a hole).
  const chainOf = new Map<string, number>();
  const key = (p: Pt) => `${p.x},${p.y}`;
  chains.forEach((c, k) => { for (let i = 0; i + 1 < c.pts.length; i++) chainOf.set(key(c.pts[i]!) + '|' + key(c.pts[i + 1]!), k); });
  const segs: Seg[] = [];
  for (const r of [ring, ...block.holes]) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      if (!fronts(a, b, row, r === ring)) continue;
      const t = unit(pt(b.x - a.x, b.y - a.y));
      segs.push({ a, b, m: r === ring ? leftOf(t) : pt(t.y, -t.x), chain: r === ring ? chainOf.get(key(a) + '|' + key(b)) ?? -1 : -1 });
    }
  }
  // The chain with the longest straight run settles first: a long court stem takes its junction corner, while
  // a short stem that opens straight into its turning circle leaves the corner to the street it meets, whose
  // lots then run square to it and the court keeps its pie lots.
  const order = chains.map((c, k) => ({ c, k, len: straightRun(c.pts) })).sort((a, b) => b.len - a.len);
  // Curved frontage anywhere on the block: a vertex between two frontage edges that turns a little, as a sampled arc does.
  const curved = ring.some((v, i) => {
    const p = (i - 1 + n) % n;
    if (!frontEdges[p] || !frontEdges[i]) return false;
    const a = ring[p]!, b = ring[(i + 1) % n]!;
    const d = Math.atan2(b.y - v.y, b.x - v.x) - Math.atan2(v.y - a.y, v.x - a.x), t = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    return t > 1e-3 && t < CURVE_TURN;
  });
  const placed = new Set<number>();
  let taken: Polygon[] = [];
  const out: Strip[] = [];
  for (const { c, k } of order) {
    const ext = extendPath(unnotched(c.pts), 2 * Math.min(diag, Number.isFinite(design.max) ? design.max : diag));
    const path = pathOf(ext);
    const normals = ext.slice(1).map((q, i) => leftOf(unit(pt(q.x - ext[i]!.x, q.y - ext[i]!.y))));
    const squared = c.pinches.map((q) => squarePinch(ext, normals, ext.indexOf(q), cornerRadius * Math.PI / 3)).filter((z) => z !== null);
    const turns = ext.map((_, i) => {
      if (i === 0 || i === ext.length - 1) return 0;
      const a = normals[i - 1]!, b = normals[i]!;
      return Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
    });
    const realLo = path.cum[1]!, realHi = path.cum[ext.length - 2]!;
    // Depth: to the medial line where the facing frontage is within two maximum depths; beyond that
    // the rear tapers back to the target depth, so the band ends in one interior block rather than a step.
    // The medial line counts frontage facing the ray across the block, but not the street across a
    // corner this chain shares: there one corner lot takes the whole corner.
    const facing = segs.filter((g) => g.chain === -1 || (g.chain !== c.startLink && g.chain !== c.endLink) || g.chain === k);
    const cap = (m: number) => Math.min(diag, m <= design.max ? m : Math.max(design.target, 2 * design.max - m));
    const cache = new Map<string, number>();
    const rear = (r: Ray) => {
      const key = `${r.p.x.toFixed(6)},${r.p.y.toFixed(6)},${r.n.x.toFixed(6)},${r.n.y.toFixed(6)}`;
      let v = cache.get(key);
      if (v === undefined) {
        v = cap(squareMedial(r, facing, cornerRadius));
        // A lot that backs onto the edge of the block (the site boundary) runs to it, up to the maximum depth,
        // rather than leaving a strip of back land behind the target depth.
        // Past the maximum depth too, by up to the orphan grace, where the land left behind would have no frontage.
        if (v < graceDepth(design)) {
          const b = backEdge(r, ring, frontEdges, block.holes, row);
          if (b !== null && b > v && b <= graceDepth(design)) v = b + REACH_TOLERANCE;
        }
        cache.set(key, v);
      }
      return v;
    };
    // A corner already taken by the street across it: start where this chain's rays clear that corner lot.
    const subStart = c.startCorner && placed.has(c.startLink);
    const subEnd = c.endCorner && placed.has(c.endLink);
    let sLo = 0, sHi = path.length;
    if (subStart) sLo = clearFrom(path, normals, rear, taken, realLo, realHi, 1);
    if (subEnd) sHi = clearFrom(path, normals, rear, taken, realHi, realLo, -1);
    placed.add(k);
    if (sHi - sLo <= 1e-6) continue;
    const band = intersection(union(quads(path, normals, turns, rear, 0, path.length, curved)), [block]);
    // Only land that reaches this chain's own frontage: the end extensions can sweep across a court's
    // right-of-way into land on its far side, which belongs to that side's own frontage.
    const probes = c.pts.slice(1).map((q, i) => {
      const a = c.pts[i]!, nrm = leftOf(unit(pt(q.x - a.x, q.y - a.y)));
      return pt((a.x + q.x) / 2 + nrm.x * PROBE, (a.y + q.y) / 2 + nrm.y * PROBE);
    });
    const poly = (taken.length ? difference(band, taken) : band)
      .filter((p) => polygonArea(p) > 1e-6 && probes.some((q) => pointInPolygon(q, p)));
    if (!poly.length) continue;
    taken = [...taken, ...poly];
    // The measuring line: the frontage offset to the setback, its usable stretch inside the band.
    const measure = pathOf(offsetLeft(ext, Math.max(design.setback, 1e-4)));
    // A band split in pieces (land another band took crosses it) gives a strip per piece, so the first lot of
    // the run does not take in a separate piece the measuring line never reaches.
    const runs = poly.map((p) => ({ p, inside: insideStretch(measure, [p]) })).filter((x) => x.inside).sort((a, b) => a.inside![0] - b.inside![0]);
    runs.forEach(({ p, inside }, idx) => {
      const uLo = Math.max(inside![0], uOf(path, measure, sLo)), uHi = Math.min(inside![1], uOf(path, measure, sHi));
      if (uHi - uLo <= 1e-6) return;
      const first = idx === 0, last = idx === runs.length - 1;
      out.push({
        block: blockNo, piece, poly: runs.length > 1 ? [p] : poly, front: c.pts, ext: path, normals, turns,
        sLo: first ? sLo : sOf(path, measure, uLo), sHi: last ? sHi : sOf(path, measure, uHi), measure, uLo, uHi, rear,
        cornerStart: first && c.startCorner && !subStart, cornerEnd: last && c.endCorner && !subEnd, setback: design.setback, curved,
        zones: squared.map((z) => ({ u0: Math.max(uLo, uOf(path, measure, path.cum[z.from]!)), u1: Math.min(uHi, uOf(path, measure, path.cum[z.to]!)), width: z.width })).filter((z) => z.u1 - z.u0 > 1e-6),
      });
    });
  }
  return out;
}

/**
 * Side lot lines kept square to a court stem through a pinch (see frontChains) at vertex j of an extended chain:
 * the normals of the bend, and those beyond it that would still converge on the stem's last side line, take the
 * stem's normal, so the lots there keep their width to the rear and the pie lots start where the rays diverge.
 * The stem is the side with the longer straight run next to the bend. `window` bounds the bend's arc length.
 */
function squarePinch(ext: Pt[], normals: Pt[], j: number, window: number): { from: number; to: number; width: number } | null {
  if (j < 1 || j > ext.length - 2) return null;
  const turn = (v: number) => (v < 1 || v > ext.length - 2 ? 0 : Math.atan2(normals[v - 1]!.x * normals[v]!.y - normals[v - 1]!.y * normals[v]!.x, normals[v - 1]!.x * normals[v]!.x + normals[v - 1]!.y * normals[v]!.y));
  const seg = (i: number) => Math.hypot(ext[i + 1]!.x - ext[i]!.x, ext[i + 1]!.y - ext[i]!.y);
  // The bend: the convex vertices either side of j, within the window.
  let a = j, b = j, acc = 0;
  while (a - 1 >= 1 && turn(a - 1) > 0 && (acc += seg(a - 1)) <= window) a--;
  acc = 0;
  while (b + 1 <= ext.length - 2 && turn(b + 1) > 0 && (acc += seg(b)) <= window) b++;
  // The straight run next to it on each side (the extensions at the ends do not count).
  const run = (from: number, step: 1 | -1) => {
    let total = 0, bent = 0;
    for (let i = from; i >= 1 && i < ext.length - 2; i += step) {
      total += seg(i);
      bent += turn(step === 1 ? i + 1 : i);
      if (Math.abs(bent) > STRAIGHT_TURN) break;
    }
    return total;
  };
  const before = run(a - 1, -1), after = run(b, 1);
  const stemBefore = before >= after;
  const N = stemBefore ? normals[a - 1]! : normals[b]!;
  const P = stemBefore ? ext[a]! : ext[b]!, ref = stemBefore ? ext[b]! : ext[a]!;
  const side = Math.sign(N.x * (ref.y - P.y) - N.y * (ref.x - P.x));
  if (!side) return null;
  const first = stemBefore ? a : b - 1;
  let last = first - (stemBefore ? 1 : -1);
  for (let i = first; i >= 0 && i < normals.length; i += stemBefore ? 1 : -1) {
    const nn = normals[i]!;
    if (Math.sign(N.x * nn.y - N.y * nn.x) !== -side) break;
    normals[i] = N;
    last = i;
  }
  if (last === first - (stemBefore ? 1 : -1)) return null;
  // The squared stretch, as vertex indices along the chain, and its width across the side lot lines.
  const v0 = stemBefore ? first : last, v1 = stemBefore ? last + 1 : first + 1;
  const width = Math.abs((ext[v1]!.x - ext[v0]!.x) * N.y - (ext[v1]!.y - ext[v0]!.y) * N.x);
  return { from: v0, to: v1, width };
}

/** Length of the longest nearly straight run of a polyline (turning less than STRAIGHT_TURN over its length). */
function straightRun(pts: Pt[]): number {
  let best = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const h0 = Math.atan2(pts[i + 1]!.y - pts[i]!.y, pts[i + 1]!.x - pts[i]!.x);
    let run = 0;
    for (let k = i; k + 1 < pts.length; k++) {
      let d = Math.atan2(pts[k + 1]!.y - pts[k]!.y, pts[k + 1]!.x - pts[k]!.x) - h0;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) > STRAIGHT_TURN) break;
      run += Math.hypot(pts[k + 1]!.x - pts[k]!.x, pts[k + 1]!.y - pts[k]!.y);
    }
    best = Math.max(best, run);
  }
  return best;
}

/**
 * A ring without repeated points, zero-width spikes or straight-through
 * vertices (boolean operations leave all three), so chains and their end
 * directions follow the real block outline.
 */
function cleanRing(r: Pt[]): Pt[] {
  // Edges under a millimetre (the boolean operations leave them where curves meet) would split a frontage chain.
  let pts = r.filter((p, i) => Math.hypot(p.x - r[(i + 1) % r.length]!.x, p.y - r[(i + 1) % r.length]!.y) > MICRO_EDGE);
  for (let changed = true; changed && pts.length >= 3;) {
    changed = false;
    for (let i = 0; i < pts.length && pts.length >= 3; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length]!, b = pts[i]!, c = pts[(i + 1) % pts.length]!;
      const u = pt(b.x - a.x, b.y - a.y), v = pt(c.x - b.x, c.y - b.y);
      const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
      const cross = (u.x * v.y - u.y * v.x) / (lu * lv || 1), dot = (u.x * v.x + u.y * v.y) / (lu * lv || 1);
      // A spike doubles back on itself; a straight-through vertex adds nothing; a repeated point has no length.
      if (lu < 1e-6 || lv < 1e-6 || (Math.abs(cross) < 1e-9 && dot < 0) || (Math.abs(cross) < 1e-12 && dot > 0)) {
        pts.splice(i, 1);
        changed = true;
        i--;
      }
    }
    pts = pts.filter((p, i) => Math.hypot(p.x - pts[(i + 1) % pts.length]!.x, p.y - pts[(i + 1) % pts.length]!.y) > 1e-6);
  }
  return pts;
}

/**
 * A frontage polyline with small notches cut off: where the outline steps in and out over a metre or two
 * (right-of-way pieces that meet a little off line), the step is replaced by the straight line across it,
 * so the setback line offset from it does not loop. Curves (whose chords stay close to their arc) are kept.
 */
function unnotched(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    out.push(pts[i]!);
    let acc = 0, skip = -1;
    for (let j = i + 1; j < pts.length; j++) {
      acc += Math.hypot(pts[j]!.x - pts[j - 1]!.x, pts[j]!.y - pts[j - 1]!.y);
      if (acc > NOTCH) break;
      if (j > i + 1 && acc > NOTCH_MIN && Math.hypot(pts[j]!.x - pts[i]!.x, pts[j]!.y - pts[i]!.y) < NOTCH_RATIO * acc) skip = j;
    }
    if (skip > 0) i = skip - 1;
  }
  return out;
}

/** Extend an open polyline at both ends by d along its end directions, read over a couple of metres so a short last segment cannot skew it. */
function extendPath(pts: Pt[], d: number): Pt[] {
  const total = pathOf(pts).length;
  const span = Math.min(2, total / 2);
  const back = (from: Pt, list: Pt[]) => {
    let acc = 0;
    for (let i = 1; i < list.length; i++) {
      acc += Math.hypot(list[i]!.x - list[i - 1]!.x, list[i]!.y - list[i - 1]!.y);
      if (acc >= span) return unit(pt(from.x - list[i]!.x, from.y - list[i]!.y));
    }
    return unit(pt(from.x - list[list.length - 1]!.x, from.y - list[list.length - 1]!.y));
  };
  const a = pts[0]!, z = pts[pts.length - 1]!;
  const ta = back(a, pts), tz = back(z, [...pts].reverse());
  return [pt(a.x + ta.x * d, a.y + ta.y * d), ...pts, pt(z.x + tz.x * d, z.y + tz.y * d)];
}

/** Point and inward normal at arc length s; at a vertex, the normal bisects the bend. */
function rayAt(path: Path, normals: Pt[], s: number): Ray {
  const { pts, cum } = path;
  let i = 0;
  while (i < pts.length - 2 && cum[i + 1]! < s) i++;
  const a = pts[i]!, b = pts[i + 1]!;
  const l = cum[i + 1]! - cum[i]! || 1;
  const u = Math.max(0, Math.min(1, (s - cum[i]!) / l));
  let nrm = normals[i]!;
  const eps = 1e-6;
  if (u * l < eps && i > 0) nrm = unit(pt(normals[i - 1]!.x + nrm.x, normals[i - 1]!.y + nrm.y));
  else if ((1 - u) * l < eps && i + 1 < normals.length) nrm = unit(pt(normals[i + 1]!.x + nrm.x, normals[i + 1]!.y + nrm.y));
  return { p: pt(a.x + u * (b.x - a.x), a.y + u * (b.y - a.y)), n: nrm };
}

/**
 * Distance along a ray to the back of the block: the first edge that is not
 * street frontage (the site boundary) and faces the ray. Null when frontage
 * comes first. A ray from the end of a chain can run just outside a block
 * whose corner is not square, so the back edge is taken as reached when the
 * ray passes within a quarter of its length of the edge's end (a geometric
 * tolerance, not a standard).
 */
function backEdge(r: Ray, ring: Pt[], frontEdges: readonly boolean[], holes: readonly Pt[][], row: Polygon[]): number | null {
  let back = Infinity, front = Infinity;
  const test = (a: Pt, b: Pt, isFront: () => boolean, inner: Pt) => {
    const e = pt(b.x - a.x, b.y - a.y);
    const el = Math.hypot(e.x, e.y);
    const den = r.n.x * e.y - r.n.y * e.x;
    if (el < 1e-9 || Math.abs(den) < 1e-12) return;
    const t = ((a.x - r.p.x) * e.y - (a.y - r.p.y) * e.x) / den;
    if (t <= 1e-6) return;
    const u = ((a.x - r.p.x) * r.n.y - (a.y - r.p.y) * r.n.x) / den;
    if (isFront()) { if (u >= 0 && u <= 1 && t < front) front = t; return; }
    if (r.n.x * inner.x + r.n.y * inner.y > -FACING) return;
    const slack = Math.max(BACK_SLACK, 0.25 * t) / el;
    if (u >= -slack && u <= 1 + slack && t < back) back = t;
  };
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]!; test(a, b, () => frontEdges[i]!, leftOf(unit(pt(b.x - a.x, b.y - a.y)))); });
  for (const h of holes) h.forEach((a, i) => { const b = h[(i + 1) % h.length]!; test(a, b, () => fronts(a, b, row, false), pt(-(b.y - a.y), b.x - a.x)); });
  return Number.isFinite(back) && back < front ? back : null;
}

/**
 * How far a ray runs before it meets the locus equidistant from other
 * frontage (the medial line), capped; `facingOnly` counts only frontage
 * that faces the ray across the block. For each facing segment the meeting
 * point solves dist(p + t n, segment) = t; the nearest one wins.
 */
function medial(r: Ray, segs: Seg[], cap: number, facingOnly: boolean): number {
  let best = cap;
  const { p, n } = r;
  for (const s of segs) {
    const nm = n.x * s.m.x + n.y * s.m.y;
    if (facingOnly && nm > -FACING) continue;
    if (nm >= 1 - 1e-12) continue;
    const t = meet(p, n, s, nm);
    if (t > 1e-6 && t < best) best = t;
  }
  return best;
}

/**
 * The medial line as `medial` reads it, except where it bends only toward a rounded block corner across the way: near
 * the end of a double-loaded block the rear then runs on straight, midway to the facing frontage carried on past its
 * end by up to `reach`, so the two rows meet on one straight rear lot line rather than a wavy one.
 */
function squareMedial(r: Ray, segs: Seg[], reach: number): number {
  const m = medial(r, segs, Infinity, true);
  const winner = segs.find((g) => {
    const nm = r.n.x * g.m.x + r.n.y * g.m.y;
    return nm <= -FACING && nm < 1 - 1e-12 && Math.abs(meet(r.p, r.n, g, nm) - m) <= 1e-9 * (1 + m);
  });
  if (!winner || winner.chain !== -1) return m;
  let best = Infinity;
  for (const g of segs) {
    if (g.chain === -1) continue;
    const nm = r.n.x * g.m.x + r.n.y * g.m.y;
    if (nm > -FACING || nm >= 1 - 1e-12) continue;
    const d0 = (r.p.x - g.a.x) * g.m.x + (r.p.y - g.a.y) * g.m.y;
    if (d0 <= 0) continue;
    const t = d0 / (1 - nm);
    const q = pt(r.p.x + r.n.x * t, r.p.y + r.n.y * t);
    const dx = g.b.x - g.a.x, dy = g.b.y - g.a.y, L = Math.hypot(dx, dy);
    if (L < 1e-9) continue;
    const u = ((q.x - g.a.x) * dx + (q.y - g.a.y) * dy) / L;
    if (u < -reach || u > L + reach) continue;
    if (t < best) best = t;
  }
  return Number.isFinite(best) && best > m && best - m <= reach ? best : m;
}

function meet(p: Pt, n: Pt, s: Seg, nm: number): number {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L2 = dx * dx + dy * dy;
  const dist = (t: number) => {
    const q = pt(p.x + n.x * t, p.y + n.y * t);
    const u = L2 > 0 ? Math.max(0, Math.min(1, ((q.x - s.a.x) * dx + (q.y - s.a.y) * dy) / L2)) : 0;
    return Math.hypot(q.x - s.a.x - u * dx, q.y - s.a.y - u * dy);
  };
  const cands: number[] = [];
  const d0 = (p.x - s.a.x) * s.m.x + (p.y - s.a.y) * s.m.y;
  if (d0 > 0) cands.push(d0 / (1 - nm));
  for (const c of [s.a, s.b]) {
    const w = (c.x - p.x) * n.x + (c.y - p.y) * n.y;
    if (w > 1e-12) cands.push(((c.x - p.x) ** 2 + (c.y - p.y) ** 2) / (2 * w));
  }
  let best = Infinity;
  for (const t of cands) if (t > 0 && t < best && Math.abs(dist(t) - t) <= 1e-6 * (1 + t)) best = t;
  return best;
}

/**
 * Where a chain's rays first clear land already taken, walking from `from`
 * toward `to`: the first lot then has a square side line, and the corner lot
 * across the corner keeps the wedge.
 */
function clearFrom(path: Path, normals: Pt[], rear: (r: Ray) => number, taken: Polygon[], from: number, to: number, sign: 1 | -1): number {
  const blocked = (s: number) => {
    const r = rayAt(path, normals, s);
    const t = rear(r);
    const steps = Math.max(4, Math.ceil(t));
    for (let k = 1; k <= steps; k++) {
      const q = pt(r.p.x + r.n.x * (t * k) / steps, r.p.y + r.n.y * (t * k) / steps);
      if (taken.some((p) => pointInPolygon(q, p))) return true;
    }
    return false;
  };
  const span = Math.abs(to - from);
  let lo = from;
  if (!blocked(from)) return from;
  let hi = from;
  const step = 0.5;
  for (let d = step; d <= span; d += step) {
    const s = from + sign * d;
    if (!blocked(s)) { hi = s; break; }
    lo = s;
    if (d + step > span) return to;
  }
  for (let k = 0; k < 20; k++) {
    const mid = (lo + hi) / 2;
    if (blocked(mid)) lo = mid; else hi = mid;
  }
  return hi;
}

/**
 * The rays a lot or band is built from, between arc lengths sa and sb: the
 * ends, each vertex between (both normals), and a fan at reflex vertices so
 * the band has no gap where the frontage bends away.
 */
function raysBetween(path: Path, normals: Pt[], turns: number[], sa: number, sb: number, lattice: boolean): Ray[] {
  const out: Ray[] = [rayAt(path, normals, sa)];
  // Rays along a straight run as well, on a fixed lattice of arc length so a band and the lots cut from it
  // share their rear points: the rear between two rays is a straight line, and the medial line it follows can
  // bend between the ends of a long run (where a turning circle bulges into the block, say). Only on a block with
  // curved frontage: between straight streets the lattice adds only vertices, whose rounding leaves crumbs.
  const along = (i: number) => {
    if (!lattice) return;
    const s0 = path.cum[i]!, s1 = path.cum[i + 1]!;
    for (let k = Math.floor(Math.max(s0, sa) / RAY_STEP) + 1; k * RAY_STEP < Math.min(s1, sb) - 1e-6; k++) {
      const s = k * RAY_STEP;
      if (s <= s0 + 1e-6 || s <= sa + 1e-6) continue;
      const a = path.pts[i]!, b = path.pts[i + 1]!, f = (s - s0) / (s1 - s0 || 1);
      out.push({ p: pt(a.x + f * (b.x - a.x), a.y + f * (b.y - a.y)), n: normals[i]! });
    }
  };
  let seg = 0;
  while (seg < path.pts.length - 2 && path.cum[seg + 1]! <= sa) seg++;
  along(seg);
  for (let i = seg + 1; i < path.pts.length - 1; i++) {
    const s = path.cum[i]!;
    if (s >= sb - 1e-6) break;
    if (s <= sa + 1e-6) { along(i); continue; }
    const p = path.pts[i]!, a = normals[i - 1]!, b = normals[i]!;
    out.push({ p, n: a });
    const t = turns[i]!;
    if (t < 0) {
      const steps = Math.ceil(-t / FAN_STEP);
      const a0 = Math.atan2(a.y, a.x);
      for (let k = 1; k < steps; k++) { const ang = a0 + (t * k) / steps; out.push({ p, n: pt(Math.cos(ang), Math.sin(ang)) }); }
    }
    out.push({ p, n: b });
    along(i);
  }
  out.push(rayAt(path, normals, sb));
  return out;
}

/** Quads between consecutive rays, each ray cut at its rear depth; where two rays cross first, a triangle to the crossing. */
function quads(path: Path, normals: Pt[], turns: number[], rear: (r: Ray) => number, sa: number, sb: number, lattice = false): Polygon[] {
  const rays = raysBetween(path, normals, turns, sa, sb, lattice);
  const out: Polygon[] = [];
  for (let k = 0; k + 1 < rays.length; k++) {
    const r0 = rays[k]!, r1 = rays[k + 1]!;
    const t0 = rear(r0), t1 = rear(r1);
    const e0 = pt(r0.p.x + r0.n.x * t0, r0.p.y + r0.n.y * t0), e1 = pt(r1.p.x + r1.n.x * t1, r1.p.y + r1.n.y * t1);
    const x = crossAt(r0.p, e0, r1.p, e1);
    const ring = x ? [r0.p, r1.p, x] : [r0.p, r1.p, e1, e0];
    const area = ring.reduce((s, q, i) => { const w = ring[(i + 1) % ring.length]!; return s + q.x * w.y - w.x * q.y; }, 0) / 2;
    if (Math.abs(area) < 1e-9) continue;
    out.push({ outer: area > 0 ? ring : [...ring].reverse(), holes: [] });
  }
  return out;
}

/** Where segments ab and cd cross, strictly inside both, or null. */
function crossAt(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = pt(b.x - a.x, b.y - a.y), s = pt(d.x - c.x, d.y - c.y);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9 ? pt(a.x + t * r.x, a.y + t * r.y) : null;
}

/** Offset an open polyline to its left by d, mitring the bends; vertex for vertex, so arc lengths map across. */
function offsetLeft(pts: Pt[], d: number): Pt[] {
  if (d === 0) return [...pts];
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]!, next = pts[Math.min(pts.length - 1, i + 1)]!;
    let t: Pt;
    if (i === 0) t = unit(pt(next.x - pts[0]!.x, next.y - pts[0]!.y));
    else if (i === pts.length - 1) t = unit(pt(pts[i]!.x - prev.x, pts[i]!.y - prev.y));
    else t = avgDir(prev, pts[i]!, next);
    let scale = 1;
    if (i > 0 && i < pts.length - 1) {
      const t1 = unit(pt(pts[i]!.x - prev.x, pts[i]!.y - prev.y));
      scale = 1 / Math.max(0.25, t1.x * t.x + t1.y * t.y); // mitre length, capped
    }
    out.push(pt(pts[i]!.x - t.y * d * scale, pts[i]!.y + t.x * d * scale));
  }
  return out;
}

function avgDir(a: Pt, b: Pt, c: Pt): Pt {
  const l1 = Math.hypot(b.x - a.x, b.y - a.y) || 1, l2 = Math.hypot(c.x - b.x, c.y - b.y) || 1;
  return unit(pt((b.x - a.x) / l1 + (c.x - b.x) / l2, (b.y - a.y) / l1 + (c.y - b.y) / l2));
}

/** Arc length along the measuring line for arc length s along the frontage (they share vertices). */
function uOf(front: Path, measure: Path, s: number): number {
  const { cum } = front;
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1]! < s) i++;
  const l = cum[i + 1]! - cum[i]!;
  const f = l > 0 ? Math.max(0, Math.min(1, (s - cum[i]!) / l)) : 0;
  return measure.cum[i]! + f * (measure.cum[i + 1]! - measure.cum[i]!);
}

function sOf(front: Path, measure: Path, u: number): number {
  const { cum } = measure;
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1]! < u) i++;
  const l = cum[i + 1]! - cum[i]!;
  const f = l > 0 ? Math.max(0, Math.min(1, (u - cum[i]!) / l)) : 0;
  return front.cum[i]! + f * (front.cum[i + 1]! - front.cum[i]!);
}

/** Point, tangent and left normal at arc length s along a path. */
function at(path: Path, s: number): { p: Pt; t: Pt; n: Pt } {
  const { pts, cum } = path;
  let i = 0;
  while (i < pts.length - 2 && cum[i + 1]! < s) i++;
  const a = pts[i]!, b = pts[i + 1]!;
  const len = cum[i + 1]! - cum[i]! || 1;
  const u = Math.max(0, Math.min(1, (s - cum[i]!) / len));
  const t = pt((b.x - a.x) / len, (b.y - a.y) / len);
  return { p: pt(a.x + u * (b.x - a.x), a.y + u * (b.y - a.y)), t, n: leftOf(t) };
}

/** The longest stretch of a path inside the polygons, as arc lengths. */
function insideStretch(path: Path, polys: Polygon[]): [number, number] | null {
  const cuts = [0, path.length];
  const ext = path.pts;
  for (let i = 0; i + 1 < ext.length; i++) {
    for (const poly of polys) {
      for (const r of [poly.outer, ...poly.holes]) {
        for (let j = 0; j < r.length; j++) {
          const x = segX(ext[i]!, ext[i + 1]!, r[j]!, r[(j + 1) % r.length]!);
          if (x !== null) cuts.push(path.cum[i]! + x * (path.cum[i + 1]! - path.cum[i]!));
        }
      }
    }
  }
  cuts.sort((p, q) => p - q);
  let best: [number, number] | null = null;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const s0 = cuts[k]!, s1 = cuts[k + 1]!;
    if (s1 - s0 < 1e-6) continue;
    const mid = at(path, (s0 + s1) / 2).p;
    if (!polys.some((p) => pointInPolygon(mid, p))) continue;
    if (best && Math.abs(s0 - best[1]) < 1e-6) best = [best[0], s1];
    else if (!best || s1 - s0 > best[1] - best[0]) best = [s0, s1];
  }
  return best;
}

function segX(a: Pt, b: Pt, c: Pt, d: Pt): number | null {
  const r = pt(b.x - a.x, b.y - a.y), s = pt(d.x - c.x, d.y - c.y);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// ---------------------------------------------------------------------------
// Rules and sizing

function inputsFor(t: Typology) {
  return {
    zone: t.zone, typology: t.kind, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
    individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0,
  };
}

/**
 * Rule value for a role: the by-law requirement (checked against) and the
 * value to build with. An override is a proposed value: as-of-right ignores
 * it, flex accepts it only within the rule, relief accepts it and logs it.
 */
function param(rules: LoadedRuleset, ruleId: string, ctx: Record<string, number | string | boolean>, mode: ComplianceMode, opts: ResolveOptions, ref: string) {
  const rule = resolve(rules, ruleId, ctx, { settings: opts.settings });
  const proposed = resolve(rules, ruleId, ctx, opts);
  const r = resolveParameter(rule, proposed.overriddenBy ? proposed.value : undefined, mode, ref);
  return { rule, value: r.value, violation: r.violation };
}

/** Lot width for a typology in a strip of the given depth. */
function size(t: Typology, depth: number, ratio: number, rules: LoadedRuleset, mode: ComplianceMode, opts: ResolveOptions): Sizing {
  const ctx = inputsFor(t);
  const f = param(rules, 'lot.frontage.min', ctx, mode, opts, t.id);
  const areaReq = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: f.rule.value }, { settings: opts.settings });
  const design = t.targetFrontage ?? f.value;
  const areaWidth = depth > 0 ? areaReq.value / depth : 0;
  // The design ratio: a deep lot is widened rather than left as a narrow strip.
  const ratioWidth = Number.isFinite(ratio) && ratio > 0 ? depth / ratio : 0;
  // As-of-right and flex never go below the minimum frontage or the width that meets minimum area.
  // Relief builds what is asked (a target below the minimum, or an override); each lot logs the deviation.
  const width = mode === 'relief' ? Math.max(design, ratioWidth) : Math.max(design, f.rule.value, areaWidth, ratioWidth);
  const module = t.kind === 'semi-detached' ? 2 : t.kind === 'townhouse' ? (t.unitsPerRow?.max ?? 6) : 1;
  return { typology: t, width: width > 0 ? width : f.rule.value, module };
}

/**
 * Extra width for a corner lot: the flanking street setback the ruleset asks
 * of a corner lot, less the interior side yard it replaces. Zero where the
 * ruleset has no flanking street rule for these typologies.
 */
function cornerWidening(active: Typology[], rules: LoadedRuleset, opts: ResolveOptions): number {
  if (!rules.rules.has('lot.setback.sideStreet.min')) return 0;
  let extra = 0;
  for (const t of active) {
    const fr = resolve(rules, 'lot.frontage.min', inputsFor(t), { settings: opts.settings }).value;
    const street = resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, frontageRequired: fr, adjacentLotFrontsSideStreet: true }, { settings: opts.settings });
    if (!street) continue;
    const side = resolve(rules, 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: fr }, { settings: opts.settings }).value;
    extra = Math.max(extra, street.value - side);
  }
  return extra;
}

/** How many lots of this typology to place in the remaining run (0 if none fit). */
function moduleFor(s: Sizing, remaining: number): number {
  const fit = Math.floor((remaining + 1e-9) / s.width);
  if (s.typology.kind === 'townhouse') {
    const min = s.typology.unitsPerRow?.min ?? 3;
    return fit >= min ? Math.min(fit, s.module) : 0;
  }
  return fit >= s.module ? s.module : 0;
}

// ---------------------------------------------------------------------------
// Cutting and checking

/** Length of boundary two lots share: points sampled along the edges of a that lie on the boundary of b. */
function sharedLength(a: Polygon, b: Polygon): number {
  const tol = 0.02, step = 0.25;
  const onB = (p: Pt) => b.outer.some((q, i) => { const r = b.outer[(i + 1) % b.outer.length]!, dx = r.x - q.x, dy = r.y - q.y, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((p.x - q.x) * dx + (p.y - q.y) * dy) / l2)) : 0; return Math.hypot(p.x - q.x - t * dx, p.y - q.y - t * dy) < tol; });
  let total = 0;
  for (let i = 0; i < a.outer.length; i++) {
    const p = a.outer[i]!, q = a.outer[(i + 1) % a.outer.length]!, l = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(l / step));
    for (let k = 0; k < n; k++) if (onB(pt(p.x + ((q.x - p.x) * (k + 0.5)) / n, p.y + ((q.y - p.y) * (k + 0.5)) / n))) total += l / n;
  }
  return total;
}

/**
 * How much width each lot gives a short lot at index `bad`: from the nearest
 * lots outward on both sides, each up to what it can spare, until `need` is met.
 */
function spread(gives: number[], bad: number, need: number): number[] {
  const take = gives.map(() => 0);
  let rest = need;
  for (let d = 1; rest > 1e-9 && (bad - d >= 0 || bad + d < gives.length); d++) {
    const side = [bad - d, bad + d].filter((k) => k >= 0 && k < gives.length);
    const avail = side.reduce((a, k) => a + gives[k]!, 0);
    if (avail <= 0) continue;
    const f = Math.min(1, rest / avail);
    for (const k of side) take[k] = gives[k]! * f;
    rest -= avail * f;
  }
  return take;
}

function cutStrip(strip: Strip, slots: Slot[], rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts, memo?: Map<string, Built>): Built[] {
  const done: Polygon[] = [];
  // A lot depends only on its own slot and the lots cut before it, so re-cuts reuse what did not change.
  let chain = '';
  return slots.map((sl, k) => {
    // Side lot lines on the frontage normal: the first and last lots run to the ends of the band.
    const sa = k === 0 ? strip.sLo : sOf(strip.ext, strip.measure, sl.s0);
    const sb = k === slots.length - 1 ? strip.sHi : sOf(strip.ext, strip.measure, sl.s1);
    const corner = (k === 0 && strip.cornerStart) || (k === slots.length - 1 && strip.cornerEnd);
    const u0 = Math.max(strip.uLo, sl.s0), u1 = Math.min(strip.uHi, sl.s1);
    chain += `|${sa},${sb},${u0},${u1},${sl.t.id},${sl.openStart},${sl.openEnd},${sl.merged},${corner},${!!sl.void}`;
    if (sl.void) {
      const none = buildLot(strip, sl, { outer: [], holes: [] }, u0, u1, corner, rules, mode, opts);
      return { ...none, short: false, shapeBad: false };
    }
    const hit = memo?.get(chain);
    if (hit) {
      if (hit.lot.polygon.outer.length) done.push(hit.lot.polygon);
      return { ...hit, slot: sl };
    }
    let parts = intersection(union(quads(strip.ext, strip.normals, strip.turns, strip.rear, sa, sb, strip.curved)), strip.poly);
    if (done.length) parts = difference(parts, done);
    const poly = tidy(parts.sort((p, q) => polygonArea(q) - polygonArea(p))[0]);
    if (poly.outer.length) done.push(poly);
    const b = squaredOff(filled(buildLot(strip, sl, poly, u0, u1, corner, rules, mode, opts), sa, sb, done, rules, mode, opts), rules, mode, opts);
    if (poly.outer.length) done.splice(done.indexOf(poly), 1, b.lot.polygon);
    memo?.set(chain, b);
    return b;
  });
}

/**
 * A lot notched by land no band cuts lots from (a wedge left between two
 * bands) takes in that land, within its own side lines and depth, where that
 * makes it pass every rule.
 */
function filled(b: Built, sa: number, sb: number, done: Polygon[], rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts): Built {
  const land = opts.free?.get(b.strip.piece);
  if (!b.shapeBad || !land?.length || !b.lot.polygon.outer.length) return b;
  const { strip } = b;
  const m = at(strip.measure, (b.u0 + b.u1) / 2).p;
  const a0 = rayAt(strip.ext, strip.normals, sa), a1 = rayAt(strip.ext, strip.normals, sb);
  const dir = unit(pt(a0.n.x + a1.n.x, a0.n.y + a1.n.y));
  const far = Math.max(...b.lot.polygon.outer.map((q) => (q.x - m.x) * dir.x + (q.y - m.y) * dir.y)) + strip.setback;
  const own = union(quads(strip.ext, strip.normals, strip.turns, () => far, sa, sb));
  let extra = intersection(land, own);
  const others = done.filter((q) => q !== b.lot.polygon);
  if (others.length) extra = difference(extra, others);
  if (totalArea(extra) < 1e-3) return b;
  const joined = tidy(union([b.lot.polygon], extra).sort((p, q) => polygonArea(q) - polygonArea(p))[0]);
  const next = buildLot(strip, b.slot, joined, b.u0, b.u1, b.corner, rules, mode, opts);
  return next.short ? b : { ...next, lot: { ...next.lot, merged: true } };
}

/** Steps tried when squaring off a lot's rear (m): a search setting. */
const TRIM_STEP = 1;

/**
 * A lot that fails a shape rule only because of its rear (a notch where two
 * rear lines meet, a tail along a neighbour, a jagged site edge) is cut back
 * by a straight rear line square to its centreline, as deep as it can be while
 * it passes every rule. The land behind returns to the leftover, where it can
 * join the lot behind or a labelled block.
 */
function squaredOff(b: Built, rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts): Built {
  if (!b.shapeBad || !b.lot.polygon.outer.length) return b;
  const { strip, slot, u0, u1, corner } = b;
  const m = at(strip.measure, (u0 + u1) / 2).p;
  const a0 = rayAt(strip.ext, strip.normals, sOf(strip.ext, strip.measure, u0));
  const a1 = rayAt(strip.ext, strip.normals, sOf(strip.ext, strip.measure, u1));
  const dir = unit(pt(a0.n.x + a1.n.x, a0.n.y + a1.n.y));
  const ring = b.lot.polygon.outer;
  const far = Math.max(...ring.map((q) => (q.x - m.x) * dir.x + (q.y - m.y) * dir.y));
  const side = pt(-dir.y, dir.x);
  for (let t = far - TRIM_STEP; t > strip.setback + TRIM_STEP; t -= TRIM_STEP) {
    const c = pt(m.x + dir.x * t, m.y + dir.y * t);
    const keep = polygonOf([pt(c.x - side.x * FAR / 10, c.y - side.y * FAR / 10), pt(c.x + side.x * FAR / 10, c.y + side.y * FAR / 10),
      pt(c.x + side.x * FAR / 10 - dir.x * FAR / 10, c.y + side.y * FAR / 10 - dir.y * FAR / 10), pt(c.x - side.x * FAR / 10 - dir.x * FAR / 10, c.y - side.y * FAR / 10 - dir.y * FAR / 10)]);
    const piece = tidy(intersection([b.lot.polygon], [keep]).sort((p, q) => polygonArea(q) - polygonArea(p))[0]);
    if (!piece.outer.length) break;
    const next = buildLot(strip, slot, piece, u0, u1, corner, rules, mode, opts);
    if (!next.short) return next;
    // Too small now: cutting further back cannot help.
    if (next.lot.area < (next.lot.requirements.area?.value ?? 0)) break;
  }
  return b;
}

function polygonOf(r: Pt[]): Polygon {
  const a = r.reduce((s, q, i) => { const w = r[(i + 1) % r.length]!; return s + q.x * w.y - w.x * q.y; }, 0);
  return { outer: a > 0 ? r : [...r].reverse(), holes: [] };
}

/** Hairlines narrower than twice this are cut off a lot (m): boolean cutting leaves zero-width tails along shared lines. A drawing tolerance. */
const HAIRLINE = 0.01;
/** Less area than this taken off by the hairline test means there was none (m²): the micron lattice. */
const HAIRLINE_AREA = 1e-6;

/** A spur turns back on itself within this angle (radians): a zero-width tail left by boolean cutting. A drawing tolerance. */
const SPUR = 1e-5;
/** Vertices closer than this (m) count as one when looking for spurs. A drawing tolerance. */
const DOUBLED = 1e-5;

/** The polygon without zero-width spurs: vertices where the outline runs out and straight back. Area is unchanged. */
function unspurred(poly: Polygon): Polygon {
  const fix = (ring: Pt[]) => {
    const out = [...ring];
    let a2 = 0;
    for (let k = 0; k < ring.length; k++) a2 += ring[k]!.x * ring[(k + 1) % ring.length]!.y - ring[(k + 1) % ring.length]!.x * ring[k]!.y;
    const orient = a2 >= 0 ? 1 : -1;
    for (let i = 0; out.length > 3 && i < out.length;) {
      // The previous vertex, passing over doubled vertices, which would hide the turn.
      let back = 1;
      while (back < out.length - 2 && Math.hypot(out[i]!.x - out[(i - back + out.length) % out.length]!.x, out[i]!.y - out[(i - back + out.length) % out.length]!.y) < DOUBLED) back++;
      const a = out[(i - back + out.length) % out.length]!, b = out[i]!, c = out[(i + 1) % out.length]!;
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      // Only a spur that sticks out: dropping a notch's tip would push the outline into the neighbour beside it.
      const out_ = orient * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) <= 0;
      if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < SPUR && out_) {
        // Remove the spur tip and its doubles.
        const gone = Array.from({ length: Math.min(back, out.length - 3) }, (_, k) => (i - k + out.length) % out.length).sort((x, y) => y - x);
        for (const j of gone) out.splice(j, 1);
        i = Math.max(0, Math.min(...gone) - 1);
      } else i++;
    }
    return out;
  };
  return { outer: fix(poly.outer), holes: poly.holes.map(fix) };
}

/** Vertices within this of the straight line through their neighbours are dropped (m): the micron lattice of the boolean operations. A drawing tolerance. */
const COLLINEAR = 2e-6;
/** Lattice steps searched either way for the point nearest a block outline (see outlineSnap). A drawing tolerance. */
const SNAP_REACH = 2;
const BACK_LAND = 'Back land: no usable street frontage. Use as a park, walkway or future development block.';
/** The reason a block wide enough for a park is not one (SPEC 22.1). */
export const NO_PUBLIC_ACCESS = 'Block: wide enough for a park, but no public access (no frontage on a public street and no public walkway block to one).';
/** A leftover piece smaller than this (m²) that a lot takes in does not make it a merged lot: a sliver of the cutting, not land. A drawing tolerance. */
const SLIVER_AREA = 1;
/** Drop corners on shared lot lines to meet the corner budget (off: it turned side lot lines off square to the street). */
const SNAP_SHARED = false;
/**
 * A lot may run past the maximum lot depth by this share of the target depth, and no further, where that takes in land
 * that would otherwise have no frontage (SPEC 7.3: an orphan is never left). A design default (rulesets/OPEN_QUESTIONS.md).
 */
export const ORPHAN_DEPTH_GRACE = 0.5;
/** The deepest a lot may run to take in land that would otherwise be orphaned (m). */
const graceDepth = (d: Design) => (Number.isFinite(d.max) ? d.max + ORPHAN_DEPTH_GRACE * (Number.isFinite(d.target) ? d.target : 0) : d.max);
/** A lot that has taken in leftover land of at least this share of its own area counts as merged; less is a little more depth at its rear. A reporting setting, not a standard. */
const FOLD_MERGE_SHARE = 0.1;
const REMNANT = 'Remnant: below the minimum lot area and cannot join a lot without breaking a standard. Use as walkway or landscape, or merge by hand.';
/** Leftover pieces smaller than this (m²) are crumbs of the boolean cutting, not land: a square centimetre. A drawing tolerance. */
const CRUMB = 1e-4;
/** An edge whose direction is within this cosine of the lot's depth direction runs with the depth: a side lot line. A drawing tolerance. */
const SIDE_ALONG = 0.7;
/** Distance tolerance (m) for vertices that tie as farthest from the front lot line: a millimetre, well clear of the micron moves made by straighten, so a reading does not flip when a lot is measured again. */
const FARTHEST = 1e-3;

/**
 * The polygon without hairline tails and slivers (shrunk and grown back by
 * HAIRLINE, mitred so real corners keep their shape, kept inside the original,
 * largest piece). What is cut off joins the leftover land.
 */
function tidy(poly: Polygon | undefined): Polygon {
  if (!poly || !poly.outer.length) return { outer: [], holes: [] };
  poly = unspurred(poly);
  const back = intersection(offset(offset([poly], -HAIRLINE), HAIRLINE), [poly]).sort((p, q) => polygonArea(q) - polygonArea(p))[0];
  // Only where there is a hairline to remove: otherwise the original edges stay exactly where they were.
  const cut = back ? polygonArea(poly) - polygonArea(back) : 0;
  const p = back && cut > HAIRLINE_AREA && polygonArea(back) > 0.5 * polygonArea(poly) ? back : poly;
  return p;
}

/**
 * Drop the straight-through vertices of each lot's outer ring. A vertex that
 * is only within COLLINEAR of the line through its neighbours is moved onto
 * that line in every other lot and piece that shares it, so shared edges stay
 * shared and the pieces still tile the block.
 */
function straighten(items: { polygon: Polygon }[], blocks: Polygon[], snapToOutline = false, fixedLots: ReadonlySet<object> = new Set()): void {
  const key = (p: Pt) => `${p.x},${p.y}`;
  const onBlock = onOutline(blocks);
  const moved = new Map<string, Pt>();
  const drop = items.map(() => new Set<number>());
  items.forEach((it, idx) => {
    if (!('number' in it) || fixedLots.has(it)) return; // remnants, and lots with a hairline tail, keep their vertices
    const ring = it.polygon.outer;
    const keep = dropStraight(ring, onBlock);
    if (keep.length === ring.length) return;
    const kept = new Set(keep);
    ring.forEach((v, i) => {
      if (kept.has(v)) return;
      // Neighbours that stay, either side.
      let a = i, c = i;
      do a = (a - 1 + ring.length) % ring.length; while (!kept.has(ring[a]!));
      do c = (c + 1) % ring.length; while (!kept.has(ring[c]!));
      const P = ring[a]!, Q = ring[c]!, dx = Q.x - P.x, dy = Q.y - P.y, l2 = dx * dx + dy * dy || 1;
      const f = ((v.x - P.x) * dx + (v.y - P.y) * dy) / l2;
      if (!moved.has(key(v))) moved.set(key(v), pt(P.x + f * dx, P.y + f * dy));
      drop[idx]!.add(i);
    });
  });
  // Copies of a dropped vertex a lattice step away in another piece move with it, so no sliver opens between them.
  if (moved.size) {
    const cell = (x: number) => Math.round(x / (10 * DOUBLED));
    const near = new Map<string, Pt[]>();
    for (const [k, to] of moved) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      const c = `${cell(x)},${cell(y)}`;
      (near.get(c) ?? near.set(c, []).get(c)!).push(pt(x, y), to);
    }
    for (const it of items) for (const v of [...it.polygon.outer, ...it.polygon.holes.flat()]) {
      const k = key(v);
      if (moved.has(k)) continue;
      let to: Pt | null = null;
      for (let dx = -1; dx <= 1 && !to; dx++) for (let dy = -1; dy <= 1 && !to; dy++) {
        const list = near.get(`${cell(v.x) + dx},${cell(v.y) + dy}`) ?? [];
        for (let m = 0; m < list.length; m += 2) if (Math.hypot(list[m]!.x - v.x, list[m]!.y - v.y) < DOUBLED) { to = list[m + 1]!; break; }
      }
      if (to) moved.set(k, to);
    }
  }
  // Vertices on the block outline (between its corners) go to the lattice point nearest the outline, so the
  // lots along it leave as little sliver against the block as the lattice allows.
  // A vertex stays where an edge running from it carries another piece's vertex part way along: moving it would
  // swing that edge across the other piece.
  const snap = snapToOutline ? outlineSnap(blocks) : () => null;
  // Rings as they will be: without the vertices dropped above.
  const rings = items.flatMap((it, idx) => [it.polygon.outer.filter((_, i) => !drop[idx]!.has(i)), ...it.polygon.holes]);
  const all = rings.flat();
  const ends = new Map<string, Pt[]>();
  for (const r of rings) r.forEach((v, i) => {
    const k = key(v), list = ends.get(k) ?? [];
    list.push(r[(i + 1) % r.length]!, r[(i - 1 + r.length) % r.length]!);
    ends.set(k, list);
  });
  const carries = (v: Pt, w: Pt) => {
    const dx = w.x - v.x, dy = w.y - v.y, l = Math.hypot(dx, dy);
    if (l < COLLINEAR) return false;
    return all.some((q) => {
      const f = ((q.x - v.x) * dx + (q.y - v.y) * dy) / (l * l);
      return f * l > COLLINEAR && (1 - f) * l > COLLINEAR && Math.abs(dx * (q.y - v.y) - dy * (q.x - v.x)) / l < 10 * COLLINEAR;
    });
  };
  // Copies of one corner a lattice step apart move together, to one point.
  const groups: { at: Pt; s: Pt; members: Pt[] }[] = [];
  const seen = new Set<string>();
  for (const v of all) {
    const k = key(v);
    if (moved.has(k) || seen.has(k)) continue;
    seen.add(k);
    const g = groups.find((x) => Math.hypot(x.at.x - v.x, x.at.y - v.y) < DOUBLED);
    if (g) { g.members.push(v); continue; }
    const s = snap(v);
    if (s) groups.push({ at: v, s, members: [v] });
  }
  for (const g of groups) {
    if (g.members.some((v) => (ends.get(key(v)) ?? []).some((w) => carries(v, w)))) continue;
    for (const v of g.members) moved.set(key(v), g.s);
  }
  items.forEach((it, idx) => {
    const fix = (r: Pt[], outer: boolean) => {
      const out = r.filter((_, i) => !(outer && drop[idx]!.has(i))).map((p) => moved.get(key(p)) ?? p);
      // Copies of one corner now coincide: keep one.
      return out.filter((p, i) => { const q = out[(i + 1) % out.length]!; return out.length < 4 || p.x !== q.x || p.y !== q.y; });
    };
    if (moved.size) it.polygon = { outer: fix(it.polygon.outer, true), holes: it.polygon.holes.map((h) => fix(h, false)) };
  });
}

/**
 * For a point on an edge of the given outlines (within ten times COLLINEAR, not at a corner), the lattice point
 * (TOL) nearest that edge's line, close to the point; otherwise null.
 */
function outlineSnap(polys: Polygon[]): (v: Pt) => Pt | null {
  const edges = polys.flatMap((b) => [b.outer, ...b.holes].flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const)));
  return (v: Pt) => {
    for (const [a, b] of edges) {
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy);
      if (l < COLLINEAR) continue;
      const f = ((v.x - a.x) * dx + (v.y - a.y) * dy) / (l * l);
      if (f * l < 10 * COLLINEAR || (1 - f) * l < 10 * COLLINEAR) continue;
      const off = (p: Pt) => Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / l;
      if (off(v) >= 10 * COLLINEAR) continue;
      let best = v, bestOff = off(v);
      const ix = Math.round(v.x / TOL), iy = Math.round(v.y / TOL);
      for (let i = -SNAP_REACH; i <= SNAP_REACH; i++) for (let j = -SNAP_REACH; j <= SNAP_REACH; j++) {
        const q = pt((ix + i) * TOL, (iy + j) * TOL), o = off(q);
        if (o < bestOff - 1e-12) { best = q; bestOff = o; }
      }
      return best === v ? null : best;
    }
    return null;
  };
}

/** A test for points on the outlines of the given polygons (within ten times COLLINEAR). */
function onOutline(polys: Polygon[]): (v: Pt) => boolean {
  const edges = polys.flatMap((b) => [b.outer, ...b.holes].flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]!] as const)));
  return (v: Pt) => edges.some(([a, b]) => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, f = l2 ? Math.max(0, Math.min(1, ((v.x - a.x) * dx + (v.y - a.y) * dy) / l2)) : 0;
    return Math.hypot(v.x - a.x - f * dx, v.y - a.y - f * dy) < 10 * COLLINEAR;
  });
}

/**
 * A ring without vertices that sit on the straight line between their
 * neighbours. Vertices on a block's outline (`fixed`) stay: moving them would
 * open a gap against the block.
 */
function dropStraight(ring: Pt[], fixed?: (v: Pt) => boolean): Pt[] {
  const out = [...ring];
  for (let i = 0; out.length > 3 && i < out.length;) {
    const a = out[(i - 1 + out.length) % out.length]!, b = out[i]!, c = out[(i + 1) % out.length]!;
    const dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy);
    const along = l > 0 ? ((b.x - a.x) * dx + (b.y - a.y) * dy) / (l * l) : -1;
    if (l > 0 && along > 0 && along < 1 && Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx) / l < COLLINEAR && !fixed?.(b)) { out.splice(i, 1); i = Math.max(0, i - 1); } else i++;
  }
  return out;
}

const SHAPE_CITATION = {
  document: 'Plot lot shape parameters',
  clause: 'Generator parameter (not a by-law standard)',
  text: 'A lot reaches a street, stays at least a set fraction of the minimum lot frontage wide along its whole depth, has no interior angle below a set minimum, and fills a set share of its widest width times its depth.',
};

/** The ring's vertices farthest from the straight line through the ends of the front lot line, in ring order (empty if fewer than two). */
function farthestRun(ring: readonly Pt[], front: readonly Pt[]): Pt[] {
  if (front.length < 2 || ring.length < 3) return [];
  const a = front[0]!, z = front[front.length - 1]!, l = Math.hypot(z.x - a.x, z.y - a.y);
  if (l < COLLINEAR) return [];
  const dist = (p: Pt) => Math.abs((z.x - a.x) * (p.y - a.y) - (z.y - a.y) * (p.x - a.x)) / l;
  const top = Math.max(...ring.map(dist));
  return ring.filter((p) => dist(p) > top - FARTHEST);
}

function buildLot(
  strip: Strip, sl: Slot, poly: Polygon, u0: number, u1: number, corner: boolean,
  rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts,
): Built {
  const t = sl.t;
  const ref = 'lot';
  // Measured as it will be drawn: without straight-through vertices (see straighten), so each side lot line is one edge.
  const raw = poly;
  poly = { outer: raw.outer.length ? dropStraight(raw.outer) : raw.outer, holes: raw.holes };
  const area = polygonArea(poly);
  // Lot centreline: from the middle of the frontage at the setback, inward, bisecting the two side lot lines.
  const m = at(strip.measure, (u0 + u1) / 2);
  const a0 = rayAt(strip.ext, strip.normals, sOf(strip.ext, strip.measure, u0));
  const a1 = rayAt(strip.ext, strip.normals, sOf(strip.ext, strip.measure, u1));
  const dir = unit(pt(a0.n.x + a1.n.x, a0.n.y + a1.n.y));
  // Frontage (800.50(445)): the chord at the setback, square to the lot centreline from the middle of
  // the front lot line to the middle of the rear lot line. On a straight run that is the slot width.
  const lines = frontAndRear(poly, strip.front);
  const { rear: ringRear } = lines;
  // The front lot line has to face a street: a chain edge on the site boundary, or beside no right-of-way, is no frontage.
  const front = lines.front.length >= 2 && lines.front.slice(1).some((q, i) => facesRow(lines.front[i]!, q, poly, opts.row)) ? lines.front : [];
  const r0 = pt(a0.p.x + a0.n.x * strip.rear(a0), a0.p.y + a0.n.y * strip.rear(a0));
  const r1 = pt(a1.p.x + a1.n.x * strip.rear(a1), a1.p.y + a1.n.y * strip.rear(a1));
  // Where no setback applies (frontage measured on the front lot line), a straight front is measured along it.
  const straight = front.length >= 2 && front.every((q) => {
    const a = front[0]!, z = front[front.length - 1]!, l = Math.hypot(z.x - a.x, z.y - a.y) || 1;
    return Math.abs((z.x - a.x) * (q.y - a.y) - (z.y - a.y) * (q.x - a.x)) / l < 1e-6;
  });
  const measured = !poly.outer.length ? 0
    : front.length < 2 ? 0
    : strip.setback > 0 ? lotFrontageAtSetback(poly, front, ringRear.length >= 2 ? ringRear : [r0, r1], strip.setback).frontage
    : chordLength(poly, m.p, straight ? unit(pt(front[front.length - 1]!.x - front[0]!.x, front[front.length - 1]!.y - front[0]!.y)) : pt(-dir.y, dir.x));
  // Never more than the by-law reading of the lot as drawn: its front lot line is a whole run of its boundary on
  // the street (800.50(445)), which can differ from the frontage chain it was cut from where the lot runs on
  // round a turning circle or a lot took in land beside it. Read on the outline as drawn, vertices and all.
  const ownSetback = strip.setback > 0 ? resolve(rules, 'lot.setback.front.min', { zone: t.zone, neighbourAverage: 0 }, { settings: opts.settings }).value : 0;
  const byLaw = ownSetback > 0 && measured > 0 ? definitionFrontages(raw, opts.row, ownSetback) : [];
  const frontage = byLaw.length ? Math.min(measured, Math.max(...byLaw.map((x) => x.frontage))) : measured;
  const depth = poly.outer.length ? chordLength(poly, m.p, dir) : 0;

  const ctx = inputsFor(t);
  const ruleOnly = { settings: opts.settings };
  const req: Record<string, Requirement> = {};
  const violations: Violation[] = [];
  req.frontage = resolve(rules, 'lot.frontage.min', ctx, ruleOnly);
  const fr = req.frontage.value;
  req.area = resolve(rules, 'lot.area.min', { ...ctx, frontageRequired: fr }, ruleOnly);
  const vF = check(req.frontage, frontage, ref); if (vF) violations.push(vF);
  const vA = check(req.area, area, ref); if (vA) violations.push(vA);
  // Shape: real street frontage, no necks, no spikes or wedges (generator parameters, with the by-law minimum frontage as the width scale).
  const shapeRef = (id: string, title: string, unit: Violation['unit'], required: number, provided: number): Violation => ({
    ruleId: id, title, citation: SHAPE_CITATION, comparator: 'min', unit, required, provided, delta: provided - required, geometryRef: ref,
  });
  const shapeViolations: Violation[] = [];
  if (poly.outer.length) {
    let sh = measureShape(poly, front, ringRear.length >= 2 ? ringRear : [r0, r1], strip.setback, area, opts.shape);
    // Read a second way too, with the rear as the boundary farthest from the front lot line, and keep the worse
    // reading: a lot that flares out and then tapers to a point at the back passes the first reading but not this one.
    const far = farthestRun(poly.outer, front);
    if (!sh.landlocked && far.length >= 2) {
      const alt = measureShape(poly, front, far, strip.setback, area, opts.shape);
      sh = { ...sh, minWidth: Math.min(sh.minWidth, alt.minWidth), compactness: Math.min(sh.compactness, alt.compactness) };
    }
    // On the by-law lot lines too (the whole run of its boundary on the street as front lot line), wherever they give
    // the frontage the lot reports: where they set it (the front runs on past its chain), or agree with the chain.
    if (!sh.landlocked) for (const d of byLaw.filter((x) => x.frontage === frontage || Math.abs(x.frontage - frontage) <= BYLAW_AGREE * frontage)) {
      const alt = measureShape(raw, d.front, d.rear, ownSetback, area, opts.shape);
      if (!alt.landlocked) sh = { ...sh, minWidth: Math.min(sh.minWidth, alt.minWidth), compactness: Math.min(sh.compactness, alt.compactness) };
    }
    if (sh.landlocked) shapeViolations.push(shapeRef('lot.shape.streetFrontage', 'Street frontage', 'm', fr, 0));
    else {
      const wMin = opts.shape.minWidthFraction * fr;
      if (sh.minWidth < wMin - 1e-9) shapeViolations.push(shapeRef('lot.shape.width.min', 'Lot width along its depth', 'm', wMin, sh.minWidth));
      if (sh.minAngle < opts.shape.minAngleDeg - 1e-9) shapeViolations.push(shapeRef('lot.shape.angle.min', 'Smallest interior angle', 'degrees', opts.shape.minAngleDeg, sh.minAngle));
      if (sh.compactness < opts.shape.minCompactness - 1e-9) shapeViolations.push(shapeRef('lot.shape.compactness.min', 'Lot area over widest width times depth', 'ratio', opts.shape.minCompactness, sh.compactness));
    }
  }
  violations.push(...shapeViolations);
  const shapeBad = shapeViolations.length > 0;
  const short = !!(vF || vA) || shapeBad;

  const setback = (role: string, ruleId: string, c: Record<string, number | string | boolean>) => {
    const p = param(rules, ruleId, c, mode, opts, ref);
    req[role] = p.rule;
    if (p.violation) violations.push(p.violation);
    return p.value;
  };
  const frontSet = setback('front', 'lot.setback.front.min', { zone: t.zone, neighbourAverage: 0 });
  const rearSet = setback('rear', 'lot.setback.rear.min', { zone: t.zone, lotDepth: depth });
  const sideSet = setback('side', 'lot.setback.side.min', { zone: t.zone, typology: t.kind, frontageRequired: fr });
  const has = (id: string) => rules.rules.has(id);
  const sideStreet = corner && has('lot.setback.sideStreet.min') ? resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, frontageRequired: fr, adjacentLotFrontsSideStreet: false }, ruleOnly) : null;
  if (sideStreet) req.sideStreet = sideStreet;
  const depthMax = has('building.depth.max') ? resolveIfApplicable(rules, 'building.depth.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const lengthMax = has('building.length.max') ? resolveIfApplicable(rules, 'building.length.max', { zone: t.zone, frontageRequired: fr }, ruleOnly) : null;
  const coverage = has('lot.coverage.max') ? resolveIfApplicable(rules, 'lot.coverage.max', ctx, ruleOnly) : null;
  if (depthMax) req.depthMax = depthMax;
  if (lengthMax) req.lengthMax = lengthMax;
  if (coverage) req.coverage = coverage;

  // Envelope: take away a band along each front, rear and open side lot line.
  // The envelope is drawn only for lots that are kept, so it is made once the layout is settled (see Built.envelope).
  const makeEnvelope = (overrides: readonly LotLineOverride[] = []): EnvelopeResult => {
    let envelope: Polygon | null = null;
    const extra: Record<string, Requirement> = {};
    if (!poly.outer.length) return { envelope: null, lines: [], keptClear: false, extra };
    const ring = poly.outer;
    const bands: Polygon[] = [];
    const frontEdges: Pt[][] = [];
    // A line the person made an exterior side on a lot that is not a corner lot still takes the flanking street setback.
    let flank = sideStreet;
    const flankSetback = () => {
      if (!flank && has('lot.setback.sideStreet.min')) {
        flank = resolveIfApplicable(rules, 'lot.setback.sideStreet.min', { zone: t.zone, frontageRequired: fr, adjacentLotFrontsSideStreet: false }, ruleOnly);
        if (flank) extra.sideStreet = flank;
      }
      return flank;
    };
    const setbackFor: Record<LotLineRole, (open: boolean) => number> = {
      front: () => frontSet, secondFront: () => frontSet, rear: () => rearSet,
      interiorSide: (open) => (open ? sideSet : 0),
      // An exterior side abuts a street, so it is never a shared wall: it takes the flanking setback, else the side yard.
      exteriorSide: () => { const f = flankSetback(); return f ? f.value : sideSet; },
    };
    const lines: LotLine[] = [];
    for (const { a, b, role: auto, open } of lotLineRoles(ring, { front: strip.front, dir, start: a0, end: a1, corner, openStart: sl.openStart, openEnd: sl.openEnd })) {
      const mid = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const o = overrides.find((x) => Math.hypot(x.at.x - mid.x, x.at.y - mid.y) <= OVERRIDE_MATCH);
      const role = o?.role ?? auto;
      if (role === 'front' || role === 'secondFront') frontEdges.push([a, b]);
      const d = setbackFor[role](open);
      lines.push({ a, b, role, auto, setback: d, open });
      if (d > 0) bands.push(...bufferLine(extendSeg(a, b, d), d));
    }
    let env = bands.length ? difference([poly], bands) : [poly];
    const limit = Math.min(depthMax?.value ?? Infinity, lengthMax?.value ?? Infinity);
    if (Number.isFinite(limit) && frontEdges.length) {
      env = intersection(env, frontEdges.flatMap(([a, b]) => bufferLine(extendSeg(a!, b!, FAR / 10), frontSet + limit)));
    }
    // Easements and kept rights-of-way constrain the building, not the lot (SPEC 21.13).
    let keptClear = false;
    const near = opts.keepClear?.nearPolygon(poly) ?? [];
    if (near.length && env.length) {
      const before = totalArea(env);
      env = difference(env, near);
      keptClear = before - totalArea(env) > 1e-6;
    }
    envelope = env.sort((p, q) => polygonArea(q) - polygonArea(p))[0] ?? null;
    if (envelope && polygonArea(envelope) < 1e-6) envelope = null;
    return { envelope, lines, keptClear, extra };
  };
  return {
    short, shapeBad, strip, slot: sl, u0, u1, corner, envelope: makeEnvelope,
    lot: {
      id: '', number: 0, block: strip.block, typology: t.id, kind: t.kind, zone: t.zone,
      polygon: raw, envelope: null, lines: [], frontage, depth, area, corner, units: 1, merged: sl.merged, ...(sl.folded && !sl.merged ? { folded: true } : {}),
      status: violations.length ? 'relief' : 'pass', requirements: req, violations,
    },
  };
}

/** A stub at the end of a street run shorter than this (m) that turns more than STUB_TURN is a street end beside a side lot line, not front lot line: a drawing tolerance. */
/** How near a lot line has to lie to the right-of-way boundary to count as on it (m): a drafting tolerance. */
const ON_ROW = 0.03;
const STUB = 3;
const STUB_TURN = Math.PI / 4;

/** The right-of-way's boundary edges with their bounding boxes, worked out once per right-of-way. */
const ROW_EDGES = new WeakMap<Polygon[], { a: Pt; b: Pt; x0: number; x1: number; y0: number; y1: number }[]>();
function rowEdges(row: Polygon[]) {
  let e = ROW_EDGES.get(row);
  if (!e) {
    e = row.flatMap((p) => [p.outer, ...p.holes].flatMap((r) => r.map((a, i) => {
      const b = r[(i + 1) % r.length]!;
      return { a, b, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
    })));
    ROW_EDGES.set(row, e);
  }
  return e;
}

/**
 * Frontage of a lot as drawn, read straight from the by-law (800.50(445)): one
 * value per run of its boundary on a right-of-way, each taken as the front lot
 * line with the rest of the boundary between the side lot lines as the rear.
 */
function definitionFrontages(poly: Polygon, row: Polygon[], setback: number): { frontage: number; front: Pt[]; rear: Pt[] }[] {
  const ring = poly.outer, n = ring.length;
  // An edge lies on the right-of-way where both ends and its middle are on the right-of-way's boundary.
  const lb = bounds(ring), pad = ON_ROW;
  const edges = rowEdges(row).filter((e) => e.x1 >= lb.minX - pad && e.x0 <= lb.maxX + pad && e.y1 >= lb.minY - pad && e.y0 <= lb.maxY + pad);
  const onRow = (p: Pt) => edges.some((e) => closestOnSegment(p, e.a, e.b).dist < ON_ROW);
  const on = ring.map((a, i) => { const b = ring[(i + 1) % n]!; return onRow(a) && onRow(b) && onRow(pt((a.x + b.x) / 2, (a.y + b.y) / 2)); });
  const out: { frontage: number; front: Pt[]; rear: Pt[] }[] = [];
  const turnAt = (a: Pt, b: Pt, c: Pt) => { const d = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
  const seg = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
  for (let i = 0; i < n; i++) {
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    const run = [ring[i]!];
    let k = i;
    for (; on[k % n] && run.length <= n; k++) run.push(ring[(k + 1) % n]!);
    const front = dropSpurs(run);
    let popped = 0, shifted = 0;
    while (front.length > 2 && seg(front[front.length - 2]!, front[front.length - 1]!) < STUB && turnAt(front[front.length - 3]!, front[front.length - 2]!, front[front.length - 1]!) > STUB_TURN) { front.pop(); popped++; }
    while (front.length > 2 && seg(front[0]!, front[1]!) < STUB && turnAt(front[0]!, front[1]!, front[2]!) > STUB_TURN) { front.shift(); shifted++; }
    if (pathOf(front).length < 1) continue;
    const first = (k + 1 - popped + n) % n, count = (i - 1 + shifted - first + 2 * n) % n + 1;
    const rear = dropSpurs(Array.from({ length: count }, (_, j) => ring[(first + j) % n]!));
    if (front.length >= 2 && rear.length >= 2) out.push({ frontage: lotFrontageAtSetback(poly, front, rear, setback).frontage, front, rear });
  }
  return out;
}

/** Separate runs of street frontage on a lot's boundary: a through lot has two. */
function frontageRuns(poly: Polygon, row: Polygon[]): number {
  const r = poly.outer;
  const on = r.map((a, i) => fronts(a, r[(i + 1) % r.length]!, row, true));
  let c = 0;
  for (let i = 0; i < on.length; i++) if (on[i] && !on[(i - 1 + on.length) % on.length]) c++;
  return c === 0 && on.length && on.every(Boolean) ? 1 : c;
}

/**
 * Whether joining land to a lot loses a corner it shares with another lot. The union drops it where the join carries
 * a side lot line straight on, and the neighbour's corner, a lattice step off that line, would then leave a sliver.
 */
function dropsSharedCorner(was: Polygon, joined: Polygon, list: Built[], own: number): boolean {
  const kept = new Set(joined.outer.map((q) => `${q.x},${q.y}`));
  const lost = was.outer.filter((q) => !kept.has(`${q.x},${q.y}`)).map((q) => `${q.x},${q.y}`);
  if (!lost.length) return false;
  const shared = new Set(list.flatMap((o, k) => (k === own ? [] : o.lot.polygon.outer.map((q) => `${q.x},${q.y}`))));
  return lost.some((k) => shared.has(k));
}

/** The role of a lot line, which sets its setback. One function assigns them, so a user override can replace it later. */
export type LotLineRole = 'front' | 'secondFront' | 'exteriorSide' | 'interiorSide' | 'rear';

/**
 * Each edge of a lot with its role: the front lot line on its frontage chain; side lot lines on the lot's own side
 * rays (open where no attached neighbour shares the wall); an edge running with the lot's depth elsewhere is a
 * side lot line, exterior (flankage) on a corner lot; the rest is rear. No edge is a second front yet: a through lot
 * keeps the chain it was cut from as its front.
 */
export function lotLineRoles(ring: readonly Pt[], ctx: { front: readonly Pt[]; dir: Pt; start: Ray; end: Ray; corner: boolean; openStart: boolean; openEnd: boolean }): { a: Pt; b: Pt; role: LotLineRole; open: boolean }[] {
  const onLine = (p: Pt, L: Ray) => Math.abs((p.x - L.p.x) * -L.n.y + (p.y - L.p.y) * L.n.x) < 1e-6;
  const out: { a: Pt; b: Pt; role: LotLineRole; open: boolean }[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1e-9) continue;
    const along = Math.abs(((b.x - a.x) * ctx.dir.x + (b.y - a.y) * ctx.dir.y) / l); // 1 = side, 0 = front or rear
    const onStart = onLine(a, ctx.start) && onLine(b, ctx.start), onEnd = onLine(a, ctx.end) && onLine(b, ctx.end);
    if (isFrontEdge(a, b, [...ctx.front])) out.push({ a, b, role: 'front', open: true });
    else if (onStart) out.push({ a, b, role: 'interiorSide', open: ctx.openStart });
    else if (onEnd) out.push({ a, b, role: 'interiorSide', open: ctx.openEnd });
    else if (along > SIDE_ALONG) out.push({ a, b, role: ctx.corner ? 'exteriorSide' : 'interiorSide', open: ctx.openStart || ctx.openEnd });
    else out.push({ a, b, role: 'rear', open: true });
  }
  return out;
}

/**
 * Fold a leftover piece into a touching lot, trying a corner lot first and
 * then the lot it shares most boundary with. The merge holds only if the lot
 * still meets every standard it met before, stays within the depth ratio and
 * gains no second street frontage.
 */
function foldInto(part: Polygon, list: Built[], row: Polygon[], design: Design, rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts, growth = FOLD_GROWTH, anyDepth = false): boolean {
  const grown = offset([part], 0.05);
  const touching = list
    .map((b, i) => ({ b, i, shared: totalArea(intersection(grown, [b.lot.polygon])) }))
    .filter((x) => x.shared > 1e-6)
    .sort((x, y) => Number(y.b.corner) - Number(x.b.corner) || y.shared - x.shared);
  const crumb = polygonArea(part) < CRUMB;
  // A lot that takes the piece without a hairline tail is tried first: the piece then fills a gap rather than hangs off a lot.
  for (const clean of [true, false]) for (const { b, i } of touching) {
    // A lot takes in at most half its own area again, so folding cannot swell one lot into a block.
    const base = b.base ?? b.lot.area;
    if (b.lot.area + polygonArea(part) > growth * base) continue;
    // A crumb-sized hole closed off by the join (a hairline between the lot and the piece) is filled.
    const join = (piece: Polygon[]) => union([b.lot.polygon], piece).sort((p, q) => polygonArea(q) - polygonArea(p)).map(unspurred)
      .map((p) => ({ outer: p.outer, holes: p.holes.filter((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB) }));
    // The union can lose a crumb a lattice step wide (its outline runs straight over it): that is no fold.
    const keeps = (j: Polygon[]) => j.length === 1 && polygonArea(j[0]!) >= polygonArea(b.lot.polygon) + polygonArea(part) / 2 - HAIRLINE_AREA;
    const joined = join([part]);
    if (joined.length !== 1 || !keeps(joined)) { continue; }
    if (dropsSharedCorner(b.lot.polygon, joined[0]!, list, i)) { continue; }
    // Taking in a sliver of the cutting, or a little land behind the lot, is not a merge: the lot is the one laid out.
    const grew = b.lot.area + polygonArea(part) - base;
    const merges = polygonArea(part) >= SLIVER_AREA && grew >= FOLD_MERGE_SHARE * base;
    const next = buildLot(b.strip, { ...b.slot, merged: b.lot.merged || merges, folded: b.slot.folded || polygonArea(part) >= SLIVER_AREA }, joined[0]!, b.u0, b.u1, b.corner, rules, mode, opts);
    if (jaggier(next.lot.polygon, [b.lot.polygon], opts)) { continue; }
    if (next.short || next.lot.violations.length > b.lot.violations.length) { continue; }
    if (next.lot.depth > Math.max((anyDepth ? graceDepth(design) : design.max) + REACH_TOLERANCE, b.lot.depth)) continue;
    if (!anyDepth && next.lot.depth / Math.max(1e-9, next.lot.frontage) > design.ratio && next.lot.depth > b.lot.depth + 1e-6) continue;
    // A crumb on the street line is not a second frontage.
    if (!crumb && frontageRuns(joined[0]!, row) > Math.max(1, frontageRuns(b.lot.polygon, row))) { continue; }
    // A hairline tail (a sliver left along the lots this one backs onto) keeps its vertices when the lots are
    // straightened: they are the corners of the lots along it.
    const hair = polygonArea(joined[0]!) - polygonArea(tidy(joined[0]!)) > HAIRLINE_AREA;
    if (clean && hair) continue;
    // A piece of real size that would hang a hairline tail off the lot is not taken: the lot would carry a spike.
    if (hair && polygonArea(part) >= SLIVER_AREA) { continue; }
    const tail = b.tail || hair;
    spillFrom([b.lot.polygon, part], joined[0]!);
    list[i] = { ...next, base, tail };
    return true;
  }
  return false;
}

/** Length of a piece's boundary that fronts a street (m). */
function frontLength(p: Polygon, row: Polygon[]): number {
  return p.outer.reduce((sum, a, k) => {
    const b = p.outer[(k + 1) % p.outer.length]!;
    return sum + (fronts(a, b, row, true) ? Math.hypot(b.x - a.x, b.y - a.y) : 0);
  }, 0);
}

/** Street frontage of a block, read two ways (edges along the street, and the boundary within a skin of the right-of-way), keeping the lesser: a block held for future development must front the street on any reading. */
/** Length of a polygon's outline within a skin of the right-of-way (m): the validity gate's frontage. */
function skinFrontage(p: Polygon, row: Polygon[]): number {
  const skin = 0.05;
  return totalArea(intersection(offset([p], skin), row)) / skin;
}

function blockFrontage(p: Polygon, row: Polygon[]): number {
  const skin = 0.05;
  return Math.min(frontLength(p, row), totalArea(intersection(offset([p], skin), row)) / skin);
}

/** Mean width under which a leftover piece is a hairline strip of the cutting rather than land (m): a drawing tolerance. */
const THIN_WIDTH = 0.1;
/** How far a crumb of the boolean cutting is grown to meet the lot beside it across Clipper's lattice (m): a drawing tolerance. */
const LATTICE_BRIDGE = 1e-3;
/** Is a piece a hairline strip: mean width (twice the area over the perimeter) under THIN_WIDTH? */
function thin(p: Polygon): boolean {
  const r = p.outer;
  const per = r.reduce((s, a, i) => s + Math.hypot(r[(i + 1) % r.length]!.x - a.x, r[(i + 1) % r.length]!.y - a.y), 0);
  return per > 0 && (2 * polygonArea(p)) / per < THIN_WIDTH;
}

/** Would a lot grown to `next` have a jagged side or rear lot line (validity gate) that none of the lots it came from had? */
function jaggier(next: Polygon, from: Polygon[], opts: BuildOpts): boolean {
  const row = opts.row ?? [];
  const t = lotLineTurns(next.outer, row);
  return t > DEFAULT_VALIDITY_PARAMS.maxTurns && t > Math.max(...from.map((f) => lotLineTurns(f.outer, row)));
}

/**
 * Dust (crumbs and hairlines on Clipper's lattice) is no land: each lot and block takes the dust along its own outline,
 * grain by grain, where the grain joins it as one simple polygon (a grain running on round a neighbour stays for that
 * one). A grain a lattice step away from every neighbour is grown by LATTICE_BRIDGE into free land of the block first,
 * so it bridges the gap. Nothing is lost, and nothing leaves the block.
 */
function absorbDust(dust: Polygon[], list: Built[], out: Remnant[], within: Polygon): Polygon[] {
  if (!dust.length) return [];
  const others = () => [...list.map((b) => b.lot.polygon), ...out.map((r) => r.polygon)];
  let left = difference(union(dust), others());
  const homes = (): { poly: Polygon; set: (p: Polygon) => void }[] => [
    ...list.map((b, k) => ({ poly: b.lot.polygon, set: (p: Polygon) => { list[k] = { ...list[k]!, lot: { ...list[k]!.lot, polygon: p } }; } })),
    ...out.map((r, k) => ({ poly: r.polygon, set: (p: Polygon) => { out[k] = { ...out[k]!, polygon: p }; } })),
  ];
  const pass = () => {
    for (const h of homes()) {
      if (!left.length) break;
      let poly = h.poly;
      for (const grain of intersection(left, offset([h.poly], THIN_WIDTH))) {
        if (polygonArea(grain) <= 0) continue;
        // A lattice hole the join closes off is filled: it is a gap, not land of anyone else.
        const u = union([poly], [grain]).map((q) => ({ outer: q.outer, holes: q.holes.filter((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB) }));
        if (u.length !== 1 || u[0]!.holes.length > poly.holes.length || revisits(u[0]!.outer) > revisits(poly.outer)) continue;
        poly = u[0]!;
        left = difference(left, [grain]);
      }
      if (poly !== h.poly) h.set(poly);
    }
  };
  pass();
  // A grain a little way from every neighbour: grown into the free land of the block round it (all of it gap, since
  // the rest is taken), first by a lattice step and then by the hairline width, it bridges the gap.
  for (const reach of [LATTICE_BRIDGE, THIN_WIDTH]) {
    if (!left.length) break;
    left = union([...left, ...difference(intersection(offset(left, reach), [within]), others())]);
    pass();
  }
  return left.filter((q) => polygonArea(q) > 0);
}

/** Land a join trimmed off as a spur (see unspurred), kept so settle can hand it on as dust: the partition stays exact. */
const SPILL: Polygon[] = [];
function spillFrom(parts: Polygon[], joined: Polygon): void {
  for (const q of difference(parts, [joined])) if (polygonArea(q) > 0) SPILL.push(q);
}

/** Two touching polygons as one, bridged across a lattice gap of free land (not in `taken`) if need be, with any crumbs left apart; null if they stay apart. */
function bridgedUnion(a: Polygon, b: Polygon, taken: readonly Polygon[], within: Polygon): { poly: Polygon; rest: Polygon[] } | null {
  let u = union([a], [b]);
  if (u.length !== 1) {
    const bridge = difference(intersection(intersection(offset([a], LATTICE_BRIDGE), offset([b], LATTICE_BRIDGE)), [within]), [...taken]);
    u = union([a, b, ...bridge]);
  }
  u = [...u].sort((x, y) => polygonArea(y) - polygonArea(x));
  if (!u.length || totalArea(u.slice(1)) > CRUMB) return null;
  return { poly: { outer: despike(u[0]!.outer), holes: u[0]!.holes }, rest: u.slice(1) };
}

/** A ring without doubled points and without spikes (a vertex where the ring turns straight back on itself). */
export function despike(ring: readonly Pt[]): Pt[] {
  let r = [...ring];
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[(i - 1 + r.length) % r.length]!, b = r[i]!, c = r[(i + 1) % r.length]!;
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const same = lu < SPIKE_TOL || lv < SPIKE_TOL;
      const back = !same && Math.abs(ux * vy - uy * vx) <= SPIKE_SIN * lu * lv && ux * vx + uy * vy < 0;
      if (same || back) { r.splice(i, 1); changed = true; i--; }
    }
  }
  return r;
}
/** Distance below which two ring points are one, or a turn back counts as a spike (m): a drawing tolerance, well under
 * Clipper's micron lattice, so only exact doubles and spikes that come straight back are dropped. */
const SPIKE_TOL = 1e-9;
/** A turn back within this sine of straight back is a spike: the lattice's own wobble on a line of a few metres. */
const SPIKE_SIN = 1e-6;

/** How many times a ring comes back to a vertex it has already visited, apart from doubled neighbours. A union that runs on round a neighbour through slits revisits its corners. */
function revisits(ring: readonly Pt[]): number {
  const seen = new Set<string>();
  let n = 0, last = '';
  for (const q of ring) {
    const k = `${Math.round(q.x * 1e6)},${Math.round(q.y * 1e6)}`;
    if (k !== last && seen.has(k)) n++;
    seen.add(k);
    last = k;
  }
  return n;
}


/** Does a piece touch a polygon along more than a point? */
const touches = (p: Polygon, q: Polygon) => totalArea(intersection(offset([p], 0.05), [q])) > 1e-3;

export const FUTURE_BLOCK = 'Block held for future development: fronts a public street but is too short or irregular for a lot.';

/**
 * Settle a block's leftover land so that nothing is left without frontage or a public purpose (SPEC 7.3 items 5 and 8).
 * A piece that is not a park or walkway block, and not a block fronting a street for at least the access width, goes,
 * in this order: into a touching lot that still meets every rule; split between the lots it lies behind along their
 * side lot lines carried on, each share kept only where that lot still meets every rule; into a touching park,
 * walkway or fronting block; and failing all of that, the lot that stands between it and the street gives up its
 * land, so the two together become a block that fronts the street (one lot fewer, never an orphan). Every move is a
 * boolean union into the receiving polygon, so the partition stays exact.
 */
function settle(local: Remnant[], list: Built[], before: Polygon[], row: Polygon[], o: OpenSpaceParams, design: Design, rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts, minLotArea: number, within: Polygon): Remnant[] {
  const keeps = (r: Remnant) => !!r.use || (r.kind === 'block' && blockFrontage(r.polygon, row) >= o.accessWidth);
  // Only park blocks stand as they are; any other leftover, a walkway-shaped one included, goes to the lots first and
  // becomes a block (a walkway, or one fronting a street) only when no lot can take it.
  const out = local.filter((r) => r.use === 'park');
  const split = new Set<Polygon>();
  const dust: Polygon[] = [];
  // Touching leftovers are one piece of land: a crumb beside a larger piece goes with it.
  const queue = union(local.filter((r) => r.use !== 'park').map((r) => r.polygon)).filter((q) => polygonArea(q) > 1e-9).sort((a, b) => polygonArea(a) - polygonArea(b));
  const label = (q: Polygon): Remnant => {
    const use = openSpaceUse(q, row, o);
    if (use) return { polygon: q, kind: 'block', use, reason: use === 'park' ? `Park block: at least ${o.parkMinWidth} m wide and open to a street. Lay out as a park or open space.` : `Walkway block: joins two streets and is at least ${o.walkwayMinWidth} m wide.` };
    return { polygon: q, kind: 'block', reason: blockFrontage(q, row) >= o.accessWidth ? FUTURE_BLOCK : BACK_LAND };
  };
  const join = (q: Polygon, ok: (r: Remnant) => boolean) => {
    for (let j = 0; j < out.length; j++) {
      const r = out[j]!;
      if (!ok(r) || !touches(q, r.polygon)) continue;
      const u = union([r.polygon], [q]);
      if (u.length !== 1) continue;
      out[j] = { ...r, polygon: u[0]! };
      return true;
    }
    return false;
  };
  for (let guard = 0; queue.length && guard < 400; guard++) {
    const part = queue.shift()!;
    if (polygonArea(part) < CRUMB) { dust.push(part); continue; }
    // A lot may run past the maximum depth by the orphan grace to take it: a deeper lot beats a piece with no frontage.
    // A hairline strip is no lot's land to fold in whole: it goes to the lots along it (below).
    if (!thin(part) && (foldInto(part, list, row, design, rules, mode, opts, Infinity) || foldInto(part, list, row, design, rules, mode, opts, Infinity, true))) continue;
    if (polygonArea(part) < SLIVER_AREA && !thin(part) && sliverInto(part, list, row, rules, mode, opts)) continue;
    if (thin(part) && !split.has(part)) {
      // A hairline strip (along the site edge, between lots) goes to the lots beside it, each taking its own stretch;
      // what is left goes through the steps below once.
      const left = splitAmong(part, list, row, design, rules, mode, opts, true).filter((q) => (polygonArea(q) >= CRUMB || !dust.push(q)) && (thin(q) || !sliverInto(q, list, row, rules, mode, opts)));
      // A hairline left over (a trimmed spur of a share) is no land to lay out: it joins what it touches, as dust does.
      for (const q of left) { if (thin(q)) dust.push(q); else { split.add(q); queue.push(q); } }
      continue;
    }
    let rest = splitAmong(part, list, row, design, rules, mode, opts);
    rest = rest.filter((q) => (polygonArea(q) >= CRUMB || !dust.push(q)) && !foldInto(q, list, row, design, rules, mode, opts, Infinity));
    rest = rest.filter((q) => !join(q, (r) => !!r.use) && !join(q, keeps));
    rest = rest.filter((q) => !pairInto(q, list, before, row, rules, mode, opts));
    // A sliver of the cutting is not worth a lot: it joins what it touches, as dust does, and only what is left of it
    // goes on to the last resort.
    rest = rest.flatMap((q) => (polygonArea(q) < SLIVER_AREA ? absorbDust([q], list, out, within) : [q]));
    for (const q of rest) {
      // Land that fronts a street for the access width is a block held for future development.
      if (blockFrontage(q, row) >= o.accessWidth) { out.push(label(q)); continue; }
      // Last resort: the touching lot with the most street frontage gives up its land to the piece.
      const lots = list.map((b, i) => ({ b, i })).filter(({ b }) => touches(q, b.lot.polygon)).sort((x, y) => frontLength(y.b.lot.polygon, row) - frontLength(x.b.lot.polygon, row));
      const pick = lots.find(({ b }) => union([b.lot.polygon], [q]).length === 1);
      if (!pick || frontLength(pick.b.lot.polygon, row) < 1e-6) { out.push(label(q)); continue; }
      const u = union([pick.b.lot.polygon], [q])[0]!;
      list.splice(pick.i, 1);
      before.splice(pick.i, 1);
      // The freed land may still go to a neighbour; otherwise it is a block on the street.
      if (!foldInto(u, list, row, design, rules, mode, opts, Infinity)) out.push(label(u));
    }
  }
  for (const q of queue) out.push(label(q));
  dust.push(...SPILL.splice(0));
  // Dust no neighbour can take stays as land, labelled (the gate reports it if it has no frontage), never lost.
  for (const q of absorbDust(dust, list, out, within)) if (polygonArea(q) >= CRUMB) out.push(label(q));
  dust.length = 0;
  return out;
}

/**
 * A piece no single lot can take joins a touching lot together with that lot's neighbour on the same frontage run, as
 * one wider merged lot, where the union is one polygon and the merged lot passes every rule both passed. One lot fewer
 * than before, but no orphan and no block between lots.
 */
function pairInto(part: Polygon, list: Built[], before: Polygon[], row: Polygon[], rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts): boolean {
  const order = list.map((b, i) => ({ b, i })).filter(({ b }) => touches(part, b.lot.polygon)).sort((x, y) => sharedLength(part, y.b.lot.polygon) - sharedLength(part, x.b.lot.polygon));
  for (const { b: a, i } of order) {
    const pals = list.map((b, j) => ({ b, j })).filter(({ b, j }) => j !== i && b.strip === a.strip && (Math.abs(b.u0 - a.u1) < 1e-6 || Math.abs(b.u1 - a.u0) < 1e-6));
    for (const { b, j } of pals) {
      const u = union([a.lot.polygon, b.lot.polygon], [part]).map(unspurred);
      if (u.length !== 1 || polygonArea(u[0]!) - polygonArea(tidy(u[0]!)) > HAIRLINE_AREA) continue;
      const [lo, hi] = a.u0 < b.u0 ? [a, b] : [b, a];
      const slot: Slot = { ...lo.slot, s0: lo.slot.s0, s1: hi.slot.s1, openEnd: hi.slot.openEnd, merged: true };
      const next = buildLot(a.strip, slot, u[0]!, lo.u0, hi.u1, a.corner || b.corner, rules, mode, opts);
      if (next.short || next.lot.violations.length > Math.max(a.lot.violations.length, b.lot.violations.length) || jaggier(next.lot.polygon, [a.lot.polygon, b.lot.polygon], opts)) continue;
      if (frontageRuns(u[0]!, row) > Math.max(1, frontageRuns(a.lot.polygon, row), frontageRuns(b.lot.polygon, row))) continue;
      spillFrom([a.lot.polygon, b.lot.polygon, part], u[0]!);
      list[i] = { ...next, base: (a.base ?? a.lot.area) + (b.base ?? b.lot.area) };
      list.splice(j, 1);
      before.splice(j, 1);
      return true;
    }
  }
  return false;
}

/**
 * A sliver of the cutting (under SLIVER_AREA) joins the touching lot it shares most boundary with, as long as the union
 * is one polygon, the lot keeps a single street frontage and passes every rule it passed. Its own shape is too small
 * to read, so the hairline and shared-corner checks of foldInto do not apply. Not a merge.
 */
function sliverInto(part: Polygon, list: Built[], row: Polygon[], rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts): boolean {
  const order = list.map((b, i) => ({ b, i, shared: sharedLength(part, b.lot.polygon) })).filter((x) => x.shared > 1e-6 || touches(part, x.b.lot.polygon)).sort((x, y) => y.shared - x.shared);
  for (const { b, i } of order) {
    const u = union([b.lot.polygon], [part]).map(unspurred);
    if (u.length !== 1 || polygonArea(u[0]!) < polygonArea(b.lot.polygon) + polygonArea(part) / 2) continue;
    if (frontageRuns(u[0]!, row) > Math.max(1, frontageRuns(b.lot.polygon, row))) continue;
    const next = buildLot(b.strip, b.slot, u[0]!, b.u0, b.u1, b.corner, rules, mode, opts);
    if (next.short || next.lot.violations.length > b.lot.violations.length || jaggier(next.lot.polygon, [b.lot.polygon], opts)) continue;
    spillFrom([b.lot.polygon, part], u[0]!);
    list[i] = { ...next, base: b.base ?? b.lot.area, tail: true };
    return true;
  }
  return false;
}

/**
 * Split a piece between the lots it touches along each lot's side lot lines carried on, out as far as the piece goes.
 * Each share joins its lot only where the lot then still meets every rule it met, keeps one street frontage and stays
 * within the maximum depth and depth ratio. Returns what no lot took.
 */
function splitAmong(part: Polygon, list: Built[], row: Polygon[], design: Design, rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts, hairline = false): Polygon[] {
  const bb = bounds(part.outer);
  const span = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY);
  const far = span + (Number.isFinite(design.target) ? design.target : span);
  let rest: Polygon[] = [part];
  list.forEach((b, i) => {
    if (!rest.length || !rest.some((q) => touches(q, b.lot.polygon))) return;
    const { strip } = b;
    const sa = b.u0 <= strip.uLo + 1e-6 ? strip.sLo : sOf(strip.ext, strip.measure, b.u0);
    const sb = b.u1 >= strip.uHi - 1e-6 ? strip.sHi : sOf(strip.ext, strip.measure, b.u1);
    if (sb - sa <= 1e-6) return;
    // The first and last lots of a run also reach past its ends along the extended frontage, to the band's own rear
    // (the medial line), so land at a block end beyond the run is shared between the rows that meet there.
    const ends = [
      ...(b.u0 <= strip.uLo + 1e-6 && sa > 1e-6 ? quads(strip.ext, strip.normals, strip.turns, strip.rear, 0, sa) : []),
      ...(b.u1 >= strip.uHi - 1e-6 && sb < strip.ext.length - 1e-6 ? quads(strip.ext, strip.normals, strip.turns, strip.rear, sb, strip.ext.length) : []),
    ];
    const own = union([...quads(strip.ext, strip.normals, strip.turns, () => far, sa, sb), ...ends]);
    const extra = intersection(rest, own).filter((q) => polygonArea(q) >= CRUMB && touches(q, b.lot.polygon));
    if (!extra.length) return;
    const joined = union([b.lot.polygon], extra).map(unspurred)
      .map((q) => ({ outer: q.outer, holes: q.holes.filter((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB) }));
    if (joined.length !== 1 || dropsSharedCorner(b.lot.polygon, joined[0]!, list, i)) return;
    const base = b.base ?? b.lot.area;
    const grew = polygonArea(joined[0]!) - base;
    const merges = !hairline && grew >= FOLD_MERGE_SHARE * base && totalArea(extra) >= SLIVER_AREA;
    const next = buildLot(strip, { ...b.slot, merged: b.slot.merged || merges, folded: b.slot.folded || (!hairline && totalArea(extra) >= SLIVER_AREA) }, joined[0]!, b.u0, b.u1, b.corner, rules, mode, opts);
    if (next.short || next.lot.violations.length > b.lot.violations.length || jaggier(next.lot.polygon, [b.lot.polygon], opts)) return;
    if (!hairline && next.lot.depth > Math.max(design.max + REACH_TOLERANCE, b.lot.depth)) return;
    if (!hairline && next.lot.depth / Math.max(1e-9, next.lot.frontage) > design.ratio && next.lot.depth > b.lot.depth + 1e-6) return;
    if (frontageRuns(joined[0]!, row) > Math.max(1, frontageRuns(b.lot.polygon, row))) return;
    if (!hairline && polygonArea(joined[0]!) - polygonArea(tidy(joined[0]!)) > HAIRLINE_AREA) return;
    list[i] = { ...next, base, tail: b.tail || hairline };
    // What the lot took as drawn: a spur of the share trimmed off its outline stays in the piece, so no land is lost.
    rest = difference(rest, intersection(extra, joined)).filter((q) => polygonArea(q) > 1e-12);
  });
  return rest;
}

/** Share of a polygon within reach of a disc of width w rolled inside it (its opening by w). */
function usableShare(p: Polygon, w: number): number {
  const a = polygonArea(p);
  if (a <= 0) return 0;
  const core = offset([p], -w / 2);
  if (!core.length) return 0;
  return totalArea(intersection(offset(core, w / 2), [p])) / a;
}

/**
 * Is a leftover block a deliberate park or walkway? A park is wide enough to
 * use over most of its area and opens onto a street; a walkway joins two
 * separate street frontages at a usable width. Otherwise null: back land.
 */
function openSpaceUse(p: Polygon, row: Polygon[], o: OpenSpaceParams): 'park' | 'walkway' | null {
  const r = p.outer, n = r.length;
  const on = r.map((a, i) => fronts(a, r[(i + 1) % n]!, row, true));
  const frontage = r.reduce((sum, a, i) => sum + (on[i] ? Math.hypot(r[(i + 1) % n]!.x - a.x, r[(i + 1) % n]!.y - a.y) : 0), 0);
  if (frontage >= o.accessWidth && usableShare(p, o.parkMinWidth) >= o.minUsableShare) return 'park';
  let runs = 0, run = 0;
  const lens: number[] = [];
  for (let k = 0; k < n; k++) {
    const i = (k + Math.max(0, on.indexOf(false))) % n;
    if (on[i]) run += Math.hypot(r[(i + 1) % n]!.x - r[i]!.x, r[(i + 1) % n]!.y - r[i]!.y);
    else if (run > 0) { lens.push(run); run = 0; }
  }
  if (run > 0) lens.push(run);
  runs = lens.filter((x) => x >= o.walkwayMinWidth).length;
  if (runs >= 2 && usableShare(p, o.walkwayMinWidth) >= o.minUsableShare) return 'walkway';
  return null;
}

/**
 * Deepen the lots a leftover piece lies behind: each touching lot takes the
 * part of the piece between its own side lot lines carried on, out to the
 * maximum lot depth, where it then still passes every rule, gains no second
 * street frontage and keeps within the maximum depth. The lot keeps its
 * frontage, so it is not a merged lot. Returns true if any lot took land.
 */
function spreadInto(part: Polygon, list: Built[], row: Polygon[], design: Design, rules: LoadedRuleset, mode: ComplianceMode, opts: BuildOpts): boolean {
  if (!Number.isFinite(design.max)) return false;
  const grown = offset([part], 0.05);
  let rest: Polygon[] = [part];
  let any = false;
  list.forEach((b, i) => {
    if (!rest.length || totalArea(intersection(grown, [b.lot.polygon])) < 1e-3) return;
    const { strip } = b;
    const sa = b.u0 <= strip.uLo + 1e-6 ? strip.sLo : sOf(strip.ext, strip.measure, b.u0);
    const sb = b.u1 >= strip.uHi - 1e-6 ? strip.sHi : sOf(strip.ext, strip.measure, b.u1);
    if (sb - sa <= 1e-6) return;
    const own = union(quads(strip.ext, strip.normals, strip.turns, () => design.max, sa, sb));
    const extra = intersection(rest, own).filter((q) => polygonArea(q) >= SLIVER_AREA);
    if (!extra.length) return;
    // A share that would cut a sliver off the land left behind is not taken: the sliver could join no lot.
    const left = difference(rest, extra).filter((q) => polygonArea(q) > 1e-9);
    const slivers = (ps: Polygon[]) => ps.filter((q) => polygonArea(q) < SLIVER_AREA).length;
    if (slivers(left) > slivers(rest)) return;
    const joined = union([b.lot.polygon], extra).map(unspurred)
      .map((q) => ({ outer: q.outer, holes: q.holes.filter((h) => polygonArea({ outer: h, holes: [] }) >= CRUMB) }));
    if (joined.length !== 1) return;
    if (dropsSharedCorner(b.lot.polygon, joined[0]!, list, i)) return;
    const next = buildLot(strip, b.slot, joined[0]!, b.u0, b.u1, b.corner, rules, mode, opts);
    if (next.short || next.lot.violations.length > b.lot.violations.length || jaggier(next.lot.polygon, [b.lot.polygon], opts)) return;
    if (next.lot.depth > design.max + REACH_TOLERANCE) return;
    if (next.lot.depth / Math.max(1e-9, next.lot.frontage) > design.ratio && next.lot.depth > b.lot.depth + 1e-6) return;
    if (frontageRuns(joined[0]!, row) > Math.max(1, frontageRuns(b.lot.polygon, row))) return;
    list[i] = { ...next, base: b.base ?? b.lot.area, tail: b.tail || polygonArea(joined[0]!) - polygonArea(tidy(joined[0]!)) > HAIRLINE_AREA };
    rest = left;
    any = true;
  });
  return any;
}

/**
 * The front lot line (the longest run of the lot's boundary on the frontage chain, following a court stem round onto its
 * bulb) and the rear lot line (the boundary between the two side lot lines, on the far side from the front).
 */
function frontAndRear(poly: Polygon, chain: Pt[]): { front: Pt[]; rear: Pt[] } {
  const r = poly.outer, n = r.length;
  const on = r.map((a, i) => isFrontEdge(a, r[(i + 1) % n]!, chain));
  let front: Pt[] = [], rear: Pt[] = [];
  for (let i = 0; i < n; i++) {
    if (!on[i] || on[(i - 1 + n) % n]) continue;
    const run = [r[i]!];
    let k = i;
    for (; on[k % n] && run.length <= n; k++) run.push(r[(k + 1) % n]!);
    const clean = dropSpurs(run);
    if (pathOf(clean).length > pathOf(front.length ? front : [pt(0, 0)]).length) {
      front = clean;
      // After the run comes the side lot line, then the rear lot line, then the other side lot line back to the run's start.
      const first = (k + 1) % n, count = (i - 1 - first + 2 * n) % n + 1;
      rear = dropSpurs(Array.from({ length: count }, (_, j) => r[(first + j) % n]!));
    }
  }
  return { front, rear };
}

/** Remove vertices where a polyline doubles back on itself (a spur left by boolean cutting): the line is its own path, not the there-and-back. */
function dropSpurs(line: Pt[]): Pt[] {
  const out = [...line];
  for (let i = 1; i + 1 < out.length; ) {
    const a = out[i - 1]!, b = out[i]!, c = out[i + 1]!;
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (l > 0 && ux * vx + uy * vy < 0 && Math.abs(ux * vy - uy * vx) / l < 1e-3) { out.splice(i, 1); i = Math.max(1, i - 1); } else i++;
  }
  return out;
}

/** Is segment ab part of the frontage chain? */
function isFrontEdge(a: Pt, b: Pt, front: Pt[]): boolean {
  const m = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (let i = 0; i + 1 < front.length; i++) {
    const p = front[i]!, q = front[i + 1]!;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const cross = Math.abs((q.x - p.x) * (m.y - p.y) - (q.y - p.y) * (m.x - p.x)) / len;
    const dot = ((m.x - p.x) * (q.x - p.x) + (m.y - p.y) * (q.y - p.y)) / (len * len);
    if (cross < 1e-3 && dot >= -1e-6 && dot <= 1 + 1e-9) return true;
  }
  return false;
}

/** Extend a segment by d at both ends, so square-cut bands meet at corners. */
function extendSeg(a: Pt, b: Pt, d: number): Pt[] {
  const t = unit(pt(b.x - a.x, b.y - a.y));
  return [pt(a.x - t.x * d, a.y - t.y * d), pt(b.x + t.x * d, b.y + t.y * d)];
}

