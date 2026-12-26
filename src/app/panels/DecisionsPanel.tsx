import { useMemo } from 'react';
import { BLOCK_LABELS } from '../brief.ts';
import { decisionsOf, plotAdded, type DecisionRow } from '../decisions.ts';
import { useStore } from '../store.ts';
import { DecisionNote, DecisionSelect } from './DecisionField.tsx';
import { More } from './More.tsx';

export function useDecisions(): DecisionRow[] {
  const doc = useStore((s) => s.doc);
  return useMemo(() => decisionsOf(doc), [doc.streets, doc.planned, doc.points, doc.openSpace, doc.accessPoints]);
}

const show = (r: DecisionRow) => {
  const s = useStore.getState();
  if (r.kind === 'street') s.select({ street: r.id });
  if (r.kind === 'block') { const i = s.sub.fabric?.remnants.findIndex((x) => x.planned === r.id) ?? -1; if (i >= 0) s.select({ remnant: i }); }
  const around = r.ring ?? r.line ?? [{ x: r.at.x - 60, y: r.at.y - 60 }, { x: r.at.x + 60, y: r.at.y + 60 }];
  s.frameTo([...around]);
};

/** What is settled and what is not: every street, block, location, reserved area and access point the person has decided on. Its marks are on the plan while it is open. */
export function DecisionsPanel() {
  const rows = useDecisions(), shown = rows.filter((r) => r.state !== 'open'), unknown = rows.filter((r) => r.state === 'unknown').length;
  const open = (k: DecisionRow['kind'], one: string, many: string) => { const n = rows.filter((r) => r.state === 'open' && r.kind === k).length; return n ? `${n} ${n === 1 ? one : many}` : ''; };
  const rest = [open('street', 'street', 'streets'), open('block', 'block', 'blocks')].filter(Boolean).join(' and ');
  const brief = useStore((s) => s.doc.brief), planned = useStore((s) => s.doc.planned), added = useMemo(() => plotAdded({ brief, planned }), [brief, planned]), offers = planned.filter((p) => p.offer), waiting = unknown + offers.length;
  if (!rows.length) return null;
  return (
    <More id="decisions" label={waiting ? `Decisions (${waiting} to settle)` : 'Decisions'}>
      <p className="muted small">What Plot must keep, what you would prefer, and what is still to be settled. Set it here, or on the card of a street or block. On the plan, a solid line is fixed, dashed is preferred, and dotted with a question mark is unknown.</p>
      {added.length > 0 && <h3>Added by Plot</h3>}
      {added.map((b) => (
        <div key={b.id} className="brief-item" data-testid="added-row">
          <div className="row">
            <span>{BLOCK_LABELS[b.use]}{b.count > 1 ? ` (${b.count})` : ''}</span>
            <span className="acts"><button onClick={() => useStore.getState().adoptBrief(b.id)} data-testid="added-keep">Keep</button><button onClick={() => useStore.getState().removeBrief(b.id)} data-testid="added-remove">Remove</button></span>
          </div>
        </div>
      ))}
      {offers.length > 0 && <h3>Suggested changes to fixed blocks</h3>}
      {offers.map((b) => { const r = rows.find((x) => x.id === b.id); return r && <div key={b.id} className="row"><button className="link" onClick={() => show(r)} data-testid="offer-open">{r.label}</button></div>; })}
      {(added.length > 0 || offers.length > 0) && shown.length > 0 && <h3>Your decisions</h3>}
      {shown.map((r) => (
        <div key={`${r.kind}-${r.id}`} className="brief-item" data-testid="decision-row" data-state={r.state}>
          <div className="row">
            <button className="link" onClick={() => show(r)}>{r.label}</button>
            <DecisionSelect kind={r.kind} id={r.id} state={r.state} label={`Decision for ${r.label}`} />
          </div>
          {(r.state === 'unknown' || r.why) && <DecisionNote kind={r.kind} id={r.id} state={r.state} why={r.why} />}
        </div>
      ))}
      {rest && <p className="muted small" data-testid="decisions-open">Open: {rest}. Plot may change them when it redraws the plan.</p>}
    </More>
  );
}

/** The unknowns, beside the checks: a plan is not finished while they wait. */
export function UnsettledNote() {
  const rows = useDecisions().filter((r) => r.state === 'unknown');
  if (!rows.length) return null;
  return (
    <section className="panel" aria-label="Still to settle" data-testid="unsettled">
      <h2>Still to settle</h2>
      <ul className="review">{rows.map((r) => <li key={`${r.kind}-${r.id}`}><button className="link" onClick={() => show(r)}>{r.label}</button>{r.why ? `: ${r.why}` : ''}</li>)}</ul>
    </section>
  );
}
