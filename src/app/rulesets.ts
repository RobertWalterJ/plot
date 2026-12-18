import index from '../../rulesets/index.json';
import { combineRulesets, loadRuleset, type LoadedRuleset } from '../rules/index.ts';

export interface Preset {
  id: string;
  files: string[];
  aliases?: string[];
  label: string;
  kind: 'zoning' | 'accessibility' | 'engineering';
  default?: boolean;
}

const files = import.meta.glob('../../rulesets/*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export const PRESETS: Preset[] = index.presets as Preset[];

export const defaultPresetId = (kind: Preset['kind']) =>
  (PRESETS.find((p) => p.kind === kind && p.default) ?? PRESETS.find((p) => p.kind === kind))?.id ?? '';

/** Find a preset by id or by an older id it replaced. */
export const findPreset = (id: string) => PRESETS.find((p) => p.id === id || p.aliases?.includes(id));

/** The current id for a preset id that may be an older alias. */
export const currentPresetId = (id: string) => findPreset(id)?.id ?? id;

/** The raw JSON files of a preset, so they can be sent to a worker as plain data. */
export function presetJson(id: string): unknown[] {
  const p = findPreset(id);
  if (!p) throw new Error(`Unknown ruleset: ${id}`);
  return p.files.map((f) => {
    const data = files[`../../rulesets/${f}`];
    if (!data) throw new Error(`Ruleset file missing: ${f}`);
    return data;
  });
}

const cache = new Map<string, LoadedRuleset>();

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
export function roadClasses(presetIds: string[]): string[] {
  try {
    const rule = loadCombined(presetIds).rules.get('road.row.width')?.rule;
    return rule?.inputs?.find((i) => i.name === 'roadClass')?.enum?.map(String) ?? [];
  } catch {
    return [];
  }
}
