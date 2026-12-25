/**
 * What the Check step says about a grading run: violations grouped by rule,
 * the standards that were not checked, stormwater, earthwork and water
 * balance summaries, and a "why this number" card for each figure. Pure.
 */
import type { GradeSiteResult, GradingViolation, NotChecked } from '../grading/index.ts';
import type { LoadedRuleset } from '../rules/index.ts';
import type { Why } from './why.ts';

export const GRADING_PRELIMINARY = 'Preliminary. A licensed engineer designs and seals the final grading plan.';

export interface RuleGroup {
  ruleId: string;
  title: string;
  citation: string;
  excerpt: string;
  unit: string;
  violations: GradingViolation[];
  advisories: GradingViolation[];
  /** The worst delta, for sorting and a one-line summary. */
  worst: GradingViolation;
}

/** Violations and advisories grouped by rule, hard failures first. */
export function groupByRule(vs: readonly GradingViolation[]): RuleGroup[] {
  const by = new Map<string, RuleGroup>();
  for (const v of vs) {
    let g = by.get(v.ruleId);
    if (!g) {
      g = { ruleId: v.ruleId, title: v.title, citation: `${v.citation.document}, ${v.citation.clause}`, excerpt: v.citation.text, unit: v.unit, violations: [], advisories: [], worst: v };
      by.set(v.ruleId, g);
    }
    (v.severity === 'violation' ? g.violations : g.advisories).push(v);
    if (Math.abs(v.delta) > Math.abs(g.worst.delta)) g.worst = v;
  }
  return [...by.values()].sort((a, b) => (b.violations.length > 0 ? 1 : 0) - (a.violations.length > 0 ? 1 : 0) || b.violations.length + b.advisories.length - a.violations.length - a.advisories.length || a.ruleId.localeCompare(b.ruleId));
}

/** Rules that could not be checked because no standard with them is loaded, named quietly. */
export function notCheckedLines(nc: readonly NotChecked[]): string[] {
  return nc.map((n) => `${n.ruleId}: ${n.reason}`).sort();
}

export interface FlowRow { returnPeriod: number; total: number | null; largest: number | null; inlets: number }

export interface StormSummary {
  flows: FlowRow[];
  /** m3 and L/s from the modified Rational method, or null when a needed rule is not loaded. */
  storage: { volume: number; release: number; critical: number; postPeak: number } | null;
  postC: number | null;
  /** Why a flow or the storage is not given, in words. Null when all are. */
  notFound: string | null;
  gradedArea: number;
}

export function stormSummary(r: GradeSiteResult): StormSummary {
  const flows: FlowRow[] = Object.entries(r.stormwater.catchments).map(([rp, list]) => {
    const qs = list.map((c) => c.q).filter((q): q is number => q !== null);
    return { returnPeriod: Number(rp), total: qs.length && qs.length === list.length ? qs.reduce((a, b) => a + b, 0) : null, largest: qs.length && qs.length === list.length ? Math.max(...qs) : null, inlets: list.filter((c) => c.id !== 'overland').length };
  }).sort((a, b) => a.returnPeriod - b.returnPeriod);
  const s = r.stormwater.storage;
  return { flows, storage: s ? { volume: s.volume, release: s.releaseRate, critical: s.criticalMinutes, postPeak: s.postPeak } : null, postC: r.stormwater.postC, gradedArea: r.stormwater.gradedArea, notFound: notFoundWords(r) };
}

/** Land uses as the runoff tables name them, in plain words. */
const useName = (k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]/g, ' ').toLowerCase();
function notFoundWords(r: GradeSiteResult): string | null {
  const s = r.stormwater, all = Object.values(s.catchments).flat(), missing = [...new Set([...s.missing, ...all.flatMap((c) => c.missing)])];
  if (missing.length) return `Runoff coefficient not found for: ${missing.map(useName).join(', ')}. The flows and storage that need it are not given. Ask the municipality.`;
  return all.some((c) => c.q === null) || !s.storage ? 'A stormwater number was not found, so the flows or storage that need it are not given.' : null;
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const n1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-CA');
const n2 = (v: number) => (Math.round(v * 100) / 100).toLocaleString('en-CA');
export const fmt = { n0, n1, n2 };

const cite = (rules: LoadedRuleset | null, id: string) => {
  const r = rules?.rules.get(id)?.rule;
  return r ? { citation: `${r.citation.document}, ${r.citation.clause}`, excerpt: r.citation.text, status: r.status } : null;
};

function ruleOf(rules: LoadedRuleset | null, id: string, base: Why): Why {
  const c = cite(rules, id);
  return c ? { ...base, citation: c.citation, excerpt: c.excerpt, status: c.status } : base;
}

export type GradeFigure = 'cut' | 'fill' | 'net' | 'import' | 'export' | 'storage' | 'release' | 'postPeak' | 'peak' | 'required' | 'retention' | 'group';

/** A Why card for one grading figure. `arg` carries the return period (peak) or the rule group. */
export function whyGrading(fig: GradeFigure, r: GradeSiteResult, rules: LoadedRuleset | null, arg?: number | RuleGroup, fillPerCut = 1): Why | null {
  const e = r.earthwork;
  const cell = r.proposed.grid.cell;
  switch (fig) {
    case 'cut':
      return { title: 'Cut', result: `${n0(e.cut)} m3 of ground is lowered over the graded area.`, formula: [`cut = sum of (existing - proposed) x cell area, where proposed is lower`, `cell = ${cell} m, so each cell is ${n2(cell * cell)} m2`, `cut = ${n0(e.cut)} m3 over ${n0(e.area)} m2`, 'Grid method: an estimate whose accuracy is limited by the cell size.'] };
    case 'fill':
      return { title: 'Fill', result: `${n0(e.fill)} m3 of ground is raised over the graded area.`, formula: [`fill = sum of (proposed - existing) x cell area, where proposed is higher`, `cell = ${cell} m, so each cell is ${n2(cell * cell)} m2`, `fill = ${n0(e.fill)} m3 over ${n0(e.area)} m2`, 'Grid method: an estimate whose accuracy is limited by the cell size.'] };
    case 'net':
      return { title: 'Net earthwork', result: e.net >= 0 ? `${n0(e.net)} m3 more cut than fill, before shrink and swell.` : `${n0(-e.net)} m3 more fill than cut, before shrink and swell.`, formula: [`net = cut - fill`, `net = ${n0(e.cut)} - ${n0(e.fill)} = ${n0(e.net)} m3`] };
    case 'import':
      return { title: 'Soil to import', result: `${n0(e.importVolume)} m3 of fill has to come from off site.`, formula: [`available fill = cut x fill per cut`, `available = ${n0(e.cut)} x ${n2(fillPerCut)} = ${n0(e.cut * fillPerCut)} m3`, `import = max(0, fill - available) = max(0, ${n0(e.fill)} - ${n0(e.cut * fillPerCut)}) = ${n0(e.importVolume)} m3`] };
    case 'export':
      return ruleOf(rules, 'excessSoil.registryNotice.volume.max', { title: 'Soil to export', result: `${n0(e.exportVolume)} m3 of soil is left over. ${e.excessSoilNote}`, formula: [`available fill = cut x fill per cut = ${n0(e.cut)} x ${n2(fillPerCut)} = ${n0(e.cut * fillPerCut)} m3`, `export = max(0, available - fill) / fill per cut = ${n0(e.exportVolume)} m3`, 'Soil taken off site is excess soil. A qualified person confirms which rules apply.'] });
    case 'peak': {
      const rp = typeof arg === 'number' ? arg : 0;
      const list = r.stormwater.catchments[String(rp)] ?? [];
      const rows = list.slice(0, 6).map((c) => `${c.id}: ${n0(c.area)} m2, C = ${c.c === null ? `not found (${c.missing.map(useName).join(', ')})` : n2(c.c)}, ${c.q === null ? 'flow not found' : `${n0(c.q)} L/s`}`);
      return ruleOf(rules, 'stormwater.rational.constant', { title: `Peak flow, ${rp}-year storm`, result: `Rational Method flows to each inlet for the ${rp}-year storm. An estimate.`, formula: ['Q = k x C x i x A, with the IDF intensity for the time of concentration', ...rows, ...(list.length > 6 ? [`and ${list.length - 6} more`] : [])] });
    }
    case 'storage': {
      const s = r.stormwater.storage;
      if (!s) return null;
      return ruleOf(rules, 'stormwater.release.postReturnPeriod', { title: 'Storage estimate', result: `${n0(s.volume)} m3 of storage holds the ${s.postReturnPeriod}-year post-development flow to the ${s.preReturnPeriod}-year pre-development rate.`,
        formula: [`Modified Rational Method: storage = largest of (post inflow - release) x duration`, `post-development C = ${n2(r.stormwater.postC!)} over ${n0(r.stormwater.gradedArea)} m2 graded area`, `release rate = ${n1(s.releaseRate)} L/s, critical duration ${n0(s.criticalMinutes)} min`, `storage = ${n0(s.volume)} m3`, ...s.notes] });
    }
    case 'release': {
      const s = r.stormwater.storage;
      if (!s) return null;
      return ruleOf(rules, 'stormwater.release.preReturnPeriod', { title: 'Release rate', result: `${n1(s.releaseRate)} L/s is the pre-development ${s.preReturnPeriod}-year flow the site may release.`, formula: [`release = pre-development C x i(${s.preReturnPeriod}-year) x A x k`, `pre-development C used = ${n2(s.preCoefficientUsed)}`, ...s.notes] });
    }
    case 'postPeak': {
      const s = r.stormwater.storage;
      if (!s) return null;
      return { title: 'Post-development peak', result: `${n1(s.postPeak)} L/s is the ${s.postReturnPeriod}-year post-development peak at the time of concentration.`, formula: [`Q = k x C x i x A with C = ${n2(r.stormwater.postC!)} and A = ${n0(r.stormwater.gradedArea)} m2`] };
    }
    case 'required': {
      const w = r.waterBalance;
      return ruleOf(rules, 'waterBalance.retention.depth.min', { title: 'Water balance volume', result: w.requiredVolume === null ? 'The water balance rule is not loaded.' : `${n1(w.requiredVolume)} m3 has to be retained on site. An estimate.`,
        formula: w.depth === null ? ['No retention depth is loaded.'] : [`volume = retention depth x ${w.areaBasis} area`, `volume = ${n1(w.depth * 1000)} mm x ${n0(w.basisArea)} m2 = ${n1(w.requiredVolume ?? 0)} m3`, ...w.notes] });
    }
    case 'retention': {
      const w = r.waterBalance;
      return { title: 'Water balance provided', result: `${n1(w.providedByLid)} m3 provided by low impact development features.`, formula: [`provided = sum of LID area x storage depth x void ratio`, `provided = ${n1(w.providedByLid)} m3`, w.shortfall === null ? 'No requirement to compare with.' : `shortfall = ${n1(w.shortfall)} m3`, 'Only depths you enter count. Pervious ground gets no credit without one.'] };
    }
    case 'group': {
      const g = arg as RuleGroup;
      return { title: g.title, result: `${g.violations.length} violation${g.violations.length === 1 ? '' : 's'} and ${g.advisories.length} advisor${g.advisories.length === 1 ? 'y' : 'ies'}. The worst is ${n2(g.worst.provided)} ${g.worst.unit} against ${n2(g.worst.required)} ${g.worst.unit}.`,
        formula: [`delta = provided - required`, `worst delta = ${n2(g.worst.provided)} - ${n2(g.worst.required)} = ${n2(g.worst.delta)} ${g.worst.unit}`], excerpt: g.excerpt, citation: g.citation, refs: [...g.violations, ...g.advisories].map((v) => v.geometryRef) };
    }
    default: return null;
  }
}
