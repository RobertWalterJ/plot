import { useEffect, useMemo, useRef, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { gapFacts } from '../gapFacts.ts';
import type { LocalFigures, LocalOption, LocalPlan, LocalRefusal } from '../localRedesign.ts';
import { complete, inOrder, LEAST, unused, worse, type Trigger } from '../localRedesign.ts';
import { createRunner } from '../runner.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** Tries worked out side by side: a responsiveness setting. */
const SIDE_BY_SIDE = 3;
/** Layouts listed before the rest are asked for. */
const FIRST = 5;
type Runner = ReturnType<typeof createRunner>;
interface State { of: unknown; plan: LocalPlan | null; got: LocalOption[]; refused: LocalRefusal[]; left: number; failed?: string }
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
const ROWS: [string, (f: LocalFigures) => string][] = [
  ['Undecided land (m\u00b2)', (f) => n0(f.undecided)], ['In lots, past the depth of a lot (m\u00b2)', (f) => n0(f.deep)],
  ['Lots', (f) => n0(f.lots)], ['Meet the rules, and a house plan fits', (f) => n0(f.sound)], ['Short of a rule', (f) => n0(f.relief)], ['No house plan found yet', (f) => n0(f.poor)],
  ['Homes on lots', (f) => n0(f.homes - f.developmentHomes)], ['Homes the development block fits', (f) => (f.development ? `${n0(f.developmentHomes)} (usual ${n0(f.developmentUsual)})` : '0')],
  ['Land in lots (m\u00b2)', (f) => n0(f.inLots)], ['Development block (m\u00b2)', (f) => n0(f.development)], ['Lanes and walkways (m\u00b2)', (f) => n0(f.lanes)], ['Driveways on main streets', (f) => n0(f.driveways)], ['New street land (m\u00b2)', (f) => n0(f.street)], ['Street length (m)', (f) => n0(f.length)],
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

/** Other ways to lay out the whole street block that land left over, or a lot that does not work, is in (SPEC 26.4, 26.5). */
export function LocalRedesign({ piece }: { piece: Trigger }) {
  const taking = useRef<Runner | null>(null), [busy, setBusy] = useState(false), planned = useStore((s) => s.doc.lotMix.typologies), named = (t: string) => planned.find((x) => x.id === t)?.label ?? t;
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric), stale = useStore((s) => !!s.sub.fabricStale);
  const [state, setState] = useState<State | null>(null), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null), runners = useRef<Runner[]>([]), run = useRef(0);
  const stop = () => { run.current++; for (const r of runners.current) r.dispose(); runners.current = []; };
  useEffect(() => () => { taking.current?.dispose(); stop(); useUi.setState({ redesign: null }); }, []);
  // A plan that has changed since makes every figure here out of date.
  useEffect(() => { stop(); setState(null); setOpen(null); useUi.setState({ redesign: null }); }, [doc, fabric, piece]);
  if (!roads || !fabric || (typeof piece === 'number' && polygonArea(fabric.remnants[piece]?.polygon ?? { outer: [], holes: [] }) < LEAST)) return null;
  // What is taken up is what was looked at. Only where the pieces do not make up the plan is it laid out again.
  const use = (o: LocalOption) => {
    setBusy(true); taking.current?.dispose(); const r = (taking.current = createRunner()), st = useStore.getState, off = () => { r.dispose(); useUi.setState({ redesign: null }); setBusy(false); };
    const again = () => { off(); st().run(o.title, o.patch, `redesign:${o.title}`); st().select({}); useUi.getState().showToast('The plan was laid out again with this change, so lots elsewhere can differ.'); };
    r.run('local-accept', { doc, roads, fabric, option: { patch: o.patch, land: o.land, laid: o.laid } }, ({ result }) => { if (!result) return again(); off(); st().takeUp(o.title, result); useUi.getState().showToast('This block is laid out as shown. Lots elsewhere have not changed.'); }, again);
  };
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
  if (!state) return <div className="row"><button onClick={start} disabled={stale} data-testid="redesign-start">Show other layouts</button><span className="muted small">For the whole street block. Nothing changes until you pick one.</span></div>;
  const list = inOrder(state.got);
  return (
    <div data-testid="redesign" data-left={state.left}>
      <h3>Other layouts for this block</h3>
      {state.plan && state.plan.reading.length > 0 && <details className="small"><summary>What the block's depth allows</summary>{state.plan.reading.map((t, i) => <p key={i} className="small" data-testid="redesign-reading">{t}</p>)}</details>}
      {state.left > 0 && <p className="muted small" role="status">{state.plan ? `Laying out ${state.left} more.` : 'Looking at the block.'} <button className="link" onClick={() => { stop(); setState({ ...state, left: 0 }); }}>Stop</button></p>}
      {state.failed && <p className="small" role="alert">{state.failed}</p>}
      <ul className="list ledger">
        {(all ? list : list.slice(0, FIRST)).map((o) => (
          <li key={o.title} data-testid="redesign-option">
            <span>{o.title}</span><span className="acts"><button aria-pressed={open === o.title} onClick={() => look(open === o.title ? null : o)} data-testid="redesign-look">{open === o.title ? 'Hide' : 'Look'}</button></span>
            <span className="sub muted small">{o.change} {complete(o) ? 'Uses the whole block.' : `Leaves ${n0(unused(o.then))} m\u00b2 without a use.`}{worse(o) > 0 ? ` ${worse(o) === 1 ? '1 more lot needs' : `${worse(o)} more lots need`} attention.` : ''}</span>
            {open === o.title && (
              <span className="sub" style={{ gridColumn: '1 / -1' }}>
                <table className="req" style={{ width: '100%' }} data-testid="redesign-table"><thead><tr><th /><th>Now</th><th>With it</th></tr></thead><tbody>{ROWS.filter(([, read]) => read(o.now) !== '0' || read(o.then) !== '0').map(([label, read]) => <tr key={label}><td>{label}</td><td>{read(o.now)}</td><td>{read(o.then)}</td></tr>)}</tbody></table>
                {o.mix.length > 0 && <p className="small" data-testid="redesign-mix">Lots here: {o.mix.map((m) => `${named(m.typology)} ${m.lots}`).join(', ')}. Now: {o.was.map((m) => `${named(m.typology)} ${m.lots}`).join(', ') || 'none'}.</p>}
                <p className="muted small">Over {n0(o.over)} m{'\u00b2'}. Lots elsewhere stay as they are, and the housing mix is not balanced again.</p>
                <button className="primary" disabled={busy} onClick={() => use(o)} data-testid="redesign-use">Use this layout</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!all && list.length > FIRST && <button className="link" onClick={() => setAll(true)} data-testid="redesign-more">Show {list.length - FIRST} more</button>}
      {state.left === 0 && !list.length && !state.failed && <p className="small" data-testid="redesign-none">None of the layouts tried here uses this land better. It may still have one: draw a street, move a block, or leave it undecided.</p>}
      {state.refused.length > 0 && <details className="small"><summary>Tried and not offered ({state.refused.length})</summary><ul className="bare small" data-testid="redesign-refused">{state.refused.map((r, i) => <li key={i}>{r.title}: {r.why}</li>)}</ul></details>}
    </div>
  );
}
