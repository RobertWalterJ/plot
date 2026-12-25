import { centreName, centreReasons, oneMore, planCentres } from '../centres.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** Neighbourhood centres: where Plot would put them, how many homes walk to each, and what decides it. */
export function CentresPanel() {
  const doc = useStore((s) => s.doc), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), stale = useStore((s) => !!s.sub.fabricStale);
  const walk = useUi((s) => s.showWalkArea), set = useStore.getState().setCentres;
  if (!doc.streets.length) return null;
  const c = stale ? null : planCentres(doc, roads, fabric), mine = c?.centres.filter((x) => !x.block).map((x) => x.at) ?? [];
  return (
    <section className="panel" aria-label="Centres" data-testid="centres-panel">
      <h2>Centres</h2>
      <label className="check"><input type="checkbox" checked={doc.centres.on} onChange={(e) => set({ on: e.target.checked })} data-testid="centres-on" /> Show neighbourhood centres</label>
      {doc.centres.on && !c && <p className="muted small">Centres appear once the lots are laid out.</p>}
      {c && (
        <>
          {c.centres.length > 0 && (
            <>
              <p className="small" data-testid="centres-share" data-share={c.share.toFixed(3)}>{`${Math.round(c.share * 100)}% of homes are within a ${c.walk} m walk of a centre or square (goal ${Math.round(c.goal * 100)}%), and ${Math.round(c.shopShare * 100)}% of a centre with shops.`}</p>
              <ul className="list" data-testid="centres-list">
                {c.centres.map((x, i) => (
                  <li key={`${x.at.x},${x.at.y}`} data-shops={x.floor > 0 ? '1' : '0'}>
                    <span><strong>{centreName(c, i)}</strong>{`: ${n0(x.homes)} homes within the walk${x.floor > 0 ? `, ${n0(x.floor)} m\u00b2 of shops` : ''}${x.busy ? ', on a main street' : ''}`}</span>
                    {x.block ? <span className="muted small">Shops block</span> : <button className="link small" onClick={() => set({ own: mine.filter((p) => p !== x.at) })} aria-label={`Remove ${centreName(c, i)} ${i + 1}`}>Remove</button>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <ul className="review" data-testid="centres-why">{centreReasons(c).map((r) => <li key={r.id} data-reason={r.id}>{r.text}</li>)}</ul>
          {c.centres.length > 0 && <label className="check"><input type="checkbox" checked={walk} onChange={(e) => useUi.setState({ showWalkArea: e.target.checked })} data-testid="centres-walk" /> Show the {c.walk} m walk</label>}
          <div className="row">
            <button onClick={() => { const p = oneMore(c); if (p) set({ own: [...mine, p] }); }} data-testid="centres-add">Add a centre</button>
            {doc.centres.own && <button className="link" onClick={() => set({ own: null })} data-testid="centres-propose">Let Plot choose</button>}
          </div>
          <details className="quiet">
            <summary>Goal and shops</summary>
            <p className="muted small">The goal is a target to compare with. Plot never adds shops to reach it.</p>
            <div className="grid2">
              <label className="field"><span>Goal, homes within the walk (%)</span><input type="number" min={1} max={100} value={doc.centres.goal ?? ''} placeholder={String(Math.round(c.goal * 100))} onChange={(e) => { const v = Number(e.target.value); set({ goal: v > 0 ? Math.min(100, v) : null }); }} data-testid="centres-goal" /></label>
              <label className="field"><span>Centres with shops</span><input type="number" min={0} max={50} step={1} value={doc.centres.shops ?? ''} placeholder={String(c.centres.filter((x) => x.floor > 0).length)} onChange={(e) => set({ shops: e.target.value === '' ? null : Math.max(0, Math.min(50, Math.round(Number(e.target.value)))) })} data-testid="centres-shops" /></label>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
