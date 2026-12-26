import index from '../../rulesets/index.json';
import { combineRulesets, loadRuleset, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { loadCustoms, type CustomEntry, type RulesetKind } from './customRulesets.ts';

export interface Preset {
  id: string;
  files: string[];
  aliases?: string[];
  label: string;
  kind: RulesetKind;
  default?: boolean;
  /** The municipality (`TOWNS`) whose standards for blocks go with this by-law. */
  town?: string;
  /** What this preset takes from another municipality's by-law because its own is not loaded, said to the user. */
  borrows?: string;
  /** What can change this by-law's values on a site, such as appeals and exceptions. */
  caution?: string;
  /** A user-entered ruleset kept in the browser (files is empty). */
  custom?: boolean;
}

const files = import.meta.glob('../../rulesets/*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** What each municipality's rules and guides ask of a laid-out block: planting, waste collection, loading and site services, each a ruleset of its own where one was found. */
export interface Town { id: string; name: string; /** Park types and path width. */ parks?: string; planting?: string; waste?: string; loading?: string; services?: string; apartments?: string; /** What it asks for as amenity space. */ amenity?: string; /** Trucks reversing, private collection and snow. */ turning?: string; /** Setbacks from natural hazards and natural heritage. */ hazards?: string; /** The preset of its road standards (an id in `presets`). */ streets?: string; /** What was not found for it, said to the user. */ missing?: string }
export const TOWNS: Town[] = [...(index.towns as Town[])].sort((a, b) => a.name.localeCompare(b.name));
/** A town by its id, or by the planting ruleset older projects saved in its place. */
export const townOf = (id: string | null | undefined): Town | null => TOWNS.find((t) => id && (t.id === id || t.planting === id)) ?? null;
export function loadTown(id: string | null | undefined, part: 'parks' | 'planting' | 'waste' | 'loading' | 'services' | 'apartments' | 'amenity' | 'turning' | 'hazards'): LoadedRuleset | null {
  const own = townOf(id)?.[part], f = own && Object.values(files).find((x) => (x as { id: string }).id === own);
  if (!own || !f) return null;
  let r = cache.get(own);
  if (!r) cache.set(own, (r = loadRuleset(f)));
  return r;
}

/** The municipality a project is in: the one chosen for its blocks, else the one its zoning by-law belongs to. */
export const projectTown = (doc: { zoningId?: string; principles?: { planting: string | null } }): string | null => townOf(doc.principles?.planting)?.id ?? PRESETS.find((p) => p.id === doc.zoningId)?.town ?? null;

export const PRESETS: Preset[] = index.presets as Preset[];

const customs = new Map<string, CustomEntry>();
let customSignature = '';
const cache = new Map<string, LoadedRuleset>();

/** Make these custom rulesets available to loadCombined. A no-op when nothing changed. */
export function setCustomEntries(list: readonly CustomEntry[]) {
  const sig = list.map((e) => `${e.id}@${e.rev}`).join('|');
  if (sig === customSignature) return;
  customSignature = sig;
  customs.clear();
  for (const e of list) customs.set(e.id, e);
  cache.clear();
}

/** The custom rulesets in use, without their drafts (what a worker needs). */
export const customEntries = (): CustomEntry[] => [...customs.values()].map(({ draft: _d, ...e }) => { void _d; return e; });

/** Presets followed by custom rulesets. */
export const allPresets = (): Preset[] => [
  ...PRESETS,
  ...[...customs.values()].map((c): Preset => ({ id: c.id, files: [], label: `${c.ruleset.name} (custom)`, kind: c.kind, custom: true })),
];

if (typeof localStorage !== 'undefined') setCustomEntries(loadCustoms());

export const defaultPresetId = (kind: Preset['kind']) =>
  (PRESETS.find((p) => p.kind === kind && p.default) ?? PRESETS.find((p) => p.kind === kind))?.id ?? '';

/** Widths of right-of-way by class in some road standards, narrowest first. */
const widthsOf = (engineeringId: string): { roadClass: string; width: number }[] => {
  const rules = loadCombined([engineeringId]);
  return roadClasses([engineeringId]).flatMap((roadClass) => { const width = resolveIfApplicable(rules, 'road.row.width', { roadClass })?.value; return width === undefined ? [] : [{ roadClass, width }]; }).sort((a, b) => a.width - b.width);
};
/**
 * The road standards changed: each street keeps its class where the new standards have it, and otherwise takes the class
 * nearest in width, a rear lane only for a rear lane.
 */
export function roadStandardsChange<S extends { roadClass: string }>(doc: { engineeringId: string; streets: S[] }, engineeringId: string): { engineeringId: string; streets?: S[] } {
  const to = widthsOf(engineeringId), from = widthsOf(doc.engineeringId), known = new Set(to.map((x) => x.roadClass)), lane = (c: string) => LANE_CLASSES.includes(c);
  if (!to.length || doc.streets.every((s) => known.has(s.roadClass))) return { engineeringId };
  const nearest = (c: string) => { const w = from.find((x) => x.roadClass === c)?.width ?? 0, list = to.filter((x) => lane(x.roadClass) === lane(c)); return (list.length ? list : to).reduce((b, x) => (Math.abs(x.width - w) < Math.abs(b.width - w) ? x : b)).roadClass; };
  return { engineeringId, streets: doc.streets.map((s) => (known.has(s.roadClass) ? s : { ...s, roadClass: nearest(s.roadClass) })) };
}

/**
 * What changes with the zoning by-law: its options start again, and the municipal standards for blocks and for streets
 * follow it, unless the person chose those of another municipality.
 */
export function zoningChange<P extends { planting: string | null }, S extends { roadClass: string }>(doc: { zoningId: string; principles: P; engineeringId?: string; streets?: S[] }, id: string): { zoningId: string; settings: Record<string, string>; principles?: P; engineeringId?: string; streets?: S[] } {
  const now = townOf(doc.principles.planting)?.id ?? null, was = findPreset(doc.zoningId)?.town ?? null, to = findPreset(id)?.town, roads = townOf(to)?.streets;
  const theirs = roads && doc.engineeringId !== undefined && doc.engineeringId !== roads && [defaultPresetId('engineering'), townOf(was)?.streets].includes(doc.engineeringId);
  return { zoningId: id, settings: {}, ...(to && (now === null || now === was) ? { principles: { ...doc.principles, planting: to } } : {}), ...(theirs ? roadStandardsChange({ engineeringId: doc.engineeringId!, streets: doc.streets ?? [] }, roads) : {}) };
}

/** Find a preset by id or by an older id it replaced. */
export const findPreset = (id: string) => allPresets().find((p) => p.id === id || p.aliases?.includes(id));

/** The current id for a preset id that may be an older alias. */
export const currentPresetId = (id: string) => findPreset(id)?.id ?? id;

/** The raw JSON files of a preset, so they can be sent to a worker as plain data. */
export function presetJson(id: string): unknown[] {
  const p = findPreset(id);
  if (!p) throw new Error(`Unknown ruleset: ${id}`);
  if (p.custom) return [customs.get(p.id)!.ruleset];
  return p.files.map((f) => {
    const data = files[`../../rulesets/${f}`];
    if (!data) throw new Error(`Ruleset file missing: ${f}`);
    return data;
  });
}

/** Marks a turning circle the person entered, in place of a ruleset id: radius to the street line, then to the curb (m). */
export const OWN_CIRCLE = 'own-circle:';
/** A turning circle the person entered, as rules the street generator reads. */
function ownCircle(id: string): unknown {
  const [line, curb] = id.slice(OWN_CIRCLE.length).split(':').map(Number) as [number, number], text = `Entered for this project: radius ${line} m to the street line, ${curb} m to the curb`;
  const row = (key: string, title: string, value: number) => ({ id: `road.culdesac.${key}`, title, unit: 'm', comparator: 'min', citation: { document: 'Entered by the user', clause: 'Turning circle', text }, value, status: 'open-question', notes: 'No turning circle was found in the municipality\u2019s standards. Confirm with its engineering department.' });
  return {
    id: 'own/turning-circle', name: 'Turning circle entered for this project', jurisdiction: 'This project', document: 'Entered by the user', sourceVersion: 'This project',
    rules: [row('radius.streetline', 'Turning circle radius to the street line', line), row('radius.curb', 'Turning circle radius to the curb', curb), row('boulevard.width', 'Boulevard round the turning circle', Math.round((line - curb) * 1000) / 1000)],
  };
}

/** Load and combine the chosen presets (cached by ids). */
export function loadCombined(ids: string[]): LoadedRuleset {
  const key = ids.join('|');
  let r = cache.get(key);
  if (!r) {
    const own = ids.find((id) => id?.startsWith(OWN_CIRCLE)), sets = ids.filter((id) => id && id !== own).flatMap((id) => presetJson(id).map((d) => loadRuleset(d)));
    // The municipality's own turning circle always comes before one the person entered.
    if (own && !sets.some((x) => x.rules.has('road.culdesac.radius.streetline'))) sets.push(loadRuleset(ownCircle(own)));
    r = combineRulesets(...sets);
    cache.set(key, r);
  }
  return r;
}

/** The road classes the engineering ruleset knows (the enum on the right-of-way rule's input). */
/** What road standards call a rear lane. */
export const LANE_CLASSES = ['rear-lane', 'laneway'];
/** The rear lane's right-of-way in the road standards, or null where they have no lane class. */
export function laneStandard(presetIds: string[]): { roadClass: string; width: number } | null {
  const rules = loadCombined(presetIds), roadClass = roadClasses(presetIds).find((c) => LANE_CLASSES.includes(c));
  const width = roadClass ? resolveIfApplicable(rules, 'road.row.width', { roadClass })?.value : undefined;
  return width ? { roadClass: roadClass!, width } : null;
}

export function roadClasses(presetIds: string[]): string[] {
  try {
    const rule = loadCombined(presetIds).rules.get('road.row.width')?.rule;
    return rule?.inputs?.find((i) => i.name === 'roadClass')?.enum?.map(String) ?? [];
  } catch {
    return [];
  }
}

/** What each road class is called on screen. */
const CLASS_NAMES: Record<string, string> = {
  local: 'Local street', 'minor-local': 'Minor local street', 'intermediate-local': 'Intermediate local street', 'major-local': 'Major local street', collector: 'Collector', 'collector-no-parking': 'Collector without parking', 'major-collector': 'Major collector', buffer: 'Buffer road', laneway: 'Rear lane', 'rear-lane': 'Rear lane',
};
export const className = (roadClass: string): string => CLASS_NAMES[roadClass] ?? roadClass;
