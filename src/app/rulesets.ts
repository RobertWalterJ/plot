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
  /** A user-entered ruleset kept in the browser (files is empty). */
  custom?: boolean;
}

const files = import.meta.glob('../../rulesets/*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

/** Planting rules of municipalities, for the blocks of a brief: kept apart from the zoning presets, since they hold nothing else. */
export const PLANTING_TOWNS: { id: string; name: string }[] = Object.values(files).flatMap((f) => { const r = f as { id: string; jurisdiction: string }; return r.id.startsWith('block-planting/') ? [{ id: r.id, name: r.jurisdiction.split(',')[0]! }] : []; }).sort((a, b) => a.name.localeCompare(b.name));
export function loadPlanting(id: string | null): LoadedRuleset | null {
  const f = id && Object.values(files).find((x) => (x as { id: string }).id === id);
  if (!f) return null;
  let r = cache.get(id);
  if (!r) cache.set(id, (r = loadRuleset(f)));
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
