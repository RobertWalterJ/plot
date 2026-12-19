/**
 * Quick yield: no layout, only a parcel area and a few assumptions. Every
 * assumption is a range (min, likely, max); the low case takes the value that
 * gives the fewest units (the largest takeout, the smallest density, the
 * largest lot), the high case the opposite. So low <= likely <= high holds by
 * construction. The result is always labelled an estimate. Pure function.
 */
import { computeYield, type YieldInput, type YieldResult, type UnitMixRow } from './yield.ts';
import { TAKEOUT_LABELS, type TakeoutKind } from './landBudget.ts';
import { toHa } from './types.ts';

export interface Range3 { min: number; likely: number; max: number }
export type Case = 'low' | 'likely' | 'high';
export const CASES: readonly Case[] = ['low', 'likely', 'high'];

export function checkRange(name: string, r: Range3): Range3 {
  if (!(r.min <= r.likely && r.likely <= r.max)) throw new Error(`${name}: needs min <= likely <= max`);
  return r;
}
/** Value for a case. highYieldIsMax: true where more of the value means more yield. */
const pick = (r: Range3, c: Case, highYieldIsMax: boolean): number =>
  c === 'likely' ? r.likely : (c === 'high') === highYieldIsMax ? r.max : r.min;

export interface QuickMixType {
  id: string;
  label: string;
  /** Persons per unit, parking and development charge category. */
  category: string;
  /** Share of units, any positive weights (normalised). */
  share: number;
  /** lots method: lot area per unit, m2. Larger lots give fewer units. */
  lotAreaM2?: Range3;
  /** fsi method: average gross floor area per unit, m2 (gross, so efficiency is applied separately). Optional. */
}

export type QuickMethod =
  | { kind: 'density'; /** Units per net residential hectare. */ netUph: Range3 }
  | { kind: 'fsi'; fsi: Range3; /** Saleable or rentable share of gross floor area. */ efficiency: Range3; /** Average unit size, m2. */ avgUnitM2: Range3 }
  | { kind: 'lots' };

export interface QuickYieldInput {
  id?: string;
  label?: string;
  parcelAreaM2: number;
  /** Takeouts as percent of gross, as ranges. */
  takeouts: readonly { kind: TakeoutKind; label?: string; percent: Range3 }[];
  /** Share of net developable that is non-residential (percent), default none. */
  nonResidentialPercentOfNet?: Range3;
  mix: readonly QuickMixType[];
  method: QuickMethod;
  /** Jobs (total), if any. */
  jobs?: Range3;
  /** Everything else a full yield takes: rules, ppu, densityTarget, parkland, dc. */
  base?: Pick<YieldInput, 'rules' | 'ruleIds' | 'ruleContext' | 'resolveOptions' | 'ppu' | 'densityTarget' | 'parkland' | 'dc' | 'amenityProvidedM2' | 'parkingProvided'>;
}

export interface QuickYieldResult {
  estimate: true;
  cases: Record<Case, YieldResult>;
  /** Headline metrics side by side: key -> value per case. */
  range: Record<string, Record<Case, number | null>>;
  assumptions: string[];
}

export const QUICK_HEADLINE_KEYS = [
  'land.netDevelopableM2', 'land.netResidentialM2', 'units.total', 'gfa.totalM2', 'fsi.netDevelopable', 'density.grossUph', 'density.netResidentialUph',
  'population.total', 'peopleAndJobs.perGrossHa', 'parkland.requiredLandM2', 'parking.required',
] as const;

export function quickYield(input: QuickYieldInput): QuickYieldResult {
  if (!(input.parcelAreaM2 > 0)) throw new Error('Parcel area must be above zero');
  if (!input.mix.length) throw new Error('Quick yield needs at least one unit type');
  const total = input.mix.reduce((s, t) => s + t.share, 0);
  if (!(total > 0)) throw new Error('Mix shares must add to more than zero');
  for (const t of input.takeouts) checkRange(`takeout ${t.label ?? t.kind}`, t.percent);
  if (input.nonResidentialPercentOfNet) checkRange('non-residential share', input.nonResidentialPercentOfNet);
  const meth = input.method;
  if (meth.kind === 'density') checkRange('density', meth.netUph);
  if (meth.kind === 'fsi') { checkRange('fsi', meth.fsi); checkRange('efficiency', meth.efficiency); checkRange('unit size', meth.avgUnitM2); }
  if (meth.kind === 'lots') for (const t of input.mix) { if (!t.lotAreaM2) throw new Error(`Type ${t.label} needs a lot area range`); checkRange(`lot area ${t.label}`, t.lotAreaM2); }

  const cases = {} as Record<Case, YieldResult>;
  for (const c of CASES) {
    const takeouts = input.takeouts.map((t) => ({ kind: t.kind, label: t.label ?? TAKEOUT_LABELS[t.kind], percentOfGross: pick(t.percent, c, false) }));
    const takeoutPct = takeouts.reduce((s, t) => s + (t.percentOfGross ?? 0), 0);
    const netDev = input.parcelAreaM2 * Math.max(0, 1 - takeoutPct / 100);
    const nonResPct = input.nonResidentialPercentOfNet ? pick(input.nonResidentialPercentOfNet, c, false) : 0;
    const nonResM2 = netDev * nonResPct / 100;
    const netRes = netDev - nonResM2;
    let units = 0;
    let gfa: number | undefined;
    if (meth.kind === 'density') units = toHa(netRes) * pick(meth.netUph, c, true);
    else if (meth.kind === 'fsi') {
      const g = netDev * pick(meth.fsi, c, true);
      gfa = g;
      units = (g * pick(meth.efficiency, c, true)) / pick(meth.avgUnitM2, c, false);
    } else {
      const meanLot = input.mix.reduce((s, t) => s + (t.share / total) * pick(t.lotAreaM2!, c, false), 0);
      units = netRes / meanLot;
    }
    const rows: UnitMixRow[] = input.mix.map((t) => ({ id: t.id, label: t.label, category: t.category, count: (units * t.share) / total, from: 'assumption' }));
    cases[c] = computeYield({
      ...input.base,
      id: `${input.id ?? 'quick'}.${c}`,
      label: `${input.label ?? 'Quick yield'}, ${c} case`,
      estimate: true,
      land: {
        gross: input.parcelAreaM2,
        takeouts,
        nonResidentialBlocks: nonResM2 > 0 ? [{ label: 'Non-residential blocks', area: nonResM2 }] : [],
      },
      units: rows,
      ...(gfa !== undefined ? { residentialGfaM2: gfa } : {}),
      ...(input.jobs ? { jobs: { total: pick(input.jobs, c, true) } } : {}),
    });
  }
  const range: QuickYieldResult['range'] = {};
  for (const k of QUICK_HEADLINE_KEYS) range[k] = { low: cases.low.byKey[k]?.value ?? null, likely: cases.likely.byKey[k]?.value ?? null, high: cases.high.byKey[k]?.value ?? null };
  const assumptions = [
    'Estimate from a parcel area and assumptions, not a layout. Every figure follows from the ranges entered.',
    `Method: ${meth.kind}. The low case uses the largest takeouts${meth.kind === 'lots' ? ' and lots' : ''} and the smallest ${meth.kind === 'density' ? 'density' : meth.kind === 'fsi' ? 'FSI and efficiency' : 'yield'}; the high case the opposite.`,
    ...(meth.kind === 'fsi' ? ['Floor space index is applied to net developable area.'] : []),
  ];
  return { estimate: true, cases, range, assumptions };
}
