import { planTypes } from '../docmodel.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compare, type Measures } from '../../core/scenarios.ts';
import { createRunner } from '../runner.ts';
import { useStore } from '../store.ts';

const INVERT = new Set(['lots needing relief', 'deviations']); // more is worse
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toString());

export function ScenarioPanel() {
  const scenarios = useStore((s) => s.scenarios);
  const ids = useStore((s) => s.compareIds);
  const st = useStore.getState;
  const [name, setName] = useState('');
  const chosen = useMemo(() => ids.map((id) => scenarios.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s), [ids, scenarios]);

  // Each chosen scenario is run in its own worker.
  const [results, setResults] = useState<Record<string, Measures | string>>({});
  const key = chosen.map((s) => `${s.id}@${s.savedAt}`).join('|');
  const runners = useRef<ReturnType<typeof createRunner>[]>([]);
  useEffect(() => {
    setResults({});
    const rs = chosen.map(() => createRunner());
    runners.current = rs;
    chosen.forEach((sc, i) => {
      rs[i]!.run('scenario', { doc: sc.snapshot }, (r) => setResults((p) => ({ ...p, [sc.id]: r.result })), (e) => setResults((p) => ({ ...p, [sc.id]: e })));
    });
    return () => rs.forEach((r) => r.dispose());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const ready = chosen.length >= 2 && chosen.every((s) => typeof results[s.id] === 'object');
  const errors = chosen.map((s) => results[s.id]).filter((r): r is string => typeof r === 'string');
  const rows = ready ? compare(chosen.map((s) => results[s.id] as Measures)) : [];
  const labels = new Map((chosen[0] ? planTypes(chosen[0].snapshot) : []).map((t) => [`units: ${t.id}`, `units: ${t.label ?? t.id}`]));
  const toggle = (id: string) => st().setCompare(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  return (
    <section className="panel" aria-label="Scenarios" data-testid="scenario-panel">
      <h2>Scenarios</h2>
      <div className="row">
        <input value={name} placeholder="Scenario name" onChange={(e) => setName(e.target.value)} aria-label="Scenario name" data-testid="scenario-name"
          onKeyDown={(e) => { if (e.key === 'Enter') { st().saveScenario(name); setName(''); } }} style={{ flex: 1, minWidth: 0 }} />
        <button onClick={() => { st().saveScenario(name); setName(''); }} data-testid="scenario-save">Save current</button>
      </div>
      {scenarios.length === 0 && <p className="muted small">Save the project as a scenario, change something, and save again to compare.</p>}
      <ul className="list" data-testid="scenario-list">
        {scenarios.map((s) => (
          <li key={s.id} data-testid="scenario-item">
            <label className="check"><input type="checkbox" checked={ids.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Compare ${s.name}`} data-testid="scenario-compare" /></label>
            <input defaultValue={s.name} key={s.name} aria-label="Rename scenario" style={{ flex: 1, minWidth: 0 }}
              onBlur={(e) => { if (e.target.value !== s.name) st().renameScenario(s.id, e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            <button onClick={() => st().loadScenario(s.id)} data-testid="scenario-load">Load</button>
            <button onClick={() => st().duplicateScenario(s.id)}>Copy</button>
            <button onClick={() => st().deleteScenario(s.id)} aria-label={`Delete ${s.name}`}>Delete</button>
          </li>
        ))}
      </ul>
      {chosen.length >= 2 && !ready && errors.length === 0 && <p className="muted">Comparing...</p>}
      {errors.map((e, i) => <p key={i} className="note error">{e}</p>)}
      {ready && (
        <table className="req compare" data-testid="compare-table">
          <thead><tr><th>Measure</th>{chosen.map((s) => <th key={s.id}>{s.name}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.measure} data-testid="compare-row" data-measure={r.measure}>
                <td>{labels.get(r.measure) ?? r.measure}</td>
                {r.values.map((v, i) => {
                  const d = r.deltas[i]!;
                  const dir = Math.abs(d) < 1e-9 ? '' : (d > 0) !== INVERT.has(r.measure) ? 'up' : 'down';
                  return (
                    <td key={i}>
                      {fmt(v)}
                      {i > 0 && <div className={`delta ${dir}`} data-delta={d} data-testid="compare-delta">{d > 0 ? '+' : ''}{fmt(d)}</div>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
