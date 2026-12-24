import { defaultPresetIds } from '../docmodel.ts';
import { loadCombined } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { STREET_DEFAULTS, STREET_KEYS, streetRules, type StreetKey, type TruckKey } from '../../principles/streetSection.ts';

const TRUCKS: readonly [TruckKey, string][] = [['fire.wheelbase', 'Fire truck wheelbase'], ['fire.front', 'Fire truck front overhang'], ['waste.wheelbase', 'Garbage truck wheelbase'], ['waste.front', 'Garbage truck front overhang']];

/** Spacing and clearances along streets, each replaceable where the municipality gives none, and the truck sizes no municipality gives. */
export function StreetDefaults() {
  const doc = useStore((s) => s.doc), run = useStore((s) => s.run), own = doc.streetDesign.values, r = streetRules(loadCombined(defaultPresetIds(doc)), own);
  const set = (k: StreetKey | TruckKey, v: number) => {
    const { [k]: _, ...rest } = own;
    run('Street design', { streetDesign: { ...doc.streetDesign, values: v > 0 ? { ...rest, [k]: v } : rest } }, `streets:${k}`);
  };
  return (
    <details data-testid="street-defaults">
      <summary>Street design</summary>
      <p className="muted small">Spacing of trees, lights, hydrants and transformers along streets. The municipality{'\u2019'}s own value applies where one was found; the rest are suggestions.</p>
      <div className="grid2">
        {STREET_KEYS.map((k) => {
          const rule = STREET_DEFAULTS.rules.get(`design.street.${k}`)!.rule, theirs = r.source[k].basis === 'guideline';
          return (
            <label className="field" key={k} title={theirs ? r.source[k].text : rule.notes}>
              <span>{rule.title}{rule.unit === 'm' ? ' (m)' : ''}</span>
              <input type="number" min={0} step="any" disabled={theirs} value={theirs ? r.value[k] : own[k] ?? ''} placeholder={String(rule.value)} data-testid={`street-${k}`} onChange={(e) => set(k, Number(e.target.value))} />
            </label>
          );
        })}
      </div>
      <p className="muted small">Truck sizes for testing turns. No municipality was found to give these, so they are blank.</p>
      <div className="grid2">
        {TRUCKS.map(([k, label]) => (
          <label className="field" key={k}><span>{label} (m)</span><input type="number" min={0} step="any" value={own[k] ?? ''} data-testid={`street-${k}`} onChange={(e) => set(k, Number(e.target.value))} /></label>
        ))}
      </div>
    </details>
  );
}
