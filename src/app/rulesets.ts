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
  /** A user-entered ruleset kept in the browser (files is empty). */
  custom?: boolean;
}

const files = import.meta.glob('../../rulesets/*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** What each municipality's rules and guides ask of a laid-out block: planting, waste collection, loading and site services, each a ruleset of its own where one was found. */
export interface Town { id: string; name: string; planting?: string; waste?: string; loading?: string; services?: string; /** What was not found for it, said to the user. */ missing?: string }
export const TOWNS: Town[] = [...(index.towns as Town[])].sort((a, b) => a.name.localeCompare(b.name));
/** A town by its id, or by the planting ruleset older projects saved in its place. */
export const townOf = (id: string | null | undefined): Town | null => TOWNS.find((t) => id && (t.id === id || t.planting === id)) ?? null;
export function loadTown(id: string | null | undefined, part: 'planting' | 'waste' | 'loading' | 'services'): LoadedRuleset | null {
  const own = townOf(id)?.[part], f = own && Object.values(files).find((x) => (x as { id: string }).id === own);
  if (!own || !f) return null;
  let r = cache.get(own);
  if (!r) cache.set(own, (r = loadRuleset(f)));
  return r;
}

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

/**
 * What changes with the zoning by-law: its options start again, and the municipal standards for blocks follow it, unless
 * the person chose those of another municipality.
 */
export function zoningChange<P extends { planting: string | null }>(doc: { zoningId: string; principles: P }, id: string): { zoningId: string; settings: Record<string, string>; principles?: P } {
  const now = townOf(doc.principles.planting)?.id ?? null, was = findPreset(doc.zoningId)?.town ?? null, to = findPreset(id)?.town;
  return { zoningId: id, settings: {}, ...(to && (now === null || now === was) ? { principles: { ...doc.principles, planting: to } } : {}) };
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

/** Load and combine the chosen presets (cached by ids). */
export function loadCombined(ids: string[]): LoadedRuleset {
  const key = ids.join('|');
  let r = cache.get(key);
  if (!r) {
    r = combineRulesets(...ids.filter(Boolean).flatMap((id) => presetJson(id).map((d) => loadRuleset(d))));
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
