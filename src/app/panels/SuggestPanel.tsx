import { useEffect, useMemo, useRef, useState } from 'react';
import { UNDECIDED, type Measures } from '../../core/scenarios.ts';
import type { GradingRun } from '../gradeRun.ts';
import { gradingRules } from '../gradeRun.ts';
import { IDLE, measuresOf, STREET_LENGTH, UNRESOLVED } from '../measures.ts';
import type { EdgeFinding } from '../blockEdge.ts';
import { createRunner } from '../runner.ts';
import { gradeLimit } from '../siteGround.ts';
import { levelsOf, useStore } from '../store.ts';
import { suggestionsFor, type Suggestion } from '../suggestions.ts';
import { useUi } from '../uiStore.ts';
import { safeRules } from '../why.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const SHOWN: readonly [string, string][] = [['lots', 'Lots'], ['homes in total', 'Homes in total'], [UNRESOLVED, 'Unresolved land (m\u00b2)'], [IDLE, 'In lots, past the depth wanted (m\u00b2)'], [UNDECIDED, 'Blocks to decide'], [STREET_LENGTH, 'Street length (m)'], ['lots needing relief', 'Lots needing relief']];

/** What the plan would be with a suggestion taken up, worked out in the background before the person decides. */
function Effect({ s }: { s: Suggestion }) {
  const doc = useStore((x) => x.doc), roads = useStore((x) => x.sub.roads), fabric = useStore((x) => x.sub.fabric), runner = useRef<ReturnType<typeof createRunner> | null>(null);
  const [got, setGot] = useState<{ of: string; m: Measures | string } | null>(null), [busy, setBusy] = useState(false), of = JSON.stringify([s.key, s.choice?.value]);
  useEffect(() => () => runner.current?.dispose(), []);
  const run = () => { runner.current ??= createRunner(); setBusy(true); runner.current.run('scenario', { doc: { ...doc, ...s.patch }, redrawn: true }, (r) => { setGot({ of, m: r.result }); setBusy(false); }, (e) => { setGot({ of, m: e }); setBusy(false); }); };
  const was = useMemo(() => (roads && fabric && got ? measuresOf(doc, roads, fabric) : null), [doc, roads, fabric, got]);
  if (!got || got.of !== of || !was) return <button onClick={run} disabled={busy} data-testid="suggest-effect">{busy ? 'Laying it out...' : 'Try it first'}</button>;
  if (typeof got.m === 'string') return <p className="note error">{got.m}</p>;
  const m = got.m;
  return (
    <table className="req" data-testid="suggest-effect-table"><thead><tr><th /><th>Now</th><th>With it</th></tr></thead>
      <tbody>{SHOWN.filter(([k]) => was[k] !== undefined || m[k] !== undefined).map(([k, label]) => <tr key={k}><td>{label}</td><td>{was[k] === undefined ? 'Not known' : n0(was[k]!)}</td><td>{m[k] === undefined ? 'Not known' : n0(m[k]!)}</td></tr>)}</tbody></table>
  );
}

const Lines = ({ title, list }: { title: string; list: readonly string[] }) => (list.length ? <><h4>{title}</h4><ul className="bare small">{list.map((t) => <li key={t}>{t}</li>)}</ul></> : null);

/** Changes the checks suggest to the plan, each for the person to take up, alter or turn down (SPEC 24.4). */
export function SuggestPanel() {
  const doc = useStore((s) => s.doc), sub = useStore((s) => s.sub), terrain = useStore((s) => s.terrain), grade = useStore((s) => s.grade), [picks, setPicks] = useState<Record<string, string | number>>({}), [open, setOpen] = useState<string | null>(null);
  const ready = doc.mode === 'subdivision' && sub.roads && sub.fabric && sub.fabricStatus === 'done' && !sub.fabricStale;
  // Land beside fixed blocks takes longer to try, so it is worked out behind the page and joins the list when it is ready.
  const beside = useRef<ReturnType<typeof createRunner> | null>(null), [edges, setEdges] = useState<{ of: unknown; list: EdgeFinding[] } | null>(null);
  const wanted = ready && doc.planned.some((p) => p.keep) ? sub.fabric! : null;
  useEffect(() => {
    if (!wanted || !sub.roads) return;
    const { roads } = sub, t = setTimeout(() => { beside.current ??= createRunner(); beside.current.run('beside', { doc, roads, fabric: wanted }, (r) => setEdges({ of: wanted, list: r.result }), () => setEdges({ of: wanted, list: [] })); }, 400);
    return () => { clearTimeout(t); beside.current?.cancel(); };
  }, [wanted]);
  useEffect(() => () => beside.current?.dispose(), []);
  const got = useMemo(() => {
    if (!ready) return null;
    try {
      const run = grade.stale ? undefined : (grade.run as GradingRun | undefined)?.result, rules = safeRules(() => gradingRules(doc.grading.standardIds));
      return suggestionsFor({ doc, roads: sub.roads!, fabric: sub.fabric!, ground: levelsOf({ doc, terrain }).levels, grading: run, gradeStandard: gradeLimit(rules, doc.streets[0]?.roadClass ?? '').standard, picks, ...(edges && edges.of === sub.fabric ? { edges: edges.list } : {}) });
    } catch { /* No road standards load: the checks above say so. */ return null; }
  }, [ready, doc, sub.roads, sub.fabric, terrain, grade.run, grade.stale, picks, edges]);
  const trying = !!wanted && edges?.of !== wanted;
  const show = (s: Suggestion | null) => useUi.setState({ places: s ? s.show : [] });
  useEffect(() => { const s = got?.open.find((x) => x.key === open); show(s ?? null); }, [got, open]);
  useEffect(() => () => show(null), []);
  if (!got || (!trying && !got.open.length && !got.refused.length && !got.results.length && !got.enough.length)) return null;
  const st = useStore.getState;
  return (
    <section className="panel" aria-label="Suggested changes" data-testid="suggestions">
      <h2>Suggested changes ({got.open.length})</h2>
      {got.enough.map((t) => <p key={t} className="muted small" data-testid="suggestions-enough">{t}</p>)}
      {trying && <p className="muted small" data-testid="suggestions-trying">Trying lots beside the fixed blocks...</p>}
      <ul className="list ledger">
        {got.open.map((s) => (
          <li key={s.key} data-testid="suggestion" data-kind={s.kind}>
            <span>{s.title}</span>
            <span className="acts"><button aria-expanded={open === s.key} onClick={() => { const next = open === s.key ? null : s.key; setOpen(next); if (next) st().frameTo([...s.at]); }} data-testid="suggestion-open">{open === s.key ? 'Close' : 'Look'}</button></span>
            <span className="sub muted small">{s.problem}</span>
            {open === s.key && (
              <div className="sub" data-testid="suggestion-detail">
                <p data-testid="suggestion-change">{s.change ?? 'Plot found no change worth proposing.'}</p>
                {s.choice?.kind === 'pick' && <label className="field"><span>{s.choice.label}</span><select value={s.choice.value} onChange={(e) => setPicks({ ...picks, [s.key]: e.target.value })} data-testid="suggestion-pick">{s.choice.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
                {s.choice?.kind === 'number' && <label className="field"><span>{s.choice.label} ({s.choice.unit})</span><input type="number" min={s.choice.min} step={s.choice.step} value={s.choice.value} onChange={(e) => setPicks({ ...picks, [s.key]: Math.max(0, Number(e.target.value) || 0) })} data-testid="suggestion-number" /></label>}
                <Lines title="Decisions it touches" list={s.affects} />
                <Lines title="What to expect" list={s.expect} />
                <details className="quiet"><summary>What this rests on</summary><Lines title="Evidence" list={s.evidence} /><Lines title="Assumed" list={s.assumes} /><Lines title="Not known" list={s.unsure} /></details>
                {s.patch && <Effect s={s} />}
                <div className="row">
                  {s.patch && <button className="primary" onClick={() => { setOpen(null); st().answerSuggestion(s, 'taken'); }} data-testid="suggestion-take">Accept</button>}
                  <button onClick={() => { setOpen(null); st().answerSuggestion(s, 'refused'); }} data-testid="suggestion-refuse">Turn down</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {got.results.length > 0 && <><h3>Accepted</h3><ul className="list ledger">{got.results.map(({ answer: a, now }) => <li key={a.key} data-testid="suggestion-result"><span>{a.what}</span><span className="acts"><button onClick={() => st().clearAnswer(a.key)}>Clear</button></span><span className="sub muted small">{a.was.label}: {n0(a.was.value)} {a.was.unit} before, {now > 0 ? `${n0(now)} ${a.was.unit} now` : 'none now'}.</span></li>)}</ul></>}
      {got.refused.length > 0 && <details className="quiet"><summary data-testid="suggestions-refused">Turned down ({got.refused.length})</summary><ul className="list ledger">{got.refused.map((s) => <li key={s.key}><span>{s.title}</span><span className="acts"><button onClick={() => st().clearAnswer(s.key)}>Look again</button></span></li>)}</ul></details>}
    </section>
  );
}
