import { planTypes } from '../docmodel.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compare, partialMeasure, standings, UNDECIDED, type Measures, type Objective } from '../../core/scenarios.ts';
import { basisNote, basisOf, type SavedScenario } from '../scenarios.ts';
import { HELD, IDLE, measuresKnown, NO_HOUSE, NO_PLAN, notesKnown, rememberMeasures, STREET_LENGTH, UNPLANNED, UNRESOLVED } from '../measures.ts';
import { createRunner } from '../runner.ts';
import { AIMS, alternative, outcomeOf, waitingOn, whyAlike } from '../alternatives.ts';
import { layoutCurrent } from '../exportAction.ts';
import { useStore } from '../store.ts';
import { VersionChanges } from './VersionChanges.tsx';

const INVERT = new Set(['lots needing relief', 'lots needing action', 'deviations', UNDECIDED, UNRESOLVED, HELD, UNPLANNED, IDLE, NO_HOUSE, NO_PLAN, STREET_LENGTH]); // more is worse
const fmt = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('en-CA');

/** Plans that each follow one aim, with the streets and everything fixed as they are. */
function Alternatives() {
  const doc = useStore((s) => s.doc), [open, setOpen] = useState(false), [on, setOn] = useState<string[]>([]);
  const all = useMemo(() => (open ? AIMS.map((a) => alternative(doc, a.id)) : []), [open, doc]);
  return (
    <details className="quiet" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="alternatives">
      <summary>Make alternatives</summary>
      <p className="muted small">Streets, fixed blocks and hand edits stay in each. Choose up to {MOST}.</p>
      {all.map((x) => { const a = x.aim, not = 'not' in x ? x.not : null; return (
        <label key={a.id} className="check aim" title={a.costs}><input type="checkbox" disabled={!!not || (!on.includes(a.id) && on.length >= MOST)} checked={on.includes(a.id) && !not} onChange={(e) => setOn(e.target.checked ? [...on, a.id] : on.filter((i) => i !== a.id))} data-testid={`aim-${a.id}`} />
          <span><b>{a.name}</b><br /><span className="muted small">{not ?? `${a.favours} ${a.costs}`}</span></span></label>); })}
      <button className="primary" disabled={!on.length} onClick={() => { useStore.getState().makeAlternatives(on); setOn([]); setOpen(false); }} data-testid="alternatives-make">Make and compare</button>
    </details>
  );
}
/** When a version was saved, from which one, why, and the sheet settings it holds. */
function VersionNote({ of: s, from }: { of: SavedScenario; from: string | undefined }) {
  const now = useStore((x) => x.exportSettings), st = useStore.getState, other = !!s.exports && JSON.stringify(s.exports) !== JSON.stringify(now);
  return (
    <details className="small" style={{ flexBasis: '100%' }} data-testid="version-about"><summary>{new Date(s.savedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })}{from ? `, from ${from}` : ''}</summary>
      <textarea defaultValue={s.note ?? ''} placeholder="Why this version was kept" aria-label={`Note for ${s.name}`} rows={2} onBlur={(e) => { if (e.target.value.trim() !== (s.note ?? '')) st().noteScenario(s.id, e.target.value); }} data-testid="version-note" />
      <p className="muted small">{s.plan ? 'Holds its finished layout, and opens as it was saved.' : 'Saved without a finished layout, so opening it lays it out.'}</p>
      {other && <button onClick={() => st().setExportSettings(s.exports!)} data-testid="version-sheets">Use its sheet and title block settings</button>}
    </details>
  );
}
/** Alternatives laid out at once: each has a processor of its own. */
const MOST = 3;

export function ScenarioPanel() {
  const scenarios = useStore((s) => s.scenarios);
  const ids = useStore((s) => s.compareIds);
  const st = useStore.getState;
  const [name, setName] = useState('');
  // Saved once the plan on screen is the one for the last change, so the version holds the finished plan.
  const save = () => { const called = name; setName(''); void layoutCurrent().then(() => st().saveScenario(called)); };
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
      rs[i]!.run('scenario', { doc: sc.snapshot }, (r) => { rememberMeasures(sc, r.result, r.notes); setResults((p) => ({ ...p, [sc.id]: r.result })); }, (e) => setResults((p) => ({ ...p, [sc.id]: e })));
    });
    return () => rs.forEach((r) => r.dispose());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const ready = chosen.length >= 2 && chosen.every((s) => typeof results[s.id] === 'object');
  const errors = chosen.map((s) => results[s.id]).filter((r): r is string => typeof r === 'string');
  const rows = ready ? compare(chosen.map((s) => results[s.id] as Measures)).filter((r) => r.measure !== 'units per ha') : [];
  // What the person wants of each measure. Plot picks none: which measures matter is theirs to say.
  // Measures that are the same in every plan say nothing about the choice, so they wait behind a button. One with a goal stays.
  const [every, setEvery] = useState(false);
  const goals = useStore((s) => s.goals), doc = useStore((s) => s.doc);
  const wanted: Objective[] = rows.flatMap((r) => (goals[r.measure] ? [{ measure: r.measure, better: goals[r.measure]! }] : []));
  const bases = useMemo(() => chosen.map((s) => basisOf(s.snapshot)), [chosen]);
  const standing = ready && wanted.length ? standings(chosen.map((s) => results[s.id] as Measures), wanted, bases.map((b) => `${b.site}|${b.rules}`)) : [];
  const others = useMemo(() => chosen.map((s) => waitingOn(s.snapshot)), [chosen]);
  // Two plans that come out the same say so, and why, once each.
  const alike = useMemo(() => (ready ? chosen.flatMap((s, i) => { for (const o of chosen.slice(0, i)) { const t = whyAlike({ doc: o.snapshot, m: results[o.id] as Measures, name: o.name }, { doc: s.snapshot, m: results[s.id] as Measures, name: s.name, notes: notesKnown(s), ...(s.changes ? { changes: s.changes } : {}) }); if (t) return [t]; } return []; }) : []), [ready, chosen, results]);
  // An alternative is judged beside the plan it was made from: the one with no aim that keeps the same streets.
  const outcome = (s: (typeof chosen)[number]) => { const from = chosen.find((o) => !o.aim && JSON.stringify(o.snapshot.streets) === JSON.stringify(s.snapshot.streets)); return s.aim && from ? outcomeOf(s.aim, results[from.id] as Measures, results[s.id] as Measures) : null; };
  const labels = new Map([['units', 'units on lots and in apartment blocks'], ['homes in total', 'units in total, with planned blocks'], ...(chosen[0] ? planTypes(chosen[0].snapshot) : []).map((t): [string, string] => [`units: ${t.id}`, `units: ${t.label ?? t.id}`])]);
  const even = (r: (typeof rows)[number]) => !goals[r.measure] && r.values.every((v) => v === r.values[0]), same = rows.filter(even).length;
  const toggle = (id: string) => st().setCompare(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  return (
    <section className="panel" aria-label="Versions" data-testid="scenario-panel">
      <h2>Versions</h2>
      {doc.mode === 'subdivision' && doc.streets.length > 0 && <Alternatives />}
      <div className="row">
        <input value={name} placeholder="Version name" onChange={(e) => setName(e.target.value)} aria-label="Version name" data-testid="scenario-name"
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }} style={{ flex: 1, minWidth: 0 }} />
        <button onClick={save} data-testid="scenario-save">Save current</button>
      </div>
      {scenarios.length === 0 && <p className="muted small">Save the plan as a version, change something, and save again to compare.</p>}
      <ul className="list scenarios" data-testid="scenario-list">
        {scenarios.map((s) => (
          <li key={s.id} data-testid="scenario-item">
            <label className="check"><input type="checkbox" checked={ids.includes(s.id)} onChange={() => toggle(s.id)} aria-label={`Compare ${s.name}`} data-testid="scenario-compare" /></label>
            <input defaultValue={s.name} key={s.name} aria-label="Rename version" style={{ flex: 1, minWidth: 0 }}
              onBlur={(e) => { if (e.target.value !== s.name) st().renameScenario(s.id, e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
            <button onClick={() => st().loadScenario(s.id)} data-testid="scenario-load">Load</button>
            <button onClick={() => st().duplicateScenario(s.id)}>Copy</button>
            <button onClick={() => st().deleteScenario(s.id)} aria-label={`Delete ${s.name}`}>Delete</button>
            <VersionNote of={s} from={scenarios.find((x) => x.id === s.from)?.name} />
          </li>
        ))}
      </ul>
      {chosen.length >= 2 && !ready && errors.length === 0 && <p className="muted" data-testid="compare-progress">Laying out {chosen.filter((s) => !results[s.id]).length} of {chosen.length}...</p>}
      {errors.map((e, i) => <p key={i} className="note error">{e}</p>)}
      {ready && chosen.some((s) => s.changes?.length) && <ul className="bare small" data-testid="compare-changes">{chosen.filter((s) => s.changes?.length).map((s) => <li key={s.id}><b>{s.name}.</b> {s.changes!.join(' ')} {(() => { const o = outcome(s); return o && <strong data-testid="compare-outcome" data-met={o.met === null ? '' : o.met ? 1 : 0}>{o.said}</strong>; })()}</li>)}</ul>}
      {alike.map((t) => <p key={t} className="note small" data-testid="compare-alike">{t}</p>)}
      {ready && (
        <table className="req compare" data-testid="compare-table">
          <thead><tr><th>Measure</th><th>Goal</th>{chosen.map((s, i) => { const note = basisNote(bases[i]!, bases[0]!); return <th key={s.id}>{s.name}{note && <div className="muted small" data-testid="compare-basis">{note}</div>}</th>; })}</tr></thead>
          <tbody>
            {rows.filter((r) => every || !even(r)).map((r) => (
              <tr key={r.measure} data-testid="compare-row" data-measure={r.measure}>
                <td>{labels.get(r.measure) ?? r.measure}</td>
                <td><select value={goals[r.measure] ?? ''} aria-label={`Goal for ${labels.get(r.measure) ?? r.measure}`} data-testid="compare-goal"
                  onChange={(e) => st().setGoal(r.measure, (e.target.value || null) as Objective['better'] | null)}>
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
            {others.some((o) => o.length > 0) && <tr data-testid="compare-waiting"><td colSpan={2}>Waiting on others</td>{others.map((o, i) => <td key={i} className="small">{o.length ? o.join('. ') : 'Nothing'}</td>)}</tr>}
            {standing.length > 0 && (
              <tr data-testid="compare-standing">
                <td colSpan={2}>Against the goals</td>
                {standing.map((s, i) => <td key={i}>{s.unknown.length ? `Not compared: ${s.unknown.map((k) => labels.get(k) ?? k).join(', ')} not known` : s.beatenBy.length ? `Beaten by ${s.beatenBy.map((j) => chosen[j]!.name).join(', ')}` : bases.some((b, j) => j !== i && b.site === bases[i]!.site && b.rules === bases[i]!.rules && !standing[j]!.unknown.length) ? 'Not beaten' : 'Nothing to compare with'}</td>)}
              </tr>
            )}
          </tbody>
        </table>
      )}
      {chosen.length >= 2 && <VersionChanges of={chosen} />}
      {ready && same > 0 && <button className="link" onClick={() => setEvery(!every)} data-testid="compare-same">{every ? 'Hide' : 'Show'} the {same} that are the same in each</button>}
      {ready && (
        <p className="muted small">Set a goal for the measures that matter to you. A version is beaten when another is at least as good on every goal and better on one. Versions on a different site or under different rules are not compared this way, nor is one with a value not known. A plus sign means more homes are still to be decided.</p>
      )}
    </section>
  );
}
