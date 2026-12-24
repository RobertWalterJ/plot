/**
 * The zones of a by-law that allow a home type, read from the ruleset itself: a zone allows a home type where the
 * by-law gives that pair a minimum lot frontage. The first such zone, in the ruleset's own order, is the default.
 */
import { resolveIfApplicable, type LoadedRuleset } from '../../rules/index.ts';
import type { Typology } from './index.ts';

/** Zone codes that allow this home type, in the ruleset's order; empty where the ruleset has no zones. */
export function zonesFor(rules: LoadedRuleset, t: Typology): string[] {
  const zones = rules.rules.get('lot.frontage.min')?.rule.inputs?.find((i) => i.name === 'zone')?.enum?.map(String) ?? [];
  return zones.filter((zone) => {
    try {
      return !!resolveIfApplicable(rules, 'lot.frontage.min', {
        zone, typology: t.kind, position: 'interior', lane: false, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
        individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0,
      });
    } catch { return false; }
  });
}

/** The zone a home type takes under this by-law: its own where the by-law has it, else the first that allows the type. */
export function zoneOf(rules: LoadedRuleset, t: Typology): string {
  const all = rules.rules.get('lot.frontage.min')?.rule.inputs?.find((i) => i.name === 'zone')?.enum;
  if (!all || all.includes(t.zone)) return t.zone;
  return zonesFor(rules, t)[0] ?? t.zone;
}

/** The home types with the zone each takes under this by-law. */
export const inZones = (rules: LoadedRuleset, types: readonly Typology[]): Typology[] => types.map((t) => { const zone = zoneOf(rules, t); return zone === t.zone ? t : { ...t, zone }; });
