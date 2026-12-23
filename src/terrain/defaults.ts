/** Design defaults for reading the ground (rulesets/plot-design-defaults/terrain.json). None is a standard. */
import data from '../../rulesets/plot-design-defaults/terrain.json' with { type: 'json' };
import { loadRuleset, resolve } from '../rules/index.ts';

const RULES = loadRuleset(data);
export const terrainDefault = (id: 'slope.gentle' | 'slope.moderate' | 'slope.strong' | 'slope.steep' | 'steepArea.min' | 'streetGrade'): number => resolve(RULES, `design.terrain.${id}`).value;

/** Slopes (rise over run) that divide flat, gentle, moderate, strongly sloping and steep ground. */
export const SLOPE_BREAKS: readonly number[] = (['slope.gentle', 'slope.moderate', 'slope.strong', 'slope.steep'] as const).map((k) => terrainDefault(k) / 100);
