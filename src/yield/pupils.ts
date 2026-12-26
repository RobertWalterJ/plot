/**
 * Pupils new homes would send to the public school board, by kind of home. The rates are the pupil yields the York Region
 * and Halton boards publish for new development, given as the lowest, middle and highest of their review areas, because
 * they vary so much from place to place. The board decides whether a school is needed and where. Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/schools.json' with { type: 'json' };
import { loadRuleset, resolve } from '../rules/index.ts';

const RULES = loadRuleset(data);
export type SchoolStage = 'elementary' | 'secondary';
/** Homes as the boards count them: houses and semis, townhouses, apartments. */
export interface HomesByDensity { low: number; medium: number; high: number }
export interface PupilRange { least: number; usual: number; most: number }

const LOW = ['detached', 'semi-detached'], HIGH = ['apartment', 'mixed_use'];
/** The boards' group for a kind of lot or block; every attached house is a townhouse to them. */
export const densityOf = (kind: string): keyof HomesByDensity => (LOW.includes(kind) ? 'low' : HIGH.includes(kind) ? 'high' : 'medium');

export function pupils(homes: HomesByDensity, stage: SchoolStage): PupilRange {
  const at = (k: keyof PupilRange) => Math.round((['low', 'medium', 'high'] as const).reduce((s, d) => s + homes[d] * resolve(RULES, `design.pupils.${stage}.${d}.${k}`).value, 0));
  return { least: at('least'), usual: at('usual'), most: at('most') };
}
