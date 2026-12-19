/** Ruleset editions for the About panel: each bundled preset's documents, edition and review count. */
import { allPresets, presetJson } from './rulesets.ts';

export interface RulesetEdition { name: string; edition: string; verified: number; total: number }
export interface PresetEditions { id: string; label: string; custom: boolean; files: RulesetEdition[] }

interface RawRuleset { name?: string; sourceVersion?: string; rules?: { status?: string }[] }

export function rulesetEditions(): PresetEditions[] {
  return allPresets().map((p) => ({
    id: p.id,
    label: p.label,
    custom: Boolean(p.custom),
    files: presetJson(p.id).map((d) => {
      const r = d as RawRuleset;
      const rules = r.rules ?? [];
      return {
        name: r.name ?? p.label,
        edition: r.sourceVersion ?? 'No edition recorded',
        verified: rules.filter((x) => x.status === 'verified').length,
        total: rules.length,
      };
    }),
  }));
}
