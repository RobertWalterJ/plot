import { useStore } from '../store.ts';
import { LimitBar } from './LimitBar.tsx';

const fmt = (n: number | undefined) => (n === undefined ? '' : Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));

export function StatsPanel() {
  const gen = useStore((s) => s.gen);
  const idx = useStore((s) => s.optionIndex);
  const setIdx = useStore((s) => s.setOptionIndex);
  const hasSite = useStore((s) => s.doc.boundary.length >= 3);

  const options = gen.result?.options ?? [];
  const L = options[idx];

  return (
    <section className="panel stats" aria-label="Statistics">
      <h2>Parking layout</h2>
      {!hasSite && <p className="muted">Draw or load a site to see a layout.</p>}
      {gen.status === 'running' && <p className="muted" data-testid="gen-status">Laying out parking...</p>}
      {gen.status === 'error' && <p className="note error">{gen.error}</p>}
      {hasSite && gen.status === 'done' && options.length === 0 && <p className="muted" data-testid="no-layout">Plot found no layout for this site with these settings.</p>}

      {options.length > 1 && (
        <div className="row switch">
          <button onClick={() => setIdx((idx - 1 + options.length) % options.length)} aria-label="Previous option">{'\u2039'}</button>
          <span data-testid="option-label">Option {idx + 1} of {options.length}</span>
          <button onClick={() => setIdx((idx + 1) % options.length)} aria-label="Next option">{'\u203a'}</button>
        </div>
      )}

      {L && (
        <>
          <dl className="facts">
            <dt>Stalls</dt><dd data-testid="stall-count-full">{L.metrics.stalls}</dd>
            <dt>Standard</dt><dd>{L.metrics.standard}</dd>
            <dt>Accessible Type A</dt><dd>{L.metrics.accessibleA}</dd>
            <dt>Accessible Type B</dt><dd>{L.metrics.accessibleB}</dd>
            <dt>Landscape</dt><dd>{L.metrics.landscapePercent.toFixed(1)}%</dd>
            <dt>Aisle per stall</dt><dd>{L.metrics.aislePerStall.toFixed(1)} m{'\u00b2'}</dd>
            <dt>Stall angle</dt><dd>{L.stallAngle === 0 ? 'Parallel' : `${L.stallAngle}\u00b0`}</dd>
            <dt>Bay direction</dt><dd>{L.orientation.toFixed(1)}{'\u00b0'}</dd>
            <dt>Time</dt><dd>{Math.round(gen.result?.elapsedMs ?? 0)} ms</dd>
          </dl>

          {L.metrics.table.length > 0 && (
            <div data-testid="req-table">
              <h3>Against the rules</h3>
              {L.metrics.table.map((m, i) => (
                m.required === undefined
                  ? <dl className="facts" key={i}><dt>{m.label}</dt><dd>{fmt(m.provided)} {m.unit}</dd></dl>
                  : <LimitBar key={i} label={m.label} value={m.provided} limit={m.required} unit={m.unit} ok={m.ok} note={m.clause} />
              ))}
            </div>
          )}

          {L.violations.length > 0 && (
            <>
              <h3>Violations</h3>
              <ul className="list bad-list">
                {L.violations.map((v, i) => (
                  <li key={i}>
                    <div>{v.title}</div>
                    <div className="muted small">{v.citation.document} {v.citation.clause}: needs {fmt(v.required)}, has {fmt(v.provided)} ({fmt(v.delta)})</div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {L.notes.length > 0 && (
            <>
              <h3>Notes</h3>
              <ul className="list">{L.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
