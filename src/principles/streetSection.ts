/**
 * The cross-section of a street: how wide its pavement is and where the sidewalk, trees, lights, hydrants and transformers
 * stand between the street line and the curb (SPEC 6.4).
 *
 * Values come from the municipality's own drawing for the class of street, then from its drawing for a right-of-way of the
 * same width, then from the suggestions in rulesets/plot-design-defaults/streets.json. A suggestion is said to be one.
 * Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/streets.json' with { type: 'json' };
import { loadRuleset, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import type { RoadSection } from './siteServices.ts';

export const STREET_DEFAULTS: LoadedRuleset = loadRuleset(data);

/** Positions are from the street line to the middle of each item (m); null where the side has none. */
export interface StreetSide { boulevard: number; gap: number; walk: number; tree: number | null; tree2: number | null; light: number | null; hydrant: number | null; transformer: number | null; cycle: { at: number; width: number } | null }
export interface StreetSection {
  row: number;
  pavement: number;
  /** The two sides. Where only one has a sidewalk it is `b`. */
  a: StreetSide;
  b: StreetSide;
  /** Whose section it is: the municipality's drawing, or partly or wholly Plot's suggestion. */
  basis: 'guideline' | 'part' | 'suggestion';
  source: string;
  url?: string;
  note?: string;
  /** A shared walking and cycling path on side `b`, in place of its sidewalk where the green route runs: from the street line to its near edge, and its width (m). */
  path?: { gap: number; width: number };
}

/** Spacing and clearances along a street a person can set for the project. */
export const STREET_KEYS = ['tree.spacing', 'tree.driveway', 'tree.hydrant', 'tree.light', 'light.spacing', 'hydrant.spacing', 'transformer.homes', 'item.driveway', 'walk.wide', 'path.width', 'path.strip'] as const;
export type StreetKey = (typeof STREET_KEYS)[number];
/** Facts of the trucks no municipality was found to give: blank until the person enters them (m). */
export const TRUCK_KEYS = ['fire.wheelbase', 'fire.front', 'waste.wheelbase', 'waste.front'] as const;
export type TruckKey = (typeof TRUCK_KEYS)[number];
/** The turning circle at the end of a cul-de-sac, where the municipality's standards give none: radius to the street line and to the curb (m). */
export const CIRCLE_KEYS = ['circle.streetline', 'circle.curb'] as const;
export type CircleKey = (typeof CIRCLE_KEYS)[number];
export type StreetValues = Partial<Record<StreetKey | TruckKey | CircleKey, number>>;
export interface StreetRules { value: Record<StreetKey, number>; source: Record<StreetKey, { text: string; url?: string; basis: 'guideline' | 'set' | 'suggestion' }> }

const suggested = (k: string, inputs: Record<string, number> = {}) => resolveIfApplicable(STREET_DEFAULTS, `design.street.${k}`, inputs)!.value;
const theirs = (rules: LoadedRuleset, id: string, inputs: Record<string, string>) => (rules.rules.has(id) ? resolveIfApplicable(rules, id, inputs) : null);

export function streetRules(rules: LoadedRuleset, own: StreetValues = {}): StreetRules {
  const value = {} as StreetRules['value'], source = {} as StreetRules['source'];
  for (const k of STREET_KEYS) {
    const town = rules.rules.has(`street.${k}`) ? resolveIfApplicable(rules, `street.${k}`) : null, set = town ? undefined : own[k];
    value[k] = town?.value ?? set ?? suggested(k);
    source[k] = town ? { text: `${town.citation.document}, ${town.citation.clause}`, ...(town.citation.url ? { url: town.citation.url } : {}), basis: 'guideline' } : { text: set !== undefined ? 'Set in this project' : 'Plot suggestion', basis: set !== undefined ? 'set' : 'suggestion' };
  }
  return { value, source };
}

/** The curb radius where two streets meet (m): the municipality's for the two classes, or a suggestion within its limits. */
export function curbRadius(rules: LoadedRuleset, roadClass: string, other: string): { value: number; source: string; basis: 'guideline' | 'suggestion' } {
  const own = theirs(rules, 'street.corner.radius', { roadClass, other });
  if (own) return { value: own.value, source: `${own.citation.document}, ${own.citation.clause}`, basis: 'guideline' };
  const min = theirs(rules, 'road.curbReturn.radius.min', {})?.value ?? 0, max = theirs(rules, 'road.curbReturn.radius.max', {})?.value ?? Infinity;
  return { value: Math.min(max, Math.max(min, suggested('corner.radius'))), source: 'Plot suggestion', basis: 'suggestion' };
}

/** A side with what the drawing leaves out put where Plot suggests: trees and lights in the strip between the sidewalk or cycle track and the curb. */
function fill(s: Partial<StreetSide> & { boulevard: number }, has: { hydrant: boolean; transformer: boolean }): StreetSide {
  const walk = s.walk ?? 0, gap = s.gap ?? (walk ? suggested('gap') : 0), cycle = s.cycle ?? null, inner = Math.max(walk ? gap + walk : 0, cycle ? cycle.at + cycle.width / 2 : 0);
  // Off the curb by the suggested distance, or in the middle of a strip too narrow for that.
  const strip = Math.max(s.boulevard - suggested('curb'), (inner + s.boulevard) / 2), planted = s.boulevard - inner > 1 ? strip : null;
  return { boulevard: s.boulevard, gap, walk, cycle, tree: s.tree ?? planted, tree2: s.tree2 ?? null, light: s.light ?? planted, hydrant: has.hydrant ? s.hydrant ?? null : planted, transformer: has.transformer ? s.transformer ?? null : planted };
}

/** `width` is the street's right-of-way; `byWidth` the municipality's drawing for that width, where the road standards have none for the class. */
export function streetSection(rules: LoadedRuleset, roadClass: string, width: number, byWidth: RoadSection | null = null): StreetSection {
  const at = { roadClass }, own = (k: string) => theirs(rules, `street.${k}`, at)?.value, pave = theirs(rules, 'road.pavement.width', at), drawn = theirs(rules, 'street.a.boulevard', at);
  const both = { hydrant: false, transformer: false };
  if (pave && drawn) {
    const side = (s: 'a' | 'b'): Partial<StreetSide> & { boulevard: number } => {
      const g = (k: string) => own(`${s}.${k}`), c = g('cycle'), out: Partial<StreetSide> & { boulevard: number } = { boulevard: g('boulevard') ?? 0 };
      for (const k of ['gap', 'walk', 'tree', 'tree2', 'light', 'hydrant', 'transformer'] as const) { const v = g(k); if (v !== undefined) out[k] = v; }
      if (c !== undefined) out.cycle = { at: c, width: g('cycle.width') ?? 0 };
      return out;
    };
    const a = side('a'), b = side('b'), has = { hydrant: a.hydrant !== undefined || b.hydrant !== undefined, transformer: a.transformer !== undefined || b.transformer !== undefined };
    // A street kept at a width of its own shares the difference between its boulevards.
    const more = (width - pave.value - a.boulevard - b.boulevard) / 2;
    if (Math.abs(more) > 0.005) { a.boulevard = Math.max(0, a.boulevard + more); b.boulevard = Math.max(0, b.boulevard + more); }
    const lane = !a.walk && !b.walk && a.boulevard + b.boulevard < 3, missing = !lane && (a.light === undefined || a.tree === undefined || !has.hydrant || !has.transformer);
    const bare = { tree: null, tree2: null, light: null, hydrant: null, transformer: null, walk: 0, gap: 0, cycle: null };
    const req = theirs(rules, 'road.row.width', at), note = req?.caseIndex === undefined ? undefined : rules.rules.get('road.row.width')!.rule.cases?.[req.caseIndex]?.note;
    return {
      row: width, pavement: pave.value, a: lane ? { ...bare, boulevard: a.boulevard } : fill(a, has), b: lane ? { ...bare, boulevard: b.boulevard } : fill(b, has),
      basis: missing ? 'part' : 'guideline', source: `${drawn.citation.document}, ${drawn.citation.clause}`, ...(drawn.citation.url ? { url: drawn.citation.url } : {}),
      ...(note ? { note } : {}),
    };
  }
  const paved = pave?.value ?? byWidth?.pavement ?? suggested('pavement', { row: width }), rest = Math.max(0, width - paved), narrow = byWidth && !pave ? Math.min(byWidth.side, rest) : rest / 2, wide = rest - narrow;
  const lane = width < 12, walk = lane ? 0 : suggested('walk');
  const plain = (boulevard: number, w: number) => (lane ? { boulevard, gap: 0, walk: 0, tree: null, tree2: null, light: null, hydrant: null, transformer: null, cycle: null } : fill({ boulevard, walk: w }, both));
  const a = plain(narrow, walk), b = plain(wide, walk);
  // One of each is enough: hydrants on one side, transformers on the other.
  return { row: width, pavement: paved, a: { ...a, hydrant: null }, b: { ...b, transformer: null }, basis: byWidth || pave ? 'part' : 'suggestion', source: byWidth?.source ?? (pave ? `${pave.citation.document}, ${pave.citation.clause}` : 'Plot suggestion'), ...(byWidth?.url ? { url: byWidth.url } : {}) };
}

/**
 * A street's cross-section with a shared path on side `b` in place of its sidewalk, inside the same right-of-way. Where that
 * side is too narrow the pavement moves toward the other side, as municipal drawings with a path do, while the other side
 * keeps its sidewalk and a planted strip. `short` is the extra right-of-way needed (m) where even that leaves no room.
 */
export function withPath(s: StreetSection, width: number, strip: number, movable = true): { section: StreetSection } | { short: number } {
  // Where the sidewalk stands at the curb, the path goes by the street line instead, with the planting beside the curb.
  const { a, b } = s, gap = b.walk && b.gap <= b.boulevard - b.gap - b.walk ? b.gap : suggested('gap'), lacks = gap + width + strip - b.boulevard;
  const spare = movable ? Math.max(0, a.boulevard - (a.walk ? a.gap + a.walk : 0) - strip) : 0;
  if (lacks > spare + 1e-6) return { short: lacks - spare };
  const move = Math.max(0, lacks), side = (x: StreetSide, boulevard: number, inner: number): StreetSide => {
    const planted = Math.max(boulevard - suggested('curb'), (inner + boulevard) / 2), put = (at: number | null) => (at === null ? null : at < inner + 0.5 || at > boulevard - 0.5 ? planted : at);
    return { ...x, boulevard, tree: put(x.tree), light: put(x.light), hydrant: put(x.hydrant), transformer: put(x.transformer), tree2: null };
  };
  return { section: { ...s, a: move ? { ...side(a, a.boulevard - move, a.walk ? a.gap + a.walk : 0), tree2: a.tree2 } : a, b: side(b, b.boulevard + move, gap + width), path: { gap, width } } };
}
