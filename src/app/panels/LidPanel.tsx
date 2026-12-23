import { useMemo } from 'react';
import { LID_KINDS, LID_LABELS, LID_NEEDS, lidRetains, lidStorage, type LidKind, type LidNumber, type LidPlace } from '../../stormwater/lid.ts';
import { bindingFor } from '../docmodel.ts';
import { placeLetter } from '../drawLid.ts';
import { lidOnLots, lidPlacesFor } from '../lidModel.ts';
import { loadCombined } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { More } from './More.tsx';

const DIM: Record<LidNumber, string> = { length: 'Length (m)', width: 'Width (m)', depth: 'Depth (m)', voidRatio: 'Void ratio (0 to 1)', area: 'Area (m\u00b2)', volume: 'Volume (m\u00b3)' };
const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });

/** Suggested places for the layout as it stands; empty unless the person asked to see them. */
export function useLidPlaces(): LidPlace[] {
  const on = useUi((s) => s.lidPlaces), doc = useStore((s) => s.doc), sub = useStore((s) => s.sub), grid = useStore((s) => s.terrain.result?.grid ?? null);
  return useMemo(() => (on && sub.fabric && sub.roads ? lidPlacesFor(sub.fabric, sub.roads.roads, loadCombined(bindingFor(doc, doc.zones.id).presetIds), grid, doc.grading.lid) : []), [on, doc, sub.fabric, sub.roads, grid]);
}

/** Low impact development: what the person puts on the plan, the storage their dimensions give, and places worth a look. */
export function LidPanel() {
  const items = useStore((s) => s.doc.grading.lid), placing = useStore((s) => s.placingBlock);
  const lots = useStore((s) => s.sub.fabric?.lots);
  const on = useUi((s) => s.lidPlaces), places = useLidPlaces(), st = useStore.getState;
  const kept = items.reduce((s, f) => s + (lidRetains(f) ? lidStorage(f) ?? 0 : 0), 0), unsized = items.filter((f) => lidStorage(f) === null).length;
  return (
    <More id="lid" label={`Low impact development${items.length ? ` (${items.length})` : ''}`}>
      <p className="muted small">Rain kept or soaked in near where it falls. You give the sizes; final sizing is at detailed design, with a soils report.</p>
      {items.map((f, i) => {
        const v = lidStorage(f), here = !!placing && 'lid' in placing && placing.lid === f.id;
        return (
          <div key={f.id} className="brief-item" data-testid="lid-item">
            <div className="row">
              <strong>{i + 1}</strong>
              <select aria-label="Kind" value={f.kind} onChange={(e) => st().updateLid(f.id, { kind: e.target.value as LidKind })} data-testid="lid-kind">
                {LID_KINDS.map((k) => <option key={k} value={k}>{LID_LABELS[k]}</option>)}
              </select>
              <button className="link" onClick={() => st().removeLid(f.id)} aria-label={`Remove LID ${i + 1}`}>Remove</button>
            </div>
            <div className="grid2">
              {LID_NEEDS[f.kind].map((k) => (
                <label className="field" key={k}><span>{DIM[k]}</span>
                  <input type="number" min={0} max={k === 'voidRatio' ? 1 : undefined} step="any" value={f[k] ?? ''} data-testid={`lid-${k}`}
                    onChange={(e) => { const x = Number(e.target.value); st().updateLid(f.id, { [k]: x > 0 ? (k === 'voidRatio' ? Math.min(1, x) : x) : undefined }); }} />
                </label>
              ))}
            </div>
            {f.kind === 'tank' && <label className="check"><input type="checkbox" checked={!!f.reuse} onChange={(e) => st().updateLid(f.id, { reuse: e.target.checked || undefined })} /> The water is reused on the site</label>}
            <p className="muted small" data-testid="lid-storage">{v === null ? 'No size yet, so it is not counted.' : lidRetains(f) ? `Holds ${n1(v)} m\u00b3 for the water balance.` : `Holds back ${n1(v)} m\u00b3 of a storm and then lets it go, so it does not count toward the water balance.`}</p>
            {lots && lidOnLots(f, lots) && <p className="small notice" data-testid="lid-on-lot">Part of it is on a lot. Move it, turn it down in size, or plan an easement.</p>}
            <button aria-pressed={here} onClick={() => st().startPlacingBlock({ lid: f.id })} data-testid="lid-at">{f.at ? 'Move it' : 'Place it on the plan'}</button>
          </div>
        );
      })}
      <div className="row">
        <select aria-label="Add LID" value="" onChange={(e) => { if (e.target.value) st().addLid({ kind: e.target.value as LidKind }); }} data-testid="lid-add">
          <option value="">Add a feature...</option>
          {LID_KINDS.map((k) => <option key={k} value={k}>{LID_LABELS[k]}</option>)}
        </select>
        <button aria-pressed={on} className={on ? 'on' : ''} onClick={() => useUi.getState().setLidPlaces(!on)} data-testid="lid-suggest">Suggest places</button>
      </div>
      {items.length > 0 && <p className="small" data-testid="lid-total">{n1(kept)} m{'\u00b3'} kept on the site{unsized ? `, ${unsized} not sized yet` : ''}.</p>}
      {on && (places.length ? (
        <>
          <ul className="plain" data-testid="lid-places">
            {places.map((p, i) => (
              <li key={i} className="row between" style={{ flexWrap: 'nowrap' }}><span className="small"><strong>{placeLetter(i)}</strong> {LID_LABELS[p.kind]}. {p.why}</span>
                <button onClick={() => st().addLid({ kind: p.kind, at: p.at, angle: p.angle })} aria-label={`Add at ${placeLetter(i)}`}>Add</button></li>
            ))}
          </ul>
          <p className="muted small">Places worth a look, not a design. Each needs soil that drains and room clear of pipes, trees and foundations.</p>
        </>
      ) : <p className="muted small">No places stand out on this layout.</p>)}
    </More>
  );
}
