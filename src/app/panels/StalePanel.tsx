import { useMemo } from 'react';
import { toLookAt, unkept } from '../acceptedDesigns.ts';
import { staleDecisions } from '../parcels.ts';
import { ENGINE } from '../finished.ts';
import { recalculatePlan } from '../projectActions.ts';
import { useStore } from '../store.ts';
import { unreadLines } from '../unread.ts';

/** Decisions made about a lot that has changed since (SPEC 24.2). Nothing is dropped until the person says so. */
export function StalePanel() {
  const f = useStore((s) => s.sub.fabric), busy = useStore((s) => !!s.sub.fabricStale || s.sub.fabricStatus !== 'done');
  const { parcels, acceptedLots, lotLineRoles, grading } = useStore((s) => s.doc);
  const list = useMemo(() => (f && !busy ? staleDecisions({ parcels, acceptedLots, lotLineRoles, grading }, f.lots) : []), [f, busy, parcels, acceptedLots, lotLineRoles, grading]);
  const whole = useStore((s) => s.doc), gone = useMemo(() => (f && !busy && whole.designs.length ? unkept(whole, f) : []), [f, busy, whole]);
  const look = useMemo(() => (f && !busy ? toLookAt(whole, f) : []), [f, busy, whole]);
  if (!list.length && !gone.length && !look.length) return null;
  const st = useStore.getState;
  return (
    <section className="panel" aria-label="Decisions to look at again" data-testid="stale-decisions">
      <h2>Decisions to look at again ({list.length + gone.length + look.length})</h2>
      <ul className="list ledger">
        {look.map(({ design: d, missed }) => (
          <li key={d.id} data-testid="design-rules">
            <span>Block layout: {d.title}</span>
            <span className="acts"><button onClick={() => st().frameTo(d.land.flatMap((r) => [...r]))}>Show</button><button onClick={() => st().keepDecision(`design:${d.id}`)} data-testid="design-keep">Keep it</button><button onClick={() => st().dropDecision(`design:${d.id}`)} data-testid="design-redo">Lay it out again</button></span>
            <span className="sub muted small">Chosen {d.date}. The rules or the types of home have changed since. It is shown as you chose it. {missed.length ? `Not met now: ${missed.map((m) => `${m.title.toLowerCase()} (${m.lots} ${m.lots === 1 ? 'lot' : 'lots'})`).join(', ')}.` : 'Its lots meet everything they met before.'}</span>
          </li>
        ))}
        {gone.map(({ design: d, why, back }) => (
          <li key={d.id} data-testid="stale-design">
            <span>Block layout: {d.title}</span>
            <span className="acts"><button onClick={() => st().frameTo(d.land.flatMap((r) => [...r]))} data-testid="stale-design-show">Show</button>{back && <button onClick={() => st().keepDecision(`design:${d.id}`)} data-testid="stale-design-back">Put it back</button>}<button onClick={() => st().dropDecision(`design:${d.id}`)} data-testid="stale-design-drop">Remove</button></span>
            <span className="sub muted small">Chosen {d.date}, with {d.lots} lots and {d.homes} homes. {why} Undo brings it back.</span>
          </li>
        ))}
        {list.map((s) => (
          <li key={s.key} data-testid="stale-decision" data-what={s.what}>
            <span>{s.title}</span>
            <span className="acts">
              {(s.ring || s.lot) && <button onClick={() => { const ring = s.ring ?? f!.lots.find((l) => l.id === s.lot)?.polygon.outer; if (ring) st().frameTo([...ring]); st().select(s.lot ? { lot: s.lot } : {}); }} data-testid="stale-show">Show</button>}
              {s.lot && s.what !== 'line' && <button onClick={() => st().keepDecision(s.key)} data-testid="stale-keep">{s.what === 'accepted' ? 'Accept again' : 'Keep level'}</button>}
              <button onClick={() => st().dropDecision(s.key)} data-testid="stale-drop">Remove</button>
            </span>
            <span className="sub muted small">{s.why}{s.inUse ? ' The level is still used.' : ' It is not in use.'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What came with the project that the person should know: a plan laid out by another version of Plot, and what could not be used. */
export function SavedByPanel() {
  const by = useStore((s) => (s.doc.mode === 'subdivision' && s.sub.fabric ? s.sub.laidOutBy : undefined)), unread = useStore((s) => s.doc.unread), lines = unreadLines(unread);
  if ((!by || by === ENGINE) && !lines.length) return null;
  return (
    <section className="panel" aria-label="From the project file" data-testid="from-file">
      {by && by !== ENGINE && <p className="note" data-testid="laid-out-by">This plan was laid out by another version of Plot and is shown as it was saved. <button onClick={() => void recalculatePlan()} data-testid="recalculate-now">Work it out again</button></p>}
      {lines.map((l) => <p key={l.key} className="note" data-testid="unread">{l.text}{l.id && <> <button onClick={() => { const p = useStore.getState().doc.planned.find((x) => x.id === l.id); if (p) useStore.getState().frameTo([...p.ring]); }}>Show</button></>}</p>)}
    </section>
  );
}
