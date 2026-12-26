import { useEffect, useState } from 'react';
import { DECISION_CHOICES, DECISION_LABEL, type Decision, type DecisionKind } from '../decisions.ts';
import { useStore } from '../store.ts';

/** What each choice means the next time Plot draws the plan. */
export const decisionHint = (kind: DecisionKind, d: Decision): string => {
  if (d === 'unknown') return 'Waiting on information or a decision. It holds its place and stays on the Decisions list until you settle it.';
  if (d === 'open') return 'Plot may move, reshape or remove it when it redraws the plan.';
  if (d === 'fixed') return 'Keeps its place and shape when Plot redraws the plan.';
  if (kind === 'point') return 'Plot places the use on suitable land near here.';
  return kind === 'street' ? 'Stays when Plot redraws the plan. If something fixed is in its way, it comes off.' : 'Stays when Plot redraws the plan. If something fixed is in its way, Plot moves it as near as it can.';
};

/** The reason for a decision, or what an unknown one waits on. Saved when the person leaves the field. */
export function DecisionNote({ kind, id, state, why }: { kind: DecisionKind; id: string; state: Decision; why: string | undefined }) {
  const [text, setText] = useState(why ?? '');
  useEffect(() => setText(why ?? ''), [why]);
  const save = () => { if (text.trim() !== (why ?? '')) useStore.getState().decide(kind, id, { why: text.trim() }); };
  return <input type="text" className="decision-note" maxLength={200} value={text} aria-label={state === 'unknown' ? 'What is needed to settle it' : 'Reason'} placeholder={state === 'unknown' ? 'What is needed to settle it' : 'Reason (optional)'}
    onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} data-testid="decision-why" />;
}

export function DecisionSelect({ kind, id, state, label }: { kind: DecisionKind; id: string; state: Decision; label: string }) {
  return (
    <select aria-label={label} value={state} onChange={(e) => useStore.getState().decide(kind, id, { state: e.target.value as Decision })} data-testid="decision">
      {DECISION_CHOICES[kind].map((d) => <option key={d} value={d}>{DECISION_LABEL[d]}</option>)}
    </select>
  );
}

/** How settled a street or block is, on its card. */
export function DecisionField({ kind, id, state, why }: { kind: DecisionKind; id: string; state: Decision; why: string | undefined }) {
  return (
    <>
      <label className="field"><span>Decision</span><DecisionSelect kind={kind} id={id} state={state} label="Decision" /></label>
      <p className="muted small" data-testid="decision-hint">{decisionHint(kind, state)}</p>
      {state !== 'open' && <DecisionNote key={id} kind={kind} id={id} state={state} why={why} />}
    </>
  );
}
