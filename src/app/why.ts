/**
 * "Why this number": for a statistic or a violation, the result in words, the
 * formula with the real inputs filled in, the rule excerpt with its
 * citation, and the version of the ruleset it came from. Pure functions.
 */
import { planBlocks } from '../principles/planNames.ts';
import { homesLedger, homesOf } from './yieldRun.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { LoadedRuleset, Violation } from '../rules/index.ts';
import type { FabricResult } from './subdivide.ts';

export type StatId = 'lots' | 'units' | 'density' | 'stalls' | 'relief' | 'accessible' | 'landscape';

export interface Why {
  title: string;
  /** The result in a sentence. */
  result: string;
  /** The formula with real inputs, one line each. */
  formula: string[];
  /** Verbatim rule text, when the number comes from a rule. */
  excerpt?: string;
  citation?: string;
  ruleset?: string;
  status?: string;
  /** Rows of required, provided and delta for a violation. */
  numbers?: { label: string; value: string }[];
  /** Geometry to jump to. */
  refs?: string[];
}

const n = (v: number) => (Number.isInteger(v) ? String(v) : (Math.round(v * 100) / 100).toString());
const sign = (v: number) => (v > 0 ? `+${n(v)}` : n(v));

/** The ruleset a rule came from: its name and the version of the source text. */
export function rulesetOfRule(rules: LoadedRuleset | null, ruleId: string): { name: string; version: string; status: string } | null {
  const entry = rules?.rules.get(ruleId);
  if (!entry || !rules) return null;
  const rs = rules.rulesets.find((r) => r.id === entry.source);
  return { name: rs?.name ?? entry.source, version: rs?.sourceVersion ?? 'unknown', status: entry.rule.status };
}

export function whyViolation(v: Violation, rules: LoadedRuleset | null, placeLabel?: string): Why {
  const kind = v.comparator === 'min' ? 'at least' : 'at most';
  const src = rulesetOfRule(rules, v.ruleId);
  const shortBy = v.comparator === 'min' ? v.provided < v.required : v.provided > v.required;
  return {
    title: v.title,
    result: `${placeLabel ?? v.geometryRef}: ${n(v.provided)} ${v.unit}, the rule asks for ${kind} ${n(v.required)} ${v.unit}${shortBy ? `, so it is ${n(Math.abs(v.delta))} ${v.unit} ${v.comparator === 'min' ? 'short' : 'over'}` : ''}.`,
    formula: [`delta = provided - required`, `delta = ${n(v.provided)} - ${n(v.required)} = ${sign(v.delta)} ${v.unit}`],
    excerpt: v.citation.text,
    citation: `${v.citation.document}, ${v.citation.clause}`,
    ruleset: src ? `${src.name}, source version ${src.version}` : undefined,
    status: src?.status,
    numbers: [{ label: 'Required', value: `${n(v.required)} ${v.unit}` }, { label: 'Provided', value: `${n(v.provided)} ${v.unit}` }, { label: 'Delta', value: `${sign(v.delta)} ${v.unit}` }],
    refs: [v.geometryRef],
  };
}

export function whyStat(id: StatId, fabric: FabricResult | undefined, layout: ParkingLayout | null | undefined): Why | null {
  if (layout && !fabric) {
    const m = layout.metrics;
    if (id === 'stalls') return { title: 'Stalls', result: `${m.stalls} stalls fit this layout.`, formula: [`stalls = standard + accessible A + accessible B`, `stalls = ${m.standard} + ${m.accessibleA} + ${m.accessibleB} = ${m.stalls}`] };
    if (id === 'accessible') return { title: 'Accessible stalls', result: `${m.accessibleA + m.accessibleB} accessible stalls.`, formula: [`accessible = Type A + Type B`, `accessible = ${m.accessibleA} + ${m.accessibleB} = ${m.accessibleA + m.accessibleB}`] };
    if (id === 'landscape') return { title: 'Landscape share', result: `${m.landscapePercent.toFixed(1)} percent of the site is landscape.`, formula: [`share = landscape area / site area`, `share = ${n(m.landscapeArea)} m2 / ${n(m.boundaryArea)} m2 = ${m.landscapePercent.toFixed(1)} %`] };
    if (id === 'relief') return { title: 'Relief', result: `${layout.violations.length} places break a rule.`, formula: [`relief = number of rule violations`, `relief = ${layout.violations.length}`], refs: layout.violations.map((v) => v.geometryRef) };
    return null;
  }
  if (!fabric) return null;
  const m = fabric.metrics;
  const h = homesOf(fabric, null), blockNo = new Map(planBlocks(fabric).flatMap((b) => (b.planned ? [[b.planned, b.number] as const] : [])));
  switch (id) {
    case 'lots':
      return { title: 'Lots', result: `${m.lots} lots were cut from the lot blocks.`, formula: [fabric.mix.map((r) => `${r.lots} ${r.typology}`).join(' + ') + ` = ${m.lots}`] };
    case 'units':
      return { title: 'Units', result: `${h.units} dwelling units.`, formula: [`units = lot units + apartment units${h.inBlocks ? ' + units in planned blocks' : ''}`, `units = ${h.onLots} + ${h.apartments}${h.inBlocks ? ` + ${h.inBlocks}` : ''} = ${h.units}`] };
    case 'density':
      return { title: 'Units per net hectare', result: `${h.net.toFixed(1)} units per hectare of the lots and the blocks for homes. Streets, parks, ponds and land with no lot are left out${h.openHa ? `, and so are ${h.openHa.toFixed(2)} ha of blocks for homes whose number is not set` : ''}.`, formula: [`net density = units / (area of lots and blocks for homes / 10 000)`, `net density = ${h.units} / (${n(h.netHa * 10000)} / 10 000) = ${h.net.toFixed(1)}`], numbers: homesLedger(fabric).map((x) => ({ label: `${x.label}${blockNo.has(x.id) ? ` (block ${blockNo.get(x.id)})` : ''}, ${(x.areaM2 / 10000).toFixed(2)} ha`, value: x.homes === null ? 'Not set' : `${x.homes}${x.from === 'estimate' ? ' (estimate)' : ''}` })) };
    case 'stalls':
      return { title: 'Stalls', result: `${fabric.stalls} parking stalls in the parking blocks.`, formula: [fabric.parking.map((p) => `${p.layout?.metrics.stalls ?? 0} ${p.name}`).join(' + ') + ` = ${fabric.stalls}`] };
    case 'relief': {
      const refs = fabric.lots.filter((l) => l.status === 'relief').map((l) => l.id);
      return { title: 'Relief', result: `${m.relief} lots need relief to meet their rules.`, formula: [`relief = lots with at least one rule broken`, `relief = ${m.relief} of ${m.lots} lots, ${fabric.violations.length} deviations in all`], refs };
    }
    default:
      return null;
  }
}

/** Load the ruleset the project runs, or null if it does not load (the Why card then omits the version). */
export function safeRules(load: () => LoadedRuleset): LoadedRuleset | null {
  try { return load(); } catch { return null; }
}
