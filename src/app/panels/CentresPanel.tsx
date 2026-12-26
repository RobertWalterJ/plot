import { centreHolds, centreName, centreReasons, planCentres } from '../centres.ts';
import { plansNeighbourhood, volumeLimit } from '../neighbourhood.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The site as a neighbourhood: its centre, what stands there, and how homes and streets are arranged around it. */
export function CentresPanel() {
  const doc = useStore((s) => s.doc), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), stale = useStore((s) => !!s.sub.fabricStale);
  const walk = useUi((s) => s.showWalkArea), st = useStore.getState, set = st().setCentres;
  if (!doc.streets.length) return null;
  const on = plansNeighbourhood(doc), c = stale ? null : planCentres(doc, roads, fabric), auto = doc.brief.some((b) => b.auto && !b.starred);
  // The blocks and streets follow this setting the next time they are drawn.
  const due = on !== auto && (auto || !doc.brief.length), trips = stale ? 0 : fabric?.traffic?.access.reduce((s, a) => s + a.volume, 0) ?? 0;
  return (
    <section className="panel" aria-label="Neighbourhood" data-testid="centres-panel">
      <h2>Neighbourhood</h2>
      <label className="check"><input type="checkbox" checked={on} onChange={(e) => set({ plan: e.target.checked ? 'on' : 'off', ...(e.target.checked ? { skip: [] } : {}) })} data-testid="centres-on" /> Plan a centre, parks and a stormwater pond</label>
      {due && (
        <div className="row">
          <button onClick={() => st().setLayoutStyle(doc.principles.layout.style)} data-testid="centres-redraw">{on ? 'Add them and redraw streets' : 'Redraw streets without them'}</button>
        </div>
      )}
      {c && (
        <>
          {c.centres.length > 0 && (
            <>
              <ul className="list" data-testid="centres-list">
                {c.centres.map((x) => <li key={`${x.at.x},${x.at.y}`} data-kind={x.kind}><span><strong>{centreName(x)}</strong>{`: ${centreHolds(x)}`}</span></li>)}
              </ul>
              <p className="small" data-testid="centres-share" data-share={c.share.toFixed(3)}>{`${Math.round(c.share * 100)}% of homes are within a ${c.walk} m walk of ${c.centres.length > 1 ? 'a' : 'the'} centre (goal ${Math.round(c.goal * 100)}%).`}</p>
            </>
          )}
          <ul className="review" data-testid="centres-why">{centreReasons(c).map((r) => <li key={r.id} data-reason={r.id}>{r.text}</li>)}</ul>
          {trips > 0 && <p className="small" data-testid="centres-traffic">{`The plan makes about ${n0(trips / 100) === '0' ? '100' : n0(Math.round(trips / 100) * 100)} vehicle trips a day at its ways in. Streets expected to carry over ${n0(volumeLimit('local').value)} a day are drawn at the widest class.`}</p>}
          {c.centres.length > 0 && <label className="check"><input type="checkbox" checked={walk} onChange={(e) => useUi.setState({ showWalkArea: e.target.checked })} data-testid="centres-walk" /> Show the {c.walk} m walk</label>}
          {c.centres.length > 0 && (doc.centres.at
            ? <div className="row"><button onClick={() => st().freeCentre()} data-testid="centres-auto">Let Plot place the centre</button></div>
            : <p className="muted small">Drag the star on the plan to move the centre. The streets, blocks and lots are drawn again round it.</p>)}
          <details className="quiet">
            <summary>Goal and number of centres</summary>
            <p className="muted small">The goal is a target to compare with. Plot never adds shops to reach it.</p>
            <div className="grid2">
              <label className="field"><span>Goal, homes within the walk (%)</span><input type="number" min={1} max={100} value={doc.centres.goal ?? ''} placeholder={String(Math.round(c.goal * 100))} onChange={(e) => { const v = Number(e.target.value); set({ goal: v > 0 ? Math.min(100, v) : null }); }} data-testid="centres-goal" /></label>
              <label className="field"><span>Mixed-use centres, next time streets are drawn</span><input type="number" min={0} max={50} step={1} value={doc.centres.centres ?? ''} placeholder={String(c.centres.filter((x) => x.kind !== 'park').length)} onChange={(e) => set({ centres: e.target.value === '' ? null : Math.max(0, Math.min(50, Math.round(Number(e.target.value)))) })} data-testid="centres-shops" /></label>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
