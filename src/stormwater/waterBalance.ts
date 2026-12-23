/**
 * Water balance estimate for the Toronto Green Standard first 5 mm retention
 * target: the runoff volume to retain from impervious area, and what low
 * impact development storage or pervious area the user supplies would
 * provide. Always an estimate. Storage depths and void ratios are the user's
 * design inputs; Plot has no default for them because the sources give none.
 */
import type { RuleBook } from '../grading/rulebook.ts';

export interface LidFeature {
  id: string;
  kind: string;
  /** Surface area of the facility (m2). */
  area: number;
  /** Storage depth available for each rainfall event (m). */
  storageDepth: number;
  /** Void ratio of any fill media (0 to 1). Default 1. */
  voidRatio?: number;
  /** Open ground it takes (m2), where that is not its area: none for a roof or a tank. */
  ground?: number;
}

export interface WaterBalanceInput {
  siteArea: number;
  imperviousArea: number;
  lid?: readonly LidFeature[];
  /**
   * Depth of runoff pervious ground can take from each event (m). Supplied by
   * the user (soil dependent); without it pervious area gives no credit.
   */
  perviousRetentionDepth?: number;
}

export interface WaterBalanceEstimate {
  estimate: true;
  label: string;
  /** Retention depth read from the ruleset (m), and the area it is applied to. */
  depth: number | null;
  areaBasis: 'impervious' | 'site';
  basisArea: number;
  /** m3 */
  requiredVolume: number | null;
  providedByLid: number;
  providedByPervious: number | null;
  shortfall: number | null;
  meets: boolean | null;
  perviousArea: number;
  /** Pervious area (m2) that would cover the shortfall at the supplied retention depth. */
  perviousAreaNeeded: number | null;
  lid: { id: string; volume: number }[];
  notes: string[];
}

export function waterBalanceEstimate(rb: RuleBook, input: WaterBalanceInput): WaterBalanceEstimate {
  const depth = rb.value('waterBalance.retention.depth.min');
  const basis = (rb.has('waterBalance.retention.depth.min') ? rb.settings()['retentionAreaBasis'] : undefined) === 'site' ? 'site' : 'impervious';
  const basisArea = basis === 'site' ? input.siteArea : input.imperviousArea;
  const notes: string[] = ['Estimate only. Not a compliance finding: the Toronto Green Standard review and a P.Eng. decide.'];
  const lid = (input.lid ?? []).map((f) => ({ id: f.id, volume: f.area * f.storageDepth * (f.voidRatio ?? 1) }));
  const providedByLid = lid.reduce((s, f) => s + f.volume, 0);
  const lidArea = (input.lid ?? []).reduce((s, f) => s + (f.ground ?? f.area), 0);
  const perviousArea = Math.max(0, input.siteArea - input.imperviousArea - lidArea);
  const providedByPervious = input.perviousRetentionDepth === undefined ? null : perviousArea * input.perviousRetentionDepth;
  if (providedByPervious === null) notes.push('No pervious retention depth was given, so pervious area is not credited. Soil infiltration needs a geotechnical value.');
  if (depth === null) {
    notes.push('No retention depth is loaded, so the target is not computed.');
    return { estimate: true, label: 'Water balance estimate (no target loaded)', depth, areaBasis: basis, basisArea, requiredVolume: null, providedByLid, providedByPervious, shortfall: null, meets: null, perviousArea, perviousAreaNeeded: null, lid, notes };
  }
  const required = depth * basisArea;
  const provided = providedByLid + (providedByPervious ?? 0);
  const shortfall = Math.max(0, required - provided);
  return {
    estimate: true, label: `Estimate: first ${(depth * 1000).toFixed(0)} mm retention`, depth, areaBasis: basis, basisArea, requiredVolume: required,
    providedByLid, providedByPervious, shortfall, meets: shortfall <= 1e-9, perviousArea,
    perviousAreaNeeded: input.perviousRetentionDepth && input.perviousRetentionDepth > 0 ? shortfall / input.perviousRetentionDepth : null, lid, notes,
  };
}

/**
 * MOE infiltration factor: topography + soils + cover terms from the ruleset.
 * Null when any term is missing (lawn and bare ground values are not in the
 * source Plot transcribed).
 */
export function infiltrationFactor(rb: RuleBook, input: { topography: string; soil: string; cover: string }): number | null {
  const a = rb.value('waterBalance.infiltrationFactor.topography', { topography: input.topography });
  const b = rb.value('waterBalance.infiltrationFactor.soil', { soil: input.soil });
  const c = rb.value('waterBalance.infiltrationFactor.cover', { cover: input.cover });
  return a === null || b === null || c === null ? null : a + b + c;
}
