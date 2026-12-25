/**
 * Rational Method and IDF curve. Coefficients, the unit constant, the
 * minimum inlet time and the runoff coefficients all come from the ruleset
 * (Toronto: Design Criteria for Sewers and Watermains, July 2026, Tables 20
 * and 21). Pure functions.
 */
import type { RuleBook } from '../grading/rulebook.ts';

export interface Intensity {
  /** mm/h */
  intensity: number;
  a: number;
  c: number;
  /** Duration actually used (minutes): not less than the minimum inlet time. */
  minutes: number;
}

/** I = A T^C with T in hours; durations under the minimum inlet time use the minimum. Null when the ruleset has no curve for this return period, or there is no duration to read it at: none given and no minimum inlet time found. */
export function idfIntensity(rb: RuleBook, returnPeriod: number, minutes: number): Intensity | null {
  const a = rb.value('stormwater.idf.a', { returnPeriod });
  const c = rb.value('stormwater.idf.c', { returnPeriod });
  if (a === null || c === null) return null;
  const minInlet = rb.value('stormwater.inletTime.min');
  const used = minInlet === null ? minutes : Math.max(minutes, minInlet);
  if (!(used > 0)) return null;
  return { intensity: a * Math.pow(used / 60, c), a, c, minutes: used };
}

/** Q = k C I A. Q in L/s with I in mm/h and A in hectares, where k is the ruleset constant (Toronto 2.78). */
export const rationalFlow = (k: number, c: number, intensity: number, areaHa: number): number => k * c * intensity * areaHa;

export interface PeakFlow { q: number; intensity: Intensity; c: number; areaHa: number; returnPeriod: number }

export function peakFlow(rb: RuleBook, input: { c: number; areaM2: number; returnPeriod: number; tcMinutes?: number }): PeakFlow | null {
  const k = rb.value('stormwater.rational.constant');
  const i = idfIntensity(rb, input.returnPeriod, input.tcMinutes ?? 0);
  if (k === null || i === null) return null;
  const areaHa = input.areaM2 / 10000;
  return { q: rationalFlow(k, input.c, i.intensity, areaHa), intensity: i, c: input.c, areaHa, returnPeriod: input.returnPeriod };
}

/** Runoff coefficient for a land use class from the ruleset, or null when the ruleset has none. */
export const runoffCoefficient = (rb: RuleBook, landUse: string): number | null => rb.value('stormwater.runoff.coefficient', { landUse });
