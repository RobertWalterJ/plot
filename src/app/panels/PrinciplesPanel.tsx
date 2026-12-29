import { useStore } from '../store.ts';
import { bindingFor } from '../docmodel.ts';
import { patchPrinciples } from '../pattern.ts';
import { laneStandard } from '../rulesets.ts';
import { needOf, NEED_LABEL } from '../programmeFit.ts';
import { NEEDS, type Need } from '../../principles/programme.ts';

function Num({ label, value, onChange, testid, step = 'any' }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; testid?: string; step?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step={step} value={value ?? ''} data-testid={testid} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
    </label>
  );
}

export function PrinciplesPanel() {
  const doc = useStore((s) => s.doc);
  const placing = useStore((s) => s.placingStation);
  const st = useStore.getState;
  const work = useStore((s) => s.sub.fabric?.liveWork);
  const p = doc.principles, standard = laneStandard(bindingFor(doc, doc.zones.id).presetIds);
  const set = <K extends 'midblock' | 'lanes' | 'cluster' | 'tod' | 'massing' | 'metrics'>(section: K, patch: Partial<(typeof p)[K]>) =>
    st().setPrinciples('Principles', patchPrinciples(p, section, patch), `pr:${section}:${Object.keys(patch).join(',')}`);
  const mixNum = (which: 'coreMix' | 'edgeMix', id: string, v: number | null) => set('tod', { [which]: { ...p.tod[which], [id]: v ?? 0 } });

  return (
    <section className="panel" aria-label="Principles" data-testid="principles-panel">
      <h2>Principles</h2>

      <label className="check"><input type="checkbox" checked={p.midblock.on} onChange={(e) => set('midblock', { on: e.target.checked })} data-testid="pr-midblock" /> Mid-block connections</label>
      {p.midblock.on && (
        <div className="grid2">
          <Num label="Max block length (m)" value={p.midblock.maxBlockLength} onChange={(v) => set('midblock', { maxBlockLength: v ?? 0 })} testid="pr-maxblock" />
          <Num label="Walkway width (m)" value={p.midblock.walkwayWidth} onChange={(v) => set('midblock', { walkwayWidth: v ?? 0 })} testid="pr-walkway" />
        </div>
      )}

      <label className="check"><input type="checkbox" checked={p.lanes.on} onChange={(e) => set('lanes', { on: e.target.checked })} data-testid="pr-lanes" /> Rear lanes</label>
      {p.lanes.on && (
        <>
          <p className="muted small">Homes front the streets on both sides of the block and their garages open onto the lane between them, with no driveways. Lots round the edge of the site keep their garages at the street. Select a block to turn its lane off.</p>
          <button onClick={() => st().setLayoutStyle('grid')} title="Replace the streets with a grid whose blocks are deep enough for a lane" data-testid="lanes-grid">Lay out a grid for lanes</button>
          {standard ? <p className="muted small" data-testid="lane-width">{standard.width} m wide, from the road standards.</p> : <Num label="Lane width (m), user input" value={p.lanes.width} onChange={(v) => { if (v) set('lanes', { width: v }); }} testid="pr-lane-width" />}
          <div className="grid2">
            {([['need', 'Rear lanes are'], ['mainDrives', 'No driveways on main streets']] as const).map(([k, label]) => (
              <label key={k} className="field"><span>{label}</span><select value={needOf({ principles: p }, k)} onChange={(e) => set('lanes', { [k]: e.target.value as Need })} data-testid={`pr-${k}`}>{NEEDS.map((n) => <option key={n} value={n}>{NEED_LABEL[n]}</option>)}</select></label>
            ))}
          </div>
          <label className="check"><input type="checkbox" checked={p.lanes.rows} onChange={(e) => set('lanes', { rows: e.target.checked })} data-testid="pr-rows" /> Main street rows</label>
          <label className="check" title="Off, a lane beside a fixed block may end at another lane. Clarington's Brookhill guidelines (section 2.4.5) say a rear lane must meet a public road and not connect directly to another rear lane. Ask your municipality."><input type="checkbox" checked={!!p.lanes.streetsOnly} onChange={(e) => set('lanes', { streetsOnly: e.target.checked })} data-testid="pr-lanes-streets" /> Lanes meet streets only</label>
          {p.lanes.rows && (
            <>
              <p className="muted small">Narrow homes along the main street, with garages on the lane. Select a block to turn its row off.</p>
              <Num label="Live-work units" value={p.lanes.liveWork} step="1" onChange={(v) => set('lanes', { liveWork: Math.max(0, Math.round(v ?? 0)) })} testid="pr-live-work" />
              {!!work?.length && <p className="muted small" data-testid="live-work-note">{`${work.length} live-work unit${work.length === 1 ? '' : 's'}, about ${Math.round(work.reduce((s, b) => s + b.floor, 0) / work.length)} m\u00b2 of work space each. Counted as homes, not shops. Check that the zoning allows them.`}</p>}
            </>
          )}
        </>
      )}

      <label className="check"><input type="checkbox" checked={p.cluster.on} onChange={(e) => set('cluster', { on: e.target.checked })} data-testid="pr-cluster" /> Cluster open space</label>
      {p.cluster.on && <Num label="Share of site kept as open space (%)" value={Math.round(p.cluster.share * 1000) / 10} onChange={(v) => set('cluster', { share: (v ?? 0) / 100 })} testid="pr-share" />}

      <label className="check"><input type="checkbox" checked={p.tod.on} onChange={(e) => set('tod', { on: e.target.checked })} data-testid="pr-tod" /> Transit-oriented gradient</label>
      <div className="row">
        <button className={placing ? 'on' : ''} onClick={() => st().startPlacingStation()} data-testid="place-station">{p.tod.station ? 'Move station' : 'Place station'}</button>
        {p.tod.station && <button onClick={() => st().placeStation(null)}>Clear station</button>}
      </div>
      {p.tod.station && <p className="muted small" data-testid="station-at">Station at {Math.round(p.tod.station.x)}, {Math.round(p.tod.station.y)} m</p>}
      {p.tod.on && (
        <>
          <div className="grid2">
            <Num label="Core distance (m)" value={p.tod.coreDistance} onChange={(v) => set('tod', { coreDistance: v ?? 0 })} testid="pr-core" />
            <Num label="Edge distance (m)" value={p.tod.edgeDistance} onChange={(v) => set('tod', { edgeDistance: v ?? 0 })} testid="pr-edge" />
            <Num label="Apartment distance (m), blank for none" value={p.tod.apartmentDistance} onChange={(v) => set('tod', { apartmentDistance: v })} testid="pr-apartment" />
          </div>
          <table className="req">
            <thead><tr><th>Typology</th><th>Core mix</th><th>Edge mix</th></tr></thead>
            <tbody>
              {doc.lotMix.typologies.map((t) => (
                <tr key={t.id}>
                  <td>{t.label ?? t.id}</td>
                  <td><input type="number" min={0} aria-label={`Core share ${t.id}`} value={p.tod.coreMix[t.id] ?? 0} style={{ width: 56 }} onChange={(e) => mixNum('coreMix', t.id, e.target.value === '' ? null : Number(e.target.value))} /></td>
                  <td><input type="number" min={0} aria-label={`Edge share ${t.id}`} value={p.tod.edgeMix[t.id] ?? 0} style={{ width: 56 }} onChange={(e) => mixNum('edgeMix', t.id, e.target.value === '' ? null : Number(e.target.value))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>Apartment massing</h3>
      <div className="grid2">
        <Num label="Floor to floor (m)" value={p.massing.floorToFloor} onChange={(v) => set('massing', { floorToFloor: v ?? 0 })} testid="ms-ftf" />
        <Num label="Efficiency (%)" value={Math.round(p.massing.efficiency * 1000) / 10} onChange={(v) => set('massing', { efficiency: (v ?? 0) / 100 })} testid="ms-eff" />
        <Num label={`Average unit (m\u00b2)`} value={p.massing.averageUnitArea} onChange={(v) => set('massing', { averageUnitArea: v ?? 0 })} testid="ms-unit" />
      </div>
      <p className="muted small">Zoning map inputs for the apartment zone. Leave blank when the map shows none.</p>
      <div className="grid2">
        <Num label="HT, height (m)" value={p.massing.overlayHeight} onChange={(v) => set('massing', { overlayHeight: v })} testid="ms-ht" />
        <Num label="ST, storeys" value={p.massing.overlayStoreys} step="1" onChange={(v) => set('massing', { overlayStoreys: v })} testid="ms-st" />
        <Num label="d, density (FSI)" value={p.massing.labelDensity} onChange={(v) => set('massing', { labelDensity: v })} testid="ms-d" />
        <Num label="u, units" value={p.massing.labelUnits} step="1" onChange={(v) => set('massing', { labelUnits: v })} testid="ms-u" />
      </div>

      <h3>Metric distances</h3>
      <div className="grid2">
        <Num label="Walk radius 1 (m)" value={p.metrics.walkshedRadii[0]} onChange={(v) => set('metrics', { walkshedRadii: [v ?? 0, p.metrics.walkshedRadii[1] ?? 0] })} testid="pr-r1" />
        <Num label="Walk radius 2 (m)" value={p.metrics.walkshedRadii[1]} onChange={(v) => set('metrics', { walkshedRadii: [p.metrics.walkshedRadii[0] ?? 0, v ?? 0] })} testid="pr-r2" />
        <Num label="Park radius (m)" value={p.metrics.parkRadius} onChange={(v) => set('metrics', { parkRadius: v ?? 0 })} testid="pr-park" />
      </div>
    </section>
  );
}
