import type { MixBasis, Typology } from '../../generators/lots/index.ts';
import { addTypology, patchTypology, removeTypology } from '../docmodel.ts';
import { TYPOLOGY_COLOURS } from '../drawSub.ts';
import { useStore } from '../store.ts';

/** A number input that reads blank as "not set". */
function Num({ label, value, onChange, step = 'any', min = 0, testid }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; step?: string; min?: number; testid?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={min} step={step} value={value ?? ''} data-testid={testid}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
    </label>
  );
}

export function MixPanel() {
  const mix = useStore((s) => s.doc.lotMix);
  const setMix = useStore((s) => s.setLotMix);
  const total = mix.typologies.reduce((s, t) => s + Math.max(0, t.share), 0) || 1;

  const patch = (t: Typology, p: Partial<Typology>) => setMix('Edit typology', patchTypology(mix, t.id, p), `mix:${t.id}:${Object.keys(p).join(',')}`);

  return (
    <section className="panel" aria-label="Housing mix">
      <h2>Housing mix</h2>
      <label className="field">
        <span>Mix basis</span>
        <select value={mix.mixBasis} onChange={(e) => setMix('Mix basis', { ...mix, mixBasis: e.target.value as MixBasis }, 'basis')} data-testid="mix-basis">
          <option value="units">Share of units</option>
          <option value="frontage">Share of frontage</option>
          <option value="lots">Share of lots</option>
        </select>
      </label>
      {mix.typologies.map((t, i) => (
        <fieldset key={t.id} data-testid="typology">
          <legend><span className="swatch" style={{ background: TYPOLOGY_COLOURS[i % TYPOLOGY_COLOURS.length] }} /> {t.label ?? t.id}</legend>
          <div className="grid2">
            <Num label={`Share (${Math.round((Math.max(0, t.share) / total) * 100)}%)`} value={t.share} onChange={(v) => patch(t, { share: v ?? 0 })} testid={`share-${t.id}`} />
            <label className="field">
              <span>Zone</span>
              <input value={t.zone} onChange={(e) => patch(t, { zone: e.target.value.toUpperCase() })} />
            </label>
            <Num label="Target frontage (m)" value={t.targetFrontage} onChange={(v) => patch(t, { targetFrontage: v })} />
            {t.kind === 'townhouse' && (
              <>
                <Num label="Units per row, min" min={1} step="1" value={t.unitsPerRow?.min} onChange={(v) => patch(t, { unitsPerRow: { min: v ?? 1, max: Math.max(v ?? 1, t.unitsPerRow?.max ?? 1) } })} />
                <Num label="Units per row, max" min={1} step="1" value={t.unitsPerRow?.max} onChange={(v) => patch(t, { unitsPerRow: { min: Math.min(v ?? 1, t.unitsPerRow?.min ?? 1), max: v ?? 1 } })} />
              </>
            )}
            <Num label="Zone label frontage (m)" value={t.labelFrontage} onChange={(v) => patch(t, { labelFrontage: v })} />
            <Num label="Zone label area (m\u00b2)" value={t.labelArea} onChange={(v) => patch(t, { labelArea: v })} />
          </div>
          {t.kind === 'townhouse' && (
            <label className="check"><input type="checkbox" checked={!!t.individualDriveway} onChange={(e) => patch(t, { individualDriveway: e.target.checked })} /> Individual driveway per unit</label>
          )}
          <div className="row"><button onClick={() => setMix('Remove typology', removeTypology(mix, t.id), `rm:${t.id}`)} disabled={mix.typologies.length <= 1}>Remove</button></div>
        </fieldset>
      ))}
      <p className="muted small">Zone label values come from the Zoning By-law Map for the parcel. Leave them blank when the map shows none.</p>
      <div className="row">
        <button onClick={() => setMix('Add typology', addTypology(mix, 'detached'), `add:${Date.now()}`)}>Add detached</button>
        <button onClick={() => setMix('Add typology', addTypology(mix, 'semi-detached'), `add:${Date.now()}`)}>Add semi</button>
        <button onClick={() => setMix('Add typology', addTypology(mix, 'townhouse'), `add:${Date.now()}`)}>Add townhouse</button>
      </div>
    </section>
  );
}
