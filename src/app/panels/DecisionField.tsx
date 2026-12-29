import { useEffect, useMemo, useState } from 'react';
import { polygon, polygonArea } from '../../geometry/index.ts';
import { besideChoices, DECISION_CHOICES, DECISION_LABEL, type Decision, type DecisionKind } from '../decisions.ts';
import { HOLD_LABEL, HOLDS, SHAPE_FREE } from '../decisionMarks.ts';
import { adaptable } from '../localRedesign.ts';
import { ROUND_WANTS } from '../../principles/programme.ts';
import { programmeOn, WANT_LABEL } from '../programmeRead.ts';
import { useStore } from '../store.ts';
import { LocalRedesign } from './LocalRedesign.tsx';

/** What each choice means the next time Plot draws the plan. */
export const decisionHint = (kind: DecisionKind, d: Decision): string => {
  if (d === 'unknown') return 'Waiting on information or a decision. It holds its place and stays on the Decisions list until you settle it.';
  if (d === 'open') return 'Plot may move, reshape or remove it when it redraws the plan.';
  if (d === 'fixed') return kind === 'block' ? 'Plot keeps what is fixed when it redraws the plan.' : 'Keeps its place and shape when Plot redraws the plan.';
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

/** What is fixed about a fixed block: its exact outline unless the person says otherwise (SPEC 6.10). */
function HoldField({ id }: { id: string }) {
  const doc = useStore((s) => s.doc), b = doc.planned.find((p) => p.id === id), set = useStore.getState().holdBlock, [each, setEach] = useState(false);
  if (!b) return null;
  const parts = b.hold, free = parts?.length === SHAPE_FREE.length && SHAPE_FREE.every((h) => parts.includes(h)), how = !parts ? 'shape' : b.whole ? 'whole' : free && !each && !b.beside ? 'adapts' : 'parts', near = how === 'parts' ? besideChoices(doc, id) : [];
  const choose = (v: string) => { setEach(v === 'parts'); set(id, { whole: v === 'whole', hold: v === 'shape' ? null : v === 'parts' ? ['place', 'size', 'use', 'program'] : SHAPE_FREE, ...(v === 'parts' ? {} : { beside: null }) }); };
  return (
    <>
      <label className="field"><span>What is fixed</span>
        <select value={how} onChange={(e) => choose(e.target.value)} data-testid="hold">
          <option value="shape">Exact shape and location</option>
          <option value="adapts">Location and use. The shape may adapt</option>
          <option value="whole">Location and use. It fills the street block</option>
          <option value="parts">Only what I choose</option>
        </select>
      </label>
      {how === 'adapts' || how === 'whole' ? <p className="muted small">{how === 'whole' ? 'Its edges are the streets round it. Other layouts of the block show it filled in, with its new area.' : 'Its edges may follow the streets and lots beside it. Plot shows the area before and after.'}</p> : parts ? (
        <>
          {HOLDS.map((h) => <label key={h} className="check"><input type="checkbox" checked={parts.includes(h)} onChange={(e) => set(id, { hold: e.target.checked ? [...parts, h] : parts.filter((x) => x !== h) })} data-testid={`hold-${h}`} /> {HOLD_LABEL[h]}</label>)}
          {(near.length > 0 || b.beside) && (
            <label className="field"><span>Beside</span>
              <select value={b.beside ?? ''} onChange={(e) => set(id, { beside: e.target.value || null })} data-testid="hold-beside">
                <option value="">Anything</option>
                {near.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
            </label>
          )}
          <p className="muted small">Plot may change the shape{parts.includes('place') ? '' : ' and move the block'}. If it cannot keep to what is fixed, it says so.</p>
        </>
      ) : <p className="muted small">Plot never changes it. Where another shape would work better, Plot suggests one and you decide.</p>}
    </>
  );
}

/** What the person wants round a fixed block, and whether the plan has it. */
function RoundField({ id }: { id: string }) {
  const doc = useStore((s) => s.doc), sub = useStore((s) => s.sub), b = doc.planned.find((p) => p.id === id), st = useStore.getState;
  const got = useMemo(() => (sub.roads && sub.fabric && !sub.fabricStale ? programmeOn(doc, sub.roads, sub.fabric).find((x) => x.id === id)?.wants ?? [] : null), [doc, sub.roads, sub.fabric, sub.fabricStale, id]);
  if (!b) return null;
  const own = b.round ?? [], alike = doc.planned.filter((p) => p !== b && p.use === b.use && p.keep), short = got?.some((w) => !w.met);
  return (
    <details className="quiet" open={own.length > 0} data-testid="round">
      <summary>Around this block</summary>
      {ROUND_WANTS.map((w) => { const r = got?.find((x) => x.want === w); return (
        <div key={w}>
          <label className="check"><input type="checkbox" checked={own.includes(w)} onChange={(e) => st().wantRound(id, e.target.checked ? [...own, w] : own.filter((x) => x !== w))} data-testid={`round-${w}`} /> {WANT_LABEL[w]}</label>
          {r && <p className="muted small" data-testid={`round-${w}-now`} data-met={r.met ? 1 : 0}><strong>{r.met ? 'Yes.' : 'Not on this plan.'}</strong> {r.said}</p>}
        </div>
      ); })}
      <div className="row">
        {short && <button onClick={() => st().setLayoutStyle(doc.principles.layout.style)} title="Draws the streets again. Fixed streets and blocks stay." data-testid="round-redraw">Redraw streets to suit</button>}
        {own.length > 0 && alike.some((p) => JSON.stringify(p.round ?? []) !== JSON.stringify(own)) && <button onClick={() => st().wantRound(id, own, true)} data-testid="round-all">Use for all {alike.length + 1} blocks of this use</button>}
      </div>
    </details>
  );
}

/** A change of shape Plot suggests for a fixed block, for the person to accept or not. */
function OfferField({ id }: { id: string }) {
  const b = useStore((s) => s.doc.planned.find((p) => p.id === id)), answer = useStore.getState().answerOffer;
  if (!b?.offer) return null;
  const area = (r: typeof b.ring) => `${Math.round(polygonArea(polygon([...r]))).toLocaleString('en-CA')} m\u00b2`;
  // A change that costs something the plan has now is not put first.
  const accept = <button key="accept" onClick={() => answer(id, true)} data-testid="offer-accept">Accept and redraw</button>, keep = <button key="keep" onClick={() => answer(id, false)} data-testid="offer-keep">Keep it as it is</button>;
  return (
    <div className="brief-item" data-testid="offer">
      <p className="small"><strong>Plot suggests a change to this block.</strong> {b.offer.cost && <strong data-testid="offer-cost">It has a cost: {b.offer.cost} </strong>}{b.offer.why} {area(b.ring) === area(b.offer.ring) ? 'Its area stays the same.' : `The area would go from ${area(b.ring)} to ${area(b.offer.ring)}.`}</p>
      <div className="row">{b.offer.cost ? [keep, accept] : [accept, keep]}</div>
    </div>
  );
}

/** Land beside a fixed block that no lot could be cut from, which the block could take in. */
function TakeInField({ id }: { id: string }) {
  const x = useStore((s) => s.sub.fabric?.takeIn?.find((t) => t.planned === id)), adapts = useStore((s) => { const b = s.doc.planned.find((p) => p.id === id); return !!b?.hold; });
  if (!x) return null;
  return (
    <div className="brief-item" data-testid="take-in">
      <p className="small"><strong>{Math.round(x.area).toLocaleString('en-CA')} m² beside this block holds no lot.</strong> {adapts ? 'More than rounding is yours to decide, so Plot left the land out.' : 'The shape is fixed, so Plot left the land out.'} The block could take it in.</p>
      <div className="row"><button onClick={() => useStore.getState().reshapeBlock(id, x.ring)} data-testid="take-in-accept">Add it to the block</button></div>
    </div>
  );
}

/** A block whose shape may adapt: how far the plan's outline is from the one drawn, and other layouts of its street block (SPEC 26.11). */
function AdaptField({ id }: { id: string }) {
  const b = useStore((s) => s.doc.planned.find((p) => p.id === id)), own = useStore((s) => s.sub.fabric?.placed?.find((p) => p.id === id)?.polygon);
  if (!b?.keep || !adaptable(b) || !own) return null;
  const had = polygonArea(polygon([...b.ring])), has = polygonArea(own), n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
  return (
    <>
      {Math.abs(has - had) >= DRAWN_SAME && !own.holes.length && (
        <div className="brief-item" data-testid="adapted">
          <p className="small">Drawn at {n0(had)} m². On the plan it is {n0(has)} m², because {has > had ? 'it takes in land beside it that holds no lot' : 'the streets beside it take some of it'}. Schedules and drawings use the plan's figure.</p>
          <div className="row"><button onClick={() => useStore.getState().reshapeBlock(id, own.outer)} data-testid="adapted-keep">Keep this outline</button></div>
        </div>
      )}
      <LocalRedesign piece={id} />
    </>
  );
}
/** Areas nearer than this read as one (m2): a drawing tolerance. */
const DRAWN_SAME = 5;

/** How settled a street or block is, on its card. */
export function DecisionField({ kind, id, state, why }: { kind: DecisionKind; id: string; state: Decision; why: string | undefined }) {
  return (
    <>
      <label className="field"><span>Decision</span><DecisionSelect kind={kind} id={id} state={state} label="Decision" /></label>
      <p className="muted small" data-testid="decision-hint">{decisionHint(kind, state)}</p>
      {kind === 'block' && <OfferField id={id} />}
      {kind === 'block' && <TakeInField id={id} />}
      {kind === 'block' && state === 'fixed' && <HoldField id={id} />}
      {kind === 'block' && state === 'fixed' && <AdaptField id={id} />}
      {kind === 'block' && state === 'fixed' && <RoundField id={id} />}
      {state !== 'open' && <DecisionNote key={id} kind={kind} id={id} state={state} why={why} />}
    </>
  );
}
