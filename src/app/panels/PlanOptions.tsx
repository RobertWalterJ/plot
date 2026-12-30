import { useEffect, useRef, useState } from 'react';
import { against, departs, FIRM_LABEL } from '../programmeFit.ts';
import { closeCall, goesAgainst, HOMES_AGAIN, planOrder, promising, STREET_TRIES, type PlanFigures, type PlanOption, type PlanRefusal, type PlanTry, type QuickLook } from '../planOptions.ts';
import { createRunner } from '../runner.ts';
import { levelsOf, useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** Arrangements worked out side by side: a responsiveness setting. */
const SIDE_BY_SIDE = 3;
type Runner = ReturnType<typeof createRunner>;
interface State { stage: 'reading' | 'laying' | 'done'; left: number; read: number; got: PlanOption[]; refused: PlanRefusal[]; failed?: string }
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toFixed(1);
/** The five readings of a plan first, each on its own line, then what it costs and gives. */
const ROWS: [string, (f: PlanFigures) => string][] = [
  ['Lots short of a rule', (f) => n0(f.short)], ['Lots no house plan fits', (f) => n0(f.noHouse)], ['In deep lots you chose (m\u00b2)', (f) => n0(f.deepByChoice)], ['In lots, past the depth of a lot (m\u00b2)', (f) => n0(f.idle)], ['Undecided land (m\u00b2)', (f) => n0(f.undecided)],
  ['Lots', (f) => n0(f.lots)], ['Homes', (f) => n0(f.homes)], ['Street land (m\u00b2)', (f) => n0(f.street)], ['Street length (m)', (f) => n0(f.streetLength)], ['Street blocks', (f) => n0(f.blocks)], ['Homes with a garage on a public rear lane', (f) => n0(f.laneHomes)], ['Homes with a garage on a lane of the block itself', (f) => n0(f.ownLaneHomes)], ['Driveways on main streets', (f) => n0(f.driveways)], ['Walkways', (f) => n0(f.walkways)], ['Largest difference from the housing mix (points)', (f) => n1(f.mixGap)],
];

/** Other streets for the whole site, or the homes shared out again, each laid out in full before it is offered (SPEC 26.18). */
export function PlanOptions({ homes = false }: { homes?: boolean }) {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric), ready = useStore((s) => s.sub.fabricStatus === 'done' && !s.sub.fabricStale);
  const [state, setState] = useState<State | null>(null), [open, setOpen] = useState<string | null>(null), runners = useRef<Runner[]>([]), run = useRef(0), looking = useRef(false);
  const stop = () => { run.current++; for (const r of runners.current) r.dispose(); runners.current = []; };
  const look = (o: PlanOption | null) => { setOpen(o?.id ?? null); looking.current = !!o; useUi.setState({ redesign: o ? o.show : null }); if (o) useStore.getState().frameTo(o.show.flatMap((s) => s.ring)); };
  useEffect(() => () => { stop(); if (looking.current) useUi.setState({ redesign: null }); }, []);
  // A plan that has changed since makes every figure here out of date.
  useEffect(() => { stop(); setState(null); setOpen(null); if (looking.current) { looking.current = false; useUi.setState({ redesign: null }); } }, [doc, fabric]);
  if (!roads || !fabric || !doc.streets.length || (!homes && !doc.accessPoints.length)) return null;
  const start = () => {
    stop(); const turn = run.current, live = () => run.current === turn, crew = (runners.current = Array.from({ length: homes ? 1 : SIDE_BY_SIDE }, () => createRunner())), levels = levelsOf(useStore.getState());
    const full = (list: readonly QuickLook[], read: number, swing?: number) => {
      let next = 0; setState({ stage: list.length ? 'laying' : 'done', left: list.length, read, got: [], refused: [] });
      const more = (r: Runner): void => {
        const q = list[next++]; if (!q || !live()) return;
        const done = (got: PlanOption[], refused: PlanRefusal[]) => { if (!live()) return; setState((s) => s && { ...s, got: [...s.got, ...got], refused: [...s.refused, ...refused], left: s.left - 1, stage: s.left > 1 ? 'laying' : 'done' }); more(r); };
        r.run('plan-full', { doc, roads, fabric, try: q.try, patch: q.patch, ...(swing === undefined ? {} : { look: { waste: q.waste, swing } }) }, ({ result }) => ('why' in result ? done([], [result]) : done([result], [])), (e) => done([], [{ title: q.try.title, why: `It could not be laid out. ${e}` }]));
      };
      crew.forEach(more);
    };
    if (homes) { crew[0]!.run('plan-quick', { doc, try: HOMES_AGAIN }, ({ result }) => { if (live()) full(result ? [result] : [], 1); }, (e) => live() && setState({ stage: 'done', left: 0, read: 0, got: [], refused: [], failed: e })); setState({ stage: 'reading', left: 1, read: 0, got: [], refused: [] }); return; }
    const asks: (PlanTry | null)[] = [null, ...STREET_TRIES], looks: (QuickLook | null)[] = asks.map(() => null); let next = 0, left = asks.length;
    setState({ stage: 'reading', left, read: 0, got: [], refused: [] });
    const more = (r: Runner): void => {
      const i = next++; if (i >= asks.length || !live()) return;
      const done = (q: QuickLook | null) => { if (!live()) return; looks[i] = q; left--; if (!left) { const now = looks[0]; full(now ? promising(now, looks.slice(1).flatMap((x) => x ?? [])) : [], asks.length - 1, now?.swing ?? 0); return; } setState((s) => s && { ...s, left }); more(r); };
      r.run('plan-quick', { doc, try: asks[i]!, ...levels }, ({ result }) => done(result), () => done(null));
    };
    crew.forEach(more);
  };
  const what = homes ? 'Share the homes out again' : 'Compare street layouts';
  if (!state) return <div className="row"><button onClick={start} disabled={!ready} data-testid={homes ? 'homes-start' : 'plans-start'}>{what}</button><span className="muted small">{homes ? 'Streets and blocks stay.' : `Sets the streets out ${STREET_TRIES.length} ways and lays out the best.`} Nothing changes until you pick one.</span></div>;
  const list = planOrder(state.got);
  return (
    <div data-testid={homes ? 'homes-options' : 'plan-options'} data-left={state.left} data-stage={state.stage}>
      <h3>{homes ? 'Homes shared out again' : 'Other street layouts'}</h3>
      {state.stage !== 'done' && <p className="muted small" role="status">{state.stage === 'reading' ? `Reading ${state.left} more.` : `Laying out ${state.left} more in full.`} <button className="link" onClick={() => { stop(); setState({ ...state, left: 0, stage: 'done' }); }}>Stop</button></p>}
      {state.failed && <p className="small" role="alert">{state.failed}</p>}
      <ul className="list ledger">
        {list.map((o) => (
          <li key={o.id} data-testid="plan-option">
            <span>{o.title}</span><span className="acts"><button aria-pressed={open === o.id} onClick={() => look(open === o.id ? null : o)} data-testid="plan-look">{open === o.id ? 'Hide' : 'Look'}</button></span>
            <span className="sub muted small">{o.change} Leaves {n0(o.then.idle + o.then.undecided)} m{'\u00b2'} without a use, where the plan now leaves {n0(o.now.idle + o.now.undecided)} m{'\u00b2'}.{o.undoes.length ? ` Undoes ${o.undoes.length === 1 ? '1 thing' : `${o.undoes.length} things`} you decided.` : ''}{against(o.fit).length ? ` Goes against a requirement: ${against(o.fit).map((f) => f.what.toLowerCase()).join('; ')}.` : ''}{departs(o.fit).length ? ` Moves away from a preference: ${departs(o.fit).map((f) => f.what.toLowerCase()).join('; ')}.` : ''}</span>
            {open === o.id && (
              <span className="sub" style={{ gridColumn: '1 / -1' }}>
                <table className="req" style={{ width: '100%' }} data-testid="plan-table"><thead><tr><th /><th>Now</th><th>With it</th></tr></thead><tbody>{ROWS.filter(([, read]) => read(o.now) !== '0' || read(o.then) !== '0').map(([label, read]) => <tr key={label}><td>{label}</td><td>{read(o.now)}</td><td>{read(o.then)}</td></tr>)}</tbody></table>
                <p className="small" data-testid="plan-same">{o.same === o.of ? 'Every lot stays as it is.' : `${n0(o.same)} of the ${n0(o.of)} lots now stay as they are.`} What you fixed stays.</p>
                {!homes && closeCall(o) && <p className="small" data-testid="plan-close">A close call. With a corner of the site 1 mm away, the land without a use moves by up to {n0(o.swing)} m{'\u00b2'} on the same streets, which is as much as this gains.</p>}
                {o.undoes.length > 0 && <ul className="bare small" data-testid="plan-undoes">{o.undoes.map((u, i) => <li key={i}>Undoes: {u}</li>)}</ul>}
                {o.fit.length > 0 && <ul className="bare small" data-testid="plan-fit">{o.fit.map((f) => <li key={f.id} data-away={f.away || undefined}>{FIRM_LABEL[f.firm]}: {f.what}{f.said ? `. ${f.said}` : '.'}</li>)}</ul>}
                <button className="primary" onClick={() => { looking.current = false; useUi.setState({ redesign: null }); useStore.getState().takeUp(o.title, o.taken); useUi.getState().showToast('The plan is as shown. Undo brings the other one back.'); }} data-testid="plan-use">{goesAgainst(o) ? 'Set this aside and use it' : 'Use this plan'}</button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {state.stage === 'done' && !list.length && !state.failed && <p className="small" data-testid="plans-none">{homes ? 'Sharing the homes out again brings the mix no nearer to what you asked for.' : `None of the ${state.read} other layouts tried leaves less land without a use.`} The plan stays as it is.</p>}
      {state.refused.length > 0 && <details className="small"><summary>Laid out and not offered ({state.refused.length})</summary><ul className="bare small">{state.refused.map((r, i) => <li key={i}>{r.title}: {r.why}</li>)}</ul></details>}
    </div>
  );
}
