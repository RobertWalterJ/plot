import { useMemo } from 'react';
import { polygon, polygonArea } from '../../geometry/index.ts';
import { keptPieces, keptReport, shareText, STANDING_LABEL, STANDING_NOTE, STANDINGS, standingOf, type KeptReport } from '../kept.ts';
import type { Standing } from '../docmodel.ts';
import { useStore } from '../store.ts';
import { LandEdges } from './LandEdges.tsx';

function useKept(): KeptReport | null {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), walkways = useStore((s) => s.sub.fabric?.walkways), stale = useStore((s) => !!s.sub.fabricStale);
  return useMemo(() => keptReport(doc, doc.mode === 'subdivision' && !stale ? roads ?? null : null, walkways?.flatMap((w) => w.polygon)), [doc.boundary, doc.openSpace, doc.streets, doc.mode, roads, walkways, stale]);
}

function Totals({ r }: { r: KeptReport }) {
  const chosen = r.shares.some((s) => s.standing === 'chosen');
  return (
    <>
      <dl className="facts" data-testid="kept-totals">{r.shares.map((s) => { const [a, b] = shareText(s).split(': '); return <div key={s.standing} style={{ display: 'contents' }}><dt>{a}</dt><dd>{b}</dd></div>; })}</dl>
      {chosen && <p className="muted small">Land kept by choice is {(r.chosenShare * 100).toFixed(1)}% of the land nothing else holds.</p>}
    </>
  );
}

const Notes = ({ r }: { r: KeptReport }) => (r.notes.length ? (
  <ul className="review" data-testid="kept-notes">{r.notes.map((n) => (
    <li key={n.id} data-level={n.level}><strong>{n.level === 'warn' ? 'Warning' : 'To confirm'}:</strong> {n.text} {n.ring && <button className="link" onClick={() => { const s = useStore.getState(); if (n.street) s.select({ street: n.street }); s.frameTo([...n.ring!]); }}>Show</button>}</li>
  ))}</ul>
) : null);

/** Land to keep open beyond what the natural hazards take: drawn before the streets, with who says so. */
export function KeptPanel() {
  const open = useStore((s) => s.doc.openSpace), drawing = useStore((s) => !!s.blockDraft?.kept), r = useKept(), st = useStore.getState;
  return (
    <section className="panel" aria-label="Land to keep open" data-testid="kept-panel">
      <h2>Land to keep open</h2>
      <p className="muted small">Draw land the plan should leave as it is, such as trees, a view or a hedgerow. Lots stay off it, and so do new streets in every style. Streets already on the plan stay where they are until you move or redraw them.</p>
      {r && <Totals r={r} />}
      {keptPieces(open).map(({ o, label }) => {
        const s = standingOf(o);
        return (
          <div key={o.id} className="brief-item" data-testid="kept-row">
            <div className="row">
              <button className="link" onClick={() => st().frameTo([...o.ring])}>{label}</button>
              <span className="muted small">{(polygonArea(polygon([...o.ring])) / 10_000).toFixed(2)} ha</span>
              <button className="link" onClick={() => st().removeKept(o.id)} aria-label={`Release ${label.toLowerCase()}`} data-testid="kept-remove">Release</button>
            </div>
            <label className="field"><span>Why it is kept</span>
              <select value={s} onChange={(e) => st().setKept(o.id, { standing: e.target.value as Standing })} data-testid="kept-standing">{STANDINGS.map((x) => <option key={x} value={x}>{STANDING_LABEL[x]}</option>)}</select></label>
            <label className="field"><span>{s === 'chosen' ? 'Reason' : s === 'study' ? 'Study needed' : 'Document and section'}</span>
              <input value={o.why ?? ''} maxLength={200} onChange={(e) => st().setKept(o.id, { why: e.target.value })} data-testid="kept-why" /></label>
            <p className="muted small">{STANDING_NOTE[s]}</p>
          </div>
        );
      })}
      <div className="row"><button aria-pressed={drawing} onClick={() => st().startKept()} data-testid="kept-draw">{drawing ? 'Click each corner...' : 'Draw land to keep'}</button></div>
      {r && <Notes r={r} />}
      <LandEdges />
    </section>
  );
}

/** The same beside the checks, where some of it needs a decision. */
export function KeptCheck() {
  const r = useKept();
  if (!r) return null;
  return <section className="panel" aria-label="Land kept open" data-testid="kept-check"><h2>Land kept open</h2><Totals r={r} /><Notes r={r} /></section>;
}
