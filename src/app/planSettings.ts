/**
 * The settings behind the numbers of a plan, so a result can be repeated: the same project with the same settings gives
 * the same plan. Shown beside the statistics.
 */
import { DEFAULTS, fixedDepth } from './defaults.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { loadCombined } from './rulesets.ts';
import { EDGE_LABEL } from '../principles/siteEdges.ts';

export interface PlanSetting { label: string; value: string }

const STYLE: Record<string, string> = { hierarchy: 'Loops and courts', grid: 'Grid', cluster: 'Cluster' };

export function planSettings(doc: Doc): PlanSetting[] {
  const rules = loadCombined(defaultPresetIds(doc)), from = new Map<string, number>();
  for (const { rule } of rules.rules.values()) from.set(rule.citation.document, (from.get(rule.citation.document) ?? 0) + 1);
  const types = doc.lotMix.typologies, pct = (n: number) => `${+n.toFixed(1)}%`, on = (b: boolean) => (b ? 'on' : 'off');
  const edges = doc.edges ?? [], all = types.reduce((s, t) => s + t.share, 0) || 1;
  return [
    { label: 'Rules', value: [...from].map(([d, n]) => `${d} (${n} rule${n === 1 ? '' : 's'})`).join('; ') || 'none loaded' },
    { label: 'Housing mix', value: `${types.map((t) => `${t.label ?? t.id} ${pct((100 * t.share) / all)}${t.targetFrontage ? `, ${t.targetFrontage} m wide` : ''}`).join('; ')} (shares of ${doc.lotMix.mixBasis === 'frontage' ? 'street front' : 'homes'})` },
    { label: 'Street layout', value: STYLE[doc.principles.layout.style] ?? doc.principles.layout.style },
    { label: 'Lot depth', value: `aims for ${DEFAULTS.lotDepth} m, at most ${doc.maxLotDepth === null ? 'any' : `${doc.maxLotDepth} m`}${fixedDepth(doc) === null ? '' : ', fixed'}` },
    { label: 'Rear lanes', value: on(doc.principles.lanes.on) },
    { label: 'Regular lot rows', value: on(!!doc.lotMix.regular) },
    { label: 'Sides of the site', value: edges.length ? edges.map((e) => EDGE_LABEL[e.use]).join('; ') : 'homes back onto every side' },
    ...(doc.landEdges?.length ? [{ label: 'Beside kept land and parks', value: `${doc.landEdges.filter((e) => e.use === 'street').length} edges with a street, ${doc.landEdges.filter((e) => e.use === 'path').length} with a public path` }] : []),
    { label: 'Fixed by you', value: `${doc.streets.filter((s) => s.keep).length} streets, ${doc.planned.filter((b) => b.keep).length} blocks` },
    { label: 'Ground levels', value: doc.ground ? 'loaded' : 'none' },
  ];
}
