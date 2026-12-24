import type { Typology } from '../generators/lots/index.ts';
import { inZones } from '../generators/lots/zones.ts';
import { resolve, type Citation, type LoadedRuleset, type ResolveOptions } from '../rules/index.ts';

export interface FrontageRange {
  /** The by-law minimum frontage for this typology. */
  min: number;
  citation: Citation;
  /** Slider bounds: min to twice min; in relief mode half the minimum up to twice the minimum. */
  lo: number;
  hi: number;
}

/** Inputs the lot generator gives the frontage rule for a typology. */
export const frontageInputs = (t: Typology) => ({
  zone: t.zone, typology: t.kind, position: 'interior', lane: false, labelFrontage: t.labelFrontage ?? 0, labelArea: t.labelArea ?? 0,
  individualDriveway: t.individualDriveway ?? true, overlayCoverage: t.overlayCoverage ?? 0,
});

/** Slider range for a typology's target frontage, or null when the ruleset has no frontage rule. */
export function frontageRange(rules: LoadedRuleset, t: Typology, relief: boolean, opts: ResolveOptions = {}): FrontageRange | null {
  if (!rules.rules.has('lot.frontage.min')) return null;
  try {
    const r = resolve(rules, 'lot.frontage.min', frontageInputs(inZones(rules, [t])[0]!), { settings: opts.settings });
    return { min: r.value, citation: r.citation, lo: relief ? r.value / 2 : r.value, hi: r.value * 2 };
  } catch {
    return null;
  }
}
