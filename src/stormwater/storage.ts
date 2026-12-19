/**
 * Modified Rational storage estimate for controlling the post-development
 * peak to the pre-development release rate. For each storm duration the
 * stored volume is (inflow - release) x duration; the largest is the
 * estimate. A preliminary sizing aid: a P.Eng. designs the facility.
 */
import type { RuleBook } from '../grading/rulebook.ts';
import { idfIntensity, rationalFlow } from './rational.ts';

export interface StorageInput {
  areaM2: number;
  /** Post-development weighted runoff coefficient. */
  postC: number;
  /** Pre-development runoff coefficient. */
  preC: number;
  /** Pre-development imperviousness, percent. When above the ruleset threshold the coefficient is capped. */
  preImperviousPercent?: number;
  /** Post-development time of concentration (minutes); not less than the minimum inlet time. */
  postTcMinutes?: number;
  preTcMinutes?: number;
  /** Longest storm considered (minutes). A modelling cap. Default 1440. */
  maxDurationMinutes?: number;
  /** Duration step (minutes). Default 5. */
  stepMinutes?: number;
  /** Receiving sewer capacity (L/s): the release is the lesser of this and the pre-development rate. */
  sewerCapacity?: number;
}

export interface StorageEstimate {
  estimate: true;
  /** L/s */
  releaseRate: number;
  preCoefficientUsed: number;
  postReturnPeriod: number;
  preReturnPeriod: number;
  /** m3 */
  volume: number;
  criticalMinutes: number;
  /** Post-development peak at the time of concentration, L/s. */
  postPeak: number;
  notes: string[];
}

export function modifiedRationalStorage(rb: RuleBook, input: StorageInput): StorageEstimate | null {
  const k = rb.value('stormwater.rational.constant');
  const postT = rb.value('stormwater.release.postReturnPeriod');
  const preT = rb.value('stormwater.release.preReturnPeriod');
  if (k === null || postT === null || preT === null) return null;
  const notes: string[] = [];
  let preC = input.preC;
  const cap = rb.value('stormwater.release.preCoefficient.cap');
  const thr = rb.value('stormwater.release.preImperviousness.threshold');
  if (cap !== null && thr !== null && input.preImperviousPercent !== undefined && input.preImperviousPercent > thr && preC > cap) {
    preC = cap;
    notes.push(`Pre-development imperviousness is over ${thr}%: the pre-development runoff coefficient is capped at ${cap}.`);
  }
  const areaHa = input.areaM2 / 10000;
  const iPre = idfIntensity(rb, preT, input.preTcMinutes ?? 0);
  const iPost0 = idfIntensity(rb, postT, input.postTcMinutes ?? 0);
  if (!iPre || !iPost0) return null;
  let release = rationalFlow(k, preC, iPre.intensity, areaHa);
  if (input.sewerCapacity !== undefined && input.sewerCapacity < release) { release = input.sewerCapacity; notes.push('The receiving sewer capacity is below the pre-development rate and sets the release.'); }
  const tc = iPost0.minutes;
  const max = input.maxDurationMinutes ?? 1440, step = input.stepMinutes ?? 5;
  let best = 0, bestAt = tc;
  for (let d = tc; d <= max; d += step) {
    const i = idfIntensity(rb, postT, d)!;
    const inflow = rationalFlow(k, input.postC, i.intensity, areaHa);
    const v = ((inflow - release) * d * 60) / 1000;
    if (v > best) { best = v; bestAt = d; }
  }
  return {
    estimate: true, releaseRate: release, preCoefficientUsed: preC, postReturnPeriod: postT, preReturnPeriod: preT,
    volume: best, criticalMinutes: bestAt, postPeak: rationalFlow(k, input.postC, iPost0.intensity, areaHa), notes,
  };
}
