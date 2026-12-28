import { planTypes } from '../docmodel.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compare, partialMeasure, standings, UNDECIDED, type Measures, type Objective } from '../../core/scenarios.ts';
import { basisNote, basisOf } from '../scenarios.ts';
import { measuresKnown, STREET_LENGTH, UNRESOLVED } from '../measures.ts';
import { createRunner } from '../runner.ts';
import { useStore } from '../store.ts';

const INVERT = new Set(['lots needing relief', 'lots needing action', 'deviations', UNDECIDED, UNRESOLVED, STREET_LENGTH]); // more is worse
const fmt = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('en-CA');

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
      const had = measuresKnown(sc);
      if (had) { setResults((p) => ({ ...p, [sc.id]: had })); return; }
      rs[i]!.run('scenario', { doc: sc.snapshot }, (r) => setResults((p) => ({ ...p, [sc.id]: r.result })), (e) => setResults((p) => ({ ...p, [sc.id]: e })));
    });
    return () => rs.forEach((r) => r.dispose());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const ready = chosen.length >= 2 && chosen.every((s) => typeof results[s.id] === 'object');
  const errors = chosen.map((s) => results[s.id]).filter((r): r is string => typeof r === 'string');
  const rows = ready ? compare(chosen.map((s) => results[s.id] as Measures)).filter((r) => r.measure !== 'units per ha') : [];
  // What the person wants of each measure. Plot picks none: which measures matter is theirs to say.
  const [goals, setGoals] = useState<Record<string, Objective['better']>>({});
  const wanted: Objective[] = rows.flatMap((r) => (goals[r.measure] ? [{ measure: r.measure, better: goals[r.measure]! }] : []));
  const bases = useMemo(() => chosen.map((s) => basisOf(s.snapshot)), [chosen]);
  const standing = ready && wanted.length ? standings(chosen.map((s) => results[s.id] as Measures), wanted, bases.map((b) => `${b.site}|${b.rules}`)) : [];
  const labels = new Map([['units', 'units on lots and in apartment blocks'], ['homes in total', 'units in total, with planned blocks'], ...(chosen[0] ? planTypes(chosen[0].snapshot) : []).map((t): [string, string] => [`units: ${t.id}`, `units: ${t.label ?? t.id}`])]);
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
          <thead><tr><th>Measure</th><th>Goal</th>{chosen.map((s, i) => { const note = basisNote(bases[i]!, bases[0]!); return <th key={s.id}>{s.name}{note && <div className="muted small" data-testid="compare-basis">{note}</div>}</th>; })}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.measure} data-testid="compare-row" data-measure={r.measure}>
                <td>{labels.get(r.measure) ?? r.measure}</td>
                <td><select value={goals[r.measure] ?? ''} aria-label={`Goal for ${labels.get(r.measure) ?? r.measure}`} data-testid="compare-goal"
                  onChange={(e) => setGoals((g) => { const { [r.measure]: _, ...rest } = g; return e.target.value ? { ...rest, [r.measure]: e.target.value as Objective['better'] } : rest; })}>
                  <option value="">None</option><option value="more">More</option><option value="less">Less</option>
                </select></td>
                {r.values.map((v, i) => {
                  const d = r.deltas[i] ?? null;
                  if (v === null) return <td key={i} className="muted">Not known</td>;
                  const dir = d === null || Math.abs(d) < 1e-9 ? '' : (d > 0) !== INVERT.has(r.measure) ? 'up' : 'down';
                  return (
                    <td key={i}>
                      {fmt(v)}{partialMeasure(r.measure, results[chosen[i]!.id] as Measures) ? ' +' : ''}
                      {i > 0 && d !== null && <div className={`delta ${dir}`} data-delta={d} data-testid="compare-delta">{d > 0 ? '+' : ''}{fmt(d)}</div>}
                    </td>
                  );
                })}
              </tr>
            ))}
            {standing.length > 0 && (
              <tr data-testid="compare-standing">
                <td colSpan={2}>Against the goals</td>
                {standing.map((s, i) => <td key={i}>{s.unknown.length ? `Not compared: ${s.unknown.map((k) => labels.get(k) ?? k).join(', ')} not known` : s.beatenBy.length ? `Beaten by ${s.beatenBy.map((j) => chosen[j]!.name).join(', ')}` : bases.some((b, j) => j !== i && b.site === bases[i]!.site && b.rules === bases[i]!.rules && !standing[j]!.unknown.length) ? 'Not beaten' : 'Nothing to compare with'}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      )}
      {ready && (
        <p className="muted small">Set a goal for the measures that matter to you. A scenario is beaten when another is at least as good on every goal and better on one. Scenarios on a different site or under different rules are not compared this way, nor is one with a value not known. A plus sign means more homes are still to be decided.</p>
      )}
    </section>
  );
}
