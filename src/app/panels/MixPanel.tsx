import { fixedDepth } from '../defaults.ts';
import { recalculatePlan } from '../projectActions.ts';
import { keepShares } from '../blockProgramme.ts';
import { PlanOptions } from './PlanOptions.tsx';
import { useMemo } from 'react';
import { walk } from '../../core/zones.ts';
import type { MixBasis, Typology } from '../../generators/lots/index.ts';
import { zoneOf, zonesFor } from '../../generators/lots/zones.ts';
import { addTypology, defaultPresetIds, heldMixes, patchTypology, removeTypology } from '../docmodel.ts';
import { frontageRange } from '../frontage.ts';
import { loadCombined } from '../rulesets.ts';
import { typologyFill } from '../theme.ts';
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

/** Areas laid out again that keep a mix of their own (SPEC 26.4), shown only when there are some. */
export function HeldMixes() {
  const held = useStore((s) => heldMixes(s.doc).length);
  const own = useStore((s) => !!s.doc.blockShares);
  if (!held) return null;
  return <><div className="row"><span className="muted small">{held === 1 ? 'One redesigned area keeps' : `${held} redesigned areas keep`} a mix of {held === 1 ? 'its' : 'their'} own.</span><button onClick={() => useStore.getState().run('Release area mixes', { areaMixes: [] })} data-testid="release-area-mixes">Use the site mix there</button>{!own && <button onClick={recalculatePlan} title="Lays out every block again" data-testid="rebalance">Balance the rest again</button>}</div>{own && <PlanOptions homes />}</>;
}

export function MixPanel() {
  const mix = useStore((s) => s.doc.lotMix);
  const setMix = useStore((s) => s.setLotMix);
  const doc = useStore((s) => s.doc);
  const rev = useStore((s) => s.rulesetRev);
  const setDepth = useStore((s) => s.setMaxLotDepth);
  const anyRelief = useMemo(() => [...walk(doc.zones)].some((w) => w.node.rules?.mode === 'relief'), [doc.zones]);
  const ranges = useMemo(() => {
    try {
      const rules = loadCombined(defaultPresetIds(doc));
      return Object.fromEntries(mix.typologies.map((t) => [t.id, frontageRange(rules, t, anyRelief, { settings: doc.settings })]));
    } catch { return {}; }
  }, [doc, mix.typologies, anyRelief, rev]);
  const { zones, zoneNow, labels } = useMemo(() => {
    try {
      const rules = loadCombined(defaultPresetIds(doc));
      return {
        zones: Object.fromEntries(mix.typologies.map((t) => { const own = zonesFor(rules, t), now = zoneOf(rules, t); return [t.id, own.length && !own.includes(now) ? [now, ...own] : own]; })) as Record<string, string[]>,
        zoneNow: Object.fromEntries(mix.typologies.map((t) => [t.id, zoneOf(rules, t)])) as Record<string, string>,
        labels: !!rules.rules.get('lot.frontage.min')?.rule.inputs?.some((i) => i.name === 'labelFrontage'),
      };
    } catch { return { zones: {} as Record<string, string[]>, zoneNow: {} as Record<string, string>, labels: true }; }
  }, [doc, mix.typologies, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = mix.typologies.reduce((s, t) => s + Math.max(0, t.share), 0) || 1;

  const patch = (t: Typology, p: Partial<Typology>) => setMix('Edit typology', patchTypology(mix, t.id, p), `mix:${t.id}:${Object.keys(p).join(',')}`);

  return (
    <section className="panel" aria-label="Housing mix">
      <h2>Housing mix</h2>
      <label className="check" title="Each block keeps its share of the housing mix, so a change to one leaves the lots of the others as they are. The plan is laid out again when this changes.">
        <input type="checkbox" checked={!!doc.blockShares} data-testid="block-shares" onChange={(e) => { const s = useStore.getState(); s.run(e.target.checked ? 'Lay out each block on its own' : 'Lay out the blocks together', keepShares(s.doc, e.target.checked, s.sub.fabricStale ? null : s.sub.fabric)); }} />
        Lay out each block on its own
      </label>
      <label className="field">
        <span>Mix basis</span>
        <select value={mix.mixBasis} onChange={(e) => setMix('Mix basis', { ...mix, mixBasis: e.target.value as MixBasis }, 'basis')} data-testid="mix-basis">
          <option value="units">Share of units</option>
          <option value="frontage">Share of frontage</option>
          <option value="lots">Share of lots</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={!!mix.regular} onChange={(e) => { const { regular: _r, ...rest } = mix; setMix('Regular lot rows', e.target.checked ? { ...rest, regular: true } : rest, 'regular'); }} data-testid="regular-rows" />
        <span>Regular lot rows</span>
      </label>
      <p className="muted small">One kind of home along each side of a block, at one standard width. Corner and end lots take the width left over.</p>
      <Num label="Lot depth limit (m), blank for none" value={doc.maxLotDepth ?? undefined} onChange={(v) => setDepth(v ?? null)} testid="max-depth" />
      {doc.maxLotDepth !== null && <label className="check">
        <input type="checkbox" checked={fixedDepth(doc) !== null} onChange={(e) => setDepth(doc.maxLotDepth, e.target.checked)} data-testid="depth-fixed" />
        <span>No lot deeper than this, even to use the land behind</span>
      </label>}
      {mix.typologies.map((t, i) => (
        <fieldset key={t.id} data-testid="typology">
          <legend><span className="swatch" style={{ background: typologyFill(i) }} /> {t.label ?? t.id}</legend>
          <div className="grid2">
            <Num label={`Share (${Math.round((Math.max(0, t.share) / total) * 100)}%)`} value={t.share} onChange={(v) => patch(t, { share: v ?? 0 })} testid={`share-${t.id}`} />
            <label className="field">
              <span>Zone</span>
              {zones[t.id]?.length
                ? <select value={zoneNow[t.id]} onChange={(e) => patch(t, { zone: e.target.value })} data-testid={`zone-${t.id}`}>{zones[t.id]!.map((z) => <option key={z} value={z}>{z}</option>)}</select>
                : <input value={t.zone} onChange={(e) => patch(t, { zone: e.target.value.toUpperCase() })} />}
            </label>
            {t.kind === 'townhouse' && (
              <>
                <Num label="Units per row, min" min={1} step="1" value={t.unitsPerRow?.min} onChange={(v) => patch(t, { unitsPerRow: { min: v ?? 1, max: Math.max(v ?? 1, t.unitsPerRow?.max ?? 1) } })} />
                <Num label="Units per row, max" min={1} step="1" value={t.unitsPerRow?.max} onChange={(v) => patch(t, { unitsPerRow: { min: Math.min(v ?? 1, t.unitsPerRow?.min ?? 1), max: v ?? 1 } })} />
              </>
            )}
            {labels && <Num label="Zone label frontage (m)" value={t.labelFrontage} onChange={(v) => patch(t, { labelFrontage: v })} />}
            {labels && <Num label={`Zone label area (m\u00b2)`} value={t.labelArea} onChange={(v) => patch(t, { labelArea: v })} />}
          </div>
          {ranges[t.id] && (() => {
            const r = ranges[t.id]!;
            const cur = t.targetFrontage ?? r.min;
            const cut = r.hi > r.lo ? Math.max(0, Math.min(100, ((r.min - r.lo) / (r.hi - r.lo)) * 100)) : 0;
            return (
              <div className="frontage">
                <span className="muted">Target frontage (m)</span>
                <div className="slider-row">
                  <div className="track">
                    <input type="range" min={r.lo} max={r.hi} step={0.1} value={Math.min(r.hi, Math.max(r.lo, cur))} aria-label={`Target frontage for ${t.label ?? t.id}`} data-testid={`slider-${t.id}`}
                      onChange={(e) => patch(t, { targetFrontage: Number(e.target.value) })} />
                    {cut > 0 && <div className="below-min" data-testid={`below-min-${t.id}`} style={{ width: `${cut}%` }} />}
                  </div>
                  <input type="number" min={0} step="0.1" value={t.targetFrontage ?? ''} placeholder={String(r.min)} aria-label={`Target frontage number for ${t.label ?? t.id}`} data-testid={`target-${t.id}`}
                    onChange={(e) => patch(t, { targetFrontage: e.target.value === '' ? undefined : Number(e.target.value) })} />
                </div>
                <p className="muted small">By-law minimum {Math.round(r.min * 100) / 100} m ({r.citation.document} {r.citation.clause}).{cut > 0 ? ' The amber part of the slider is below the minimum and needs relief.' : ' Below the minimum needs relief mode.'}</p>
              </div>
            );
          })()}
          {t.kind === 'townhouse' && (
            <label className="check"><input type="checkbox" checked={!!t.individualDriveway} onChange={(e) => patch(t, { individualDriveway: e.target.checked })} /> Individual driveway per unit</label>
          )}
          <div className="row"><button onClick={() => setMix('Remove typology', removeTypology(mix, t.id), `rm:${t.id}`)} disabled={mix.typologies.length <= 1}>Remove</button></div>
        </fieldset>
      ))}
      {labels && <p className="muted small">Zone label values come from the Zoning By-law Map for the parcel. Leave them blank when the map shows none.</p>}
      <div className="row">
        <button onClick={() => setMix('Add typology', addTypology(mix, 'detached'), `add:${Date.now()}`)}>Add detached</button>
        <button onClick={() => setMix('Add typology', addTypology(mix, 'semi-detached'), `add:${Date.now()}`)}>Add semi</button>
        <button onClick={() => setMix('Add typology', addTypology(mix, 'townhouse'), `add:${Date.now()}`)}>Add townhouse</button>
      </div>
    </section>
  );
}
