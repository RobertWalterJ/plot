import { DEFAULTS, angleLabel, type ParamsForm } from '../defaults.ts';
import { useStore } from '../store.ts';
import { More } from './More.tsx';

const num = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Parking design choices. `blocks` is the use inside a subdivision: the compliance mode then comes from the zone. */
export function ParamsPanel({ blocks = false }: { blocks?: boolean }) {
  const p = useStore((s) => s.doc.params);
  const run = useStore((s) => s.run);
  const set = (label: string, patch: Partial<ParamsForm>) => run(label, { params: { ...p, ...patch } }, `params:${label}`);

  const toggleAngle = (a: number, on: boolean) => {
    const next = on ? [...p.stallAngles, a] : p.stallAngles.filter((x) => x !== a);
    if (next.length === 0) return;
    set('Stall angles', { stallAngles: DEFAULTS.stallAngleChoices.filter((x) => next.includes(x)) });
  };

  return (
    <section className="panel" aria-label="Parking">
      <h2>{blocks ? 'Parking blocks' : 'Parking'}</h2>

      <fieldset>
        <legend>Stall angles to try</legend>
        <div className="checks">
          {DEFAULTS.stallAngleChoices.map((a) => (
            <label key={a} className="check">
              <input type="checkbox" checked={p.stallAngles.includes(a)} onChange={(e) => toggleAngle(a, e.target.checked)} data-testid={`angle-${a}`} /> {angleLabel(a)}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field"><span>Use</span>
        <select data-testid="param-use" value={p.use} onChange={(e) => set('Use', { use: e.target.value as ParamsForm['use'] })}>
          <option value="residential">Residential</option>
          <option value="medical">Medical</option>
          <option value="other">Other</option>
        </select></label>
      {!blocks && (
        <label className="field"><span>Compliance mode</span>
          <select value={p.mode} onChange={(e) => set('Compliance mode', { mode: e.target.value as ParamsForm['mode'] })} data-testid="parking-mode-select">
            <option value="as-of-right">As of right</option>
            <option value="flex">Flex</option>
            <option value="relief">Relief</option>
          </select></label>
      )}
      <More id={blocks ? 'parking-blocks' : 'parking'} label={blocks ? 'Parking block options' : 'More'}>
      <p className="muted small">These are your design choices, not by-law values.</p>
      <div className="grid2">
        <label className="field"><span>Perimeter strip (m)</span>
          <input data-testid="param-perimeter" type="number" min="0" step="0.1" value={p.perimeterStrip} onChange={(e) => set('Perimeter strip', { perimeterStrip: Math.max(0, num(e.target.value) ?? 0) })} /></label>
        <label className="field"><span>Island every N stalls</span>
          <input data-testid="param-island-every" type="number" min="0" step="1" value={p.islandEvery} onChange={(e) => set('Island spacing', { islandEvery: Math.max(0, Math.round(num(e.target.value) ?? 0)) })} /></label>
        <label className="field"><span>Island width (m)</span>
          <input data-testid="param-island-width" type="number" min="0" step="0.1" value={p.islandWidth} onChange={(e) => set('Island width', { islandWidth: Math.max(0, num(e.target.value) ?? 0) })} /></label>
        <label className="field"><span>Layouts to compare</span>
          <input data-testid="param-layouts" type="number" min="1" max="10" step="1" value={p.maxOptions} onChange={(e) => set('Layout count', { maxOptions: Math.max(1, Math.min(10, Math.round(num(e.target.value) ?? 1))) })} /></label>
      </div>

      <label className="field"><span>Parking zone</span>
        <select data-testid="param-zone" value={p.parkingZone} onChange={(e) => set('Parking zone', { parkingZone: e.target.value as ParamsForm['parkingZone'] })}>
          <option value="none">None</option>
          <option value="A">A</option>
          <option value="B">B</option>
        </select></label>
      <label className="field"><span>Type A policy</span>
        <select data-testid="param-typea" value={p.typeA.kind} onChange={(e) => {
          const k = e.target.value as ParamsForm['typeA']['kind'];
          set('Type A policy', { typeA: k === 'count' ? { kind: 'count', count: 1 } : { kind: k } });
        }}>
          <option value="minimum">Minimum</option>
          <option value="all">All accessible spaces</option>
          <option value="count">Set count</option>
        </select></label>
      {p.typeA.kind === 'count' && (
        <label className="field"><span>Type A count</span>
          <input type="number" min="0" step="1" value={p.typeA.count} onChange={(e) => set('Type A count', { typeA: { kind: 'count', count: Math.max(0, Math.round(num(e.target.value) ?? 0)) } })} /></label>
      )}
      <div className="grid2">
        <label className="field"><span>Required stalls, min</span>
          <input type="number" min="0" step="1" data-testid="param-req-min" placeholder="none" value={p.requiredMin ?? ''} onChange={(e) => set('Required min', { requiredMin: num(e.target.value) })} /></label>
        <label className="field"><span>Required stalls, max</span>
          <input type="number" min="0" step="1" data-testid="param-req-max" placeholder="none" value={p.requiredMax ?? ''} onChange={(e) => set('Required max', { requiredMax: num(e.target.value) })} /></label>
      </div>
      </More>
    </section>
  );
}
