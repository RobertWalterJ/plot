import { Fragment, useMemo } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { areaByProgram } from '../../core/zones.ts';
import { TYPOLOGY_COLOURS, STATUS_COLOURS } from '../drawSub.ts';
import { useStore } from '../store.ts';
import { PROGRAM_LABELS } from './ZonePanel.tsx';

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`;
const pct = (n: number) => `${n.toFixed(1)}%`;

export function SubStatsPanel() {
  const doc = useStore((s) => s.doc);
  const sub = useStore((s) => s.sub);
  const lotColour = useStore((s) => s.lotColour);
  const setLotColour = useStore((s) => s.setLotColour);
  const { roads, fabric } = sub;
  const byProgram = useMemo(() => areaByProgram(doc.zones), [doc.zones]);
  const label = (id: string) => doc.lotMix.typologies.find((t) => t.id === id)?.label ?? id;
  const notes = [...(roads?.notes ?? []), ...(fabric?.notes ?? []), ...(fabric?.parking.flatMap((p) => p.notes.map((n) => `${p.name}: ${n}`)) ?? [])];
  const violations = [...(roads?.violations ?? []), ...(fabric?.violations ?? [])];

  return (
    <section className="panel stats" aria-label="Statistics" data-stale={sub.fabricStale || sub.status === 'running' ? '1' : '0'}>
      <h2>Subdivision</h2>
      <div className="row" role="group" aria-label="Colour lots by">
        <span className="muted">Colour lots by</span>
        <button aria-pressed={lotColour === 'typology'} className={lotColour === 'typology' ? 'on' : ''} onClick={() => setLotColour('typology')} data-testid="colour-typology">Typology</button>
        <button aria-pressed={lotColour === 'status'} className={lotColour === 'status' ? 'on' : ''} onClick={() => setLotColour('status')} data-testid="colour-status">Status</button>
      </div>
      {lotColour === 'status' && (
        <p className="muted small"><span className="swatch" style={{ background: STATUS_COLOURS.pass }} /> Passes <span className="swatch" style={{ background: STATUS_COLOURS.relief }} /> Relief needed</p>
      )}

      {sub.status === 'running' && <p className="muted" data-testid="gen-status">Working...</p>}
      {sub.error && <p className="note error">{sub.error}</p>}
      {!roads && sub.status !== 'running' && <p className="muted">Load a site to see statistics.</p>}

      {roads && (
        <dl className="facts">
          <dt>Site area</dt><dd data-testid="stat-site-area">{ha(roads.metrics.siteArea)}</dd>
          <dt>Road area</dt><dd data-testid="stat-road-area">{ha(roads.metrics.roadArea)} ({pct(roads.metrics.roadPercent)})</dd>
          <dt>Block area</dt><dd data-testid="stat-block-area">{ha(roads.metrics.blockArea)} in {roads.metrics.blocks} blocks</dd>
          <dt>Street length</dt><dd>{Math.round(roads.metrics.roadLength)} m</dd>
          {Object.entries(byProgram).filter(([k]) => k !== 'road_network').map(([k, a]) => (<Fragment key={k}><dt>{PROGRAM_LABELS[k] ?? k}</dt><dd>{ha(a)}</dd></Fragment>))}
        </dl>
      )}

      {sub.fabricStatus === 'running' && <p className="muted">Laying out lots...</p>}
      {fabric && fabric.lots.length > 0 && (
        <>
          <dl className="facts">
            <dt>Lots</dt><dd data-testid="stat-lots">{fabric.metrics.lots}</dd>
            <dt>Units</dt><dd data-testid="stat-units">{fabric.metrics.units}</dd>
            <dt>Net density</dt><dd data-testid="stat-density">{fabric.metrics.unitsPerHa.toFixed(1)} units/ha</dd>
            {roads && <><dt>Gross density</dt><dd>{(fabric.metrics.units / (roads.metrics.siteArea / 10000)).toFixed(1)} units/ha</dd></>}
            <dt>Lots needing relief</dt><dd>{fabric.metrics.relief}</dd>
          </dl>
          <h3>Mix: achieved against target</h3>
          <table className="req" data-testid="mix-table">
            <thead><tr><th>Typology</th><th>Lots</th><th>Units</th><th>Target</th><th>Achieved</th><th>Gap</th></tr></thead>
            <tbody>
              {fabric.mix.map((m, i) => (
                <tr key={m.typology} data-testid="mix-row">
                  <td><span className="swatch" style={{ background: TYPOLOGY_COLOURS[i % TYPOLOGY_COLOURS.length] }} /> {label(m.typology)}</td>
                  <td>{m.lots}</td><td>{m.units}</td>
                  <td>{pct(m.target)}</td><td>{pct(m.achieved)}</td>
                  <td>{(m.achieved - m.target >= 0 ? '+' : '') + (m.achieved - m.target).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p data-testid="mix-gap" data-value={fabric.maxMixGap.toFixed(2)}>Largest gap: {fabric.maxMixGap.toFixed(1)} points {fabric.maxMixGap <= 5 ? '(within 5)' : '(over 5)'}</p>
        </>
      )}
      {fabric && fabric.remnants.length > 0 && (
        <>
          <h3>Remnants ({fabric.remnants.length})</h3>
          <ul className="list" data-testid="remnants">
            {fabric.remnants.map((r, i) => <li key={i}>{Math.round(polygonArea(r.polygon))} m{'\u00b2'}: {r.reason}</li>)}
          </ul>
        </>
      )}
      {fabric && fabric.parking.length > 0 && (
        <>
          <h3>Parking blocks</h3>
          <dl className="facts">
            {fabric.parking.map((p) => (<Fragment key={p.blockId}><dt>{p.name}</dt><dd data-testid="block-stalls">{p.layout ? `${p.layout.metrics.stalls} stalls` : 'No layout'}</dd></Fragment>))}
            <dt>Total stalls</dt><dd data-testid="stall-total">{fabric.stalls}</dd>
          </dl>
        </>
      )}

      {violations.length > 0 && (
        <>
          <h3>Violations ({violations.length})</h3>
          <ul className="list bad-list">
            {violations.slice(0, 20).map((v, i) => (
              <li key={i}>
                <div>{v.title}</div>
                <div className="muted small">{v.citation.document} {v.citation.clause}: needs {v.required}, has {Math.round(v.provided * 100) / 100} ({Math.round(v.delta * 100) / 100})</div>
              </li>
            ))}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <>
          <h3>Notes</h3>
          <ul className="list notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </>
      )}
    </section>
  );
}
