/** Design defaults for the traffic estimate, read from rulesets/plot-design-defaults/traffic.json (OPEN_QUESTIONS Y24). Pure module. */
import data from '../../rulesets/plot-design-defaults/traffic.json' with { type: 'json' };
import { loadRuleset, type LoadedRuleset } from '../rules/index.ts';

export const TRAFFIC_DEFAULTS: LoadedRuleset = loadRuleset(data);
