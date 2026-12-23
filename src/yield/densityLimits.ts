/**
 * Density limits with what they mean: net, gross or floor space index, how the document defines it, its status, and
 * where it was read. Net, gross and floor space index are different measures: one is never read as another. Limits here
 * are for comparison and are never applied to a layout. Pure functions.
 */
import data from '../../reference/density-limits.json' with { type: 'json' };
import type { YieldResult } from './yield.ts';

export type DensityBasis = 'gross' | 'net';
export type DensityStatus = 'in-force' | 'draft' | 'appealed' | 'superseded' | 'guideline' | 'information' | 'quoted';

export interface DensityLimit {
  id: string;
  municipality: string;
  document: string;
  section: string;
  designation: string;
  /** Building types, as the document names them. */
  buildings: string;
  storeys: string | null;
  /** Homes per hectare, or floor space index. */
  unit: 'uph' | 'fsi';
  /** Null: not found in the source. Unknown, never zero and never unlimited. */
  min: number | null;
  max: number | null;
  /** The land it divides by. Null: the document does not say. */
  basis: DensityBasis | null;
  /** True where the document, or the plan it belongs to, defines that land. */
  basisDefined: boolean;
  status: DensityStatus;
  note?: string;
  quote: string;
  page: string;
  url: string;
}

export const DENSITY_LIMITS = data.limits as DensityLimit[];

export const DENSITY_STATUS: Record<DensityStatus, string> = {
  'in-force': 'In force', draft: 'Draft, not in force', appealed: 'Under appeal', superseded: 'Replaced, no longer in force',
  guideline: 'Guideline', information: 'Information only', quoted: 'Quoted in a report, not checked',
};
/** Only a rule in force can bind. */
export const isBinding = (l: Pick<DensityLimit, 'status'>): boolean => l.status === 'in-force';

/** Homes a limit allows on an area. Null with a warning where the area is not the land the limit divides by. */
export function homesAllowed(limit: Pick<DensityLimit, 'unit' | 'max' | 'basis'>, area: { ha: number; basis: DensityBasis }): { homes: number | null; warning: string | null } {
  if (limit.unit !== 'uph') return { homes: null, warning: 'This limit is a floor space index. It limits floor area, not homes.' };
  if (limit.max === null) return { homes: null, warning: 'No maximum was found in the source. That is unknown, not unlimited.' };
  if (limit.basis !== area.basis) {
    return { homes: null, warning: limit.basis ? `This limit is for each ${limit.basis} hectare and the area is ${area.basis}. Enter the ${limit.basis} area to use it.` : 'The source does not say whether this limit is for gross or net land.' };
  }
  return { homes: Math.floor(limit.max * area.ha + 1e-9), warning: null };
}

export interface DensityComparison {
  /** The plan's own figure on the same measure, or null where there is none to compare. */
  provided: number | null;
  verdict: 'below' | 'within' | 'above' | 'unknown';
  range: string;
  text: string;
}

/** The plan against a limit, on the limit's own measure. It informs: nothing is ever broken by it. */
export function compareDensity(limit: DensityLimit, plan: Pick<YieldResult, 'byKey'>): DensityComparison {
  const { min, max, unit, basis } = limit, u = unit === 'fsi' ? 'floor space index' : `homes per ${basis ? `${basis} ` : ''}hectare`;
  const range = min !== null && max !== null ? `${min} to ${max} ${u}` : min !== null ? `at least ${min} ${u}, no maximum found` : max !== null ? `at most ${max} ${u}, no minimum found` : 'no figure found';
  const unknown = (text: string): DensityComparison => ({ provided: null, verdict: 'unknown', range, text });
  if (min === null && max === null) return unknown('The source gives no figure here. That is unknown, not unlimited.');
  if (!basis) return unknown('The source does not say whether this is for gross or net land, so it is not compared.');
  const key = unit === 'fsi' ? (basis === 'net' ? 'fsi.netDevelopable' : 'fsi.gross') : basis === 'net' ? 'density.netDevelopableUph' : 'density.grossUph';
  const provided = plan.byKey[key]?.value ?? null;
  if (provided === null) return unknown('This plan has no figure on that measure yet.');
  const verdict = max !== null && provided > max ? 'above' : min !== null && provided < min ? 'below' : 'within';
  const mine = `This plan has ${provided.toFixed(unit === 'fsi' ? 2 : 1)}, measured the same way`;
  return { provided, verdict, range, text: `${mine}: ${verdict === 'within' ? 'inside that' : verdict === 'above' ? 'more than that' : 'less than that'}.${limit.basisDefined ? '' : ` The document does not define its ${basis} area.`}` };
}
