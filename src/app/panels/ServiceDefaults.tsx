import { SERVICE_DEFAULTS, serviceRules, type ServiceKey } from '../../principles/siteServices.ts';
import { loadTown } from '../rulesets.ts';
import { useStore } from '../store.ts';

/** The values a person is most likely to have from their own fire service, utility or school board. */
const SHOWN: readonly ServiceKey[] = ['fire.width', 'fire.radius', 'fire.faceMin', 'fire.faceMax', 'fire.walk', 'fire.deadEnd', 'transformer.size', 'transformer.door', 'transformer.side', 'transformer.tree', 'school.elementary.area', 'school.elementary.frontage', 'school.secondary.area', 'school.secondary.frontage'];

/** Plot's suggested values for site services, each one replaceable. A value from the municipality chosen is shown and not edited. */
export function ServiceDefaults() {
  const principles = useStore((s) => s.doc.principles), run = useStore((s) => s.run), r = serviceRules(loadTown(principles.planting, 'services'), principles.services);
  const set = (k: ServiceKey, v: number | undefined) => {
    const { [k]: _, ...rest } = principles.services;
    run('Site service defaults', { principles: { ...principles, services: v ? { ...rest, [k]: v } : rest } }, `services:${k}`);
  };
  return (
    <details data-testid="service-defaults">
      <summary>Site service defaults</summary>
      <p className="muted small">Suggested values for fire routes, transformers and school sites. The municipality{'\u2019'}s own value applies where one was found. Fire routes are never less than the Ontario Building Code asks: enter a value only where the fire department asks for more.</p>
      <div className="grid2">
        {SHOWN.map((k) => {
          const rule = SERVICE_DEFAULTS.rules.get(`design.services.${k}`)!.rule, theirs = r.source[k].basis === 'guideline';
          return (
            <label className="field" key={k} title={theirs ? r.source[k].text : rule.citation.text}>
              <span>{rule.title} ({rule.unit === 'm2' ? 'm\u00b2' : rule.unit})</span>
              <input type="number" min={0} step="any" disabled={theirs} value={theirs ? r.value[k] : principles.services[k] ?? ''} placeholder={String(r.source[k].basis === 'code' ? r.value[k] : rule.value)} data-testid={`service-${k}`} onChange={(e) => { const v = Number(e.target.value); set(k, v > 0 ? v : undefined); }} />
            </label>
          );
        })}
      </div>
    </details>
  );
}
