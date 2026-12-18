import index from '../../rulesets/index.json';
import { combineRulesets, loadRuleset, type LoadedRuleset } from '../rules/index.ts';

export interface Preset {
  id: string;
  file: string;
  label: string;
  kind: 'zoning' | 'accessibility';
  default?: boolean;
}

const files = import.meta.glob('../../rulesets/*-*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

export const PRESETS: Preset[] = index.presets as Preset[];

export const defaultPresetId = (kind: Preset['kind']) =>
  (PRESETS.find((p) => p.kind === kind && p.default) ?? PRESETS.find((p) => p.kind === kind))?.id ?? '';

/** The raw JSON of a preset, so it can be sent to a worker as plain data. */
export function presetJson(id: string): unknown {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown ruleset: ${id}`);
  const data = files[`../../rulesets/${p.file}`];
  if (!data) throw new Error(`Ruleset file missing: ${p.file}`);
  return data;
}

const cache = new Map<string, LoadedRuleset>();

/** Load and combine the chosen presets (cached by ids). */
export function loadCombined(ids: string[]): LoadedRuleset {
  const key = ids.join('|');
  let r = cache.get(key);
  if (!r) {
    r = combineRulesets(...ids.filter(Boolean).map((id) => loadRuleset(presetJson(id))));
    cache.set(key, r);
  }
  return r;
}
