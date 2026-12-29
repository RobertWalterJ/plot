import { useEffect, useMemo, useRef, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { gapFacts } from '../gapFacts.ts';
import type { LocalFigures, LocalOption, LocalPlan, LocalRefusal } from '../localRedesign.ts';
import { inOrder, LEAST, worse } from '../localRedesign.ts';
import { createRunner } from '../runner.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** Tries worked out side by side: a responsiveness setting. */
const SIDE_BY_SIDE = 3;
type Runner = ReturnType<typeof createRunner>;
interface State { of: unknown; plan: LocalPlan | null; got: LocalOption[]; refused: LocalRefusal[]; left: number; failed?: string }
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const ROWS: [string, (f: LocalFigures) => string][] = [
  ['Undecided, this piece (m\u00b2)', (f) => n0(f.gap)], ['Undecided, whole area (m\u00b2)', (f) => n0(f.undecided)], ['Lots', (f) => n0(f.lots)], ['Homes on lots', (f) => n0(f.homes)], ['Street length (m)', (f) => n0(f.length)], ['Street land (m\u00b2)', (f) => n0(f.street)],
  ['Lots short of a rule', (f) => n0(f.relief)], ['Lots no house plan fits', (f) => n0(f.poor)],
];

const STATE: Record<string, string> = { fixed: 'fixed', preferred: 'preferred', open: 'can move', unknown: 'to be settled', kept: 'kept' };
/** Why the land has no lot, with the measurements behind it (SPEC 26.3). */
export function GapDiagnosis({ piece }: { piece: number }) {
  const planned = useStore((s) => s.doc.planned), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric);
  const f = useMemo(() => (roads && fabric ? gapFacts({ planned }, { roads, fabric }, piece) : null), [planned, roads, fabric, piece]);
  if (!f) return null;
  return (
    <div data-testid="gap-facts">
      <p className="small" data-testid="gap-cause">{f.cause}</p>
      <dl className="facts">
        <dt>Widest</dt><dd>{n0(f.across)} m</dd><dt>On a street</dt><dd>{f.street < 1 ? 'None' : `${n0(f.street)} m`}</dd>
        {f.far !== null && <><dt>Farthest from a street</dt><dd>{n0(f.far)} m</dd></>}
      </dl>
      {f.beside.length > 0 && <p className="small" data-testid="gap-beside">Beside it: {f.beside.slice(0, 4).map((b) => (b.state ? `${b.name.toLowerCase()} (${STATE[b.state]})` : b.name.toLowerCase())).join(', ')}.</p>}
    </div>
  );
}

/** Other ways to lay out the land round one gap, to look at on the plan and take up or leave (SPEC 26.4). */
export function LocalRedesign({ piece }: { piece: number }) {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric), stale = useStore((s) => !!s.sub.fabricStale);
  const [state, setState] = useState<State | null>(null), [open, setOpen] = useState<string | null>(null), runners = useRef<Runner[]>([]), run = useRef(0);
  const stop = () => { run.current++; for (const r of runners.current) r.dispose(); runners.current = []; };
  useEffect(() => () => { stop(); useUi.setState({ redesign: null }); }, []);
  // A plan that has changed since makes every figure here out of date.
  useEffect(() => { stop(); setState(null); setOpen(null); useUi.setState({ redesign: null }); }, [doc, fabric, piece]);
  if (!roads || !fabric || polygonArea(fabric.remnants[piece]?.polygon ?? { outer: [], holes: [] }) < LEAST) return null;
  const start = () => {
    stop();
    const turn = run.current, live = () => run.current === turn, body = { doc, roads, fabric, piece }, first = createRunner();
    runners.current = [first]; setState({ of: fabric, plan: null, got: [], refused: [], left: 1 });
    first.run('local-tries', body, ({ result: plan }) => {
      if (!live()) return;
      setState({ of: fabric, plan, got: [], refused: plan.refused, left: plan.tries.length });
      let next = 0;
      const more = (r: Runner): void => {
        const t = plan.tries[next++]; if (!t || !live()) return;
        const done = (add: Partial<Pick<State, 'got' | 'refused'>>) => { if (!live()) return; setState((s) => s && { ...s, got: [...s.got, ...(add.got ?? [])], refused: [...s.refused, ...(add.refused ?? [])], left: s.left - 1 }); more(r); };
        r.run('local-try', { ...body, try: t }, ({ result }) => done('why' in result ? { refused: [result] } : { got: [result] }), (e) => done({ refused: [{ title: t.title, why: `It could not be laid out. ${e}` }] }));
      };
      runners.current = [first, ...Array.from({ length: SIDE_BY_SIDE - 1 }, () => createRunner())];
      runners.current.forEach(more);
    }, (e) => live() && setState({ of: fabric, plan: null, got: [], refused: [], left: 0, failed: e }));
  };
  const look = (o: LocalOption | null) => { setOpen(o?.title ?? null); useUi.setState({ redesign: o ? o.show : null }); if (o) useStore.getState().frameTo(o.show.flatMap((s) => s.ring)); };
  if (!state) return <div className="row"><button onClick={start} disabled={stale} data-testid="redesign-start">Show other layouts</button><span className="muted small">For this area only. Nothing changes until you pick one.</span></div>;
  const list = inOrder(state.got);
  return (
    <div data-testid="redesign" data-left={state.left}>
      <h3>Other layouts for this area</h3>
      {state.left > 0 && <p className="muted small" role="status">{state.plan ? `Laying out ${state.left} more.` : 'Looking at the area.'} <button className="link" onClick={() => { stop(); setState({ ...state, left: 0 }); }}>Stop</button></p>}
      {state.failed && <p className="small" role="alert">{state.failed}</p>}
      <ul className="list ledger">
        {list.map((o) => (
          <li key={o.title} data-testid="redesign-option">
            <span>{o.title}</span><span className="acts"><button aria-pressed={open === o.title} onClick={() => look(open === o.title ? null : o)} data-testid="redesign-look">{open === o.title ? 'Hide' : 'Look'}</button></span>
            <span className="sub muted small">{o.change}{worse(o) > 0 ? ` ${worse(o) === 1 ? '1 more lot needs' : `${worse(o)} more lots need`} attention.` : ''}</span>
            {open === o.title && (
              <span className="sub" style={{ gridColumn: '1 / -1' }}>
                <table className="req" style={{ width: '100%' }} data-testid="redesign-table"><thead><tr><th /><th>Now</th><th>With it</th></tr></thead><tbody>{ROWS.map(([label, read]) => <tr key={label}><td>{label}</td><td>{read(o.now)}</td><td>{read(o.then)}</td></tr>)}</tbody></table>
                <p className="muted small">Over {n0(o.over)} m{'\u00b2'}, the blocks this change reaches. This land then keeps the mix of homes shown. The whole plan is laid out again once you use it, and the other blocks share the rest of the site mix again, so lots elsewhere can change too.</p>
                <button className="primary" onClick={() => { useUi.setState({ redesign: null }); const st = useStore.getState(); st.run(o.title, o.patch, `redesign:${o.title}`); st.select({}); }} data-testid="redesign-use">Use this layout</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {state.left === 0 && !list.length && !state.failed && <p className="small" data-testid="redesign-none">None of the layouts tried here uses this land better. It may still have one: draw a street, move a block, or leave it undecided.</p>}
      {state.refused.length > 0 && <details className="small"><summary>Tried and not offered ({state.refused.length})</summary><ul className="bare small" data-testid="redesign-refused">{state.refused.map((r, i) => <li key={i}>{r.title}: {r.why}</li>)}</ul></details>}
    </div>
  );
}
