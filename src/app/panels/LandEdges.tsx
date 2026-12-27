import { useEffect, useMemo, useRef, useState } from 'react';
import { landEdgeUses, type LandEdgeUse } from '../../principles/landEdges.ts';
import { BESIDE, BESIDE_LABEL, BESIDE_NOTE, besideNow, mixText, namedEdges, type EdgeTrial, type NamedEdge } from '../edgeTrial.ts';
import { createRunner } from '../runner.ts';
import { levelsOf, useStore } from '../store.ts';

/** Edges listed before the rest are asked for. */
const SHOWN = 5;
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The three choices for one edge, each laid out in its own worker from the project as it is. */
function Compare({ edge, onClose }: { edge: NamedEdge; onClose: () => void }) {
  const doc = useStore((s) => s.doc), [got, setGot] = useState<(EdgeTrial | string | null)[]>(BESIDE.map(() => null)), asked = useRef(doc);
  useEffect(() => {
    const st = useStore.getState(), own = st.doc;
    asked.current = own;
    const rs = BESIDE.map((use, i) => { const r = createRunner(), put = (x: EdgeTrial | string) => setGot((g) => g.map((v, k) => (k === i ? x : v))); r.run('edge', { doc: own, at: edge.at, use, levels: levelsOf(st) }, (m) => put(m.result), put); return r; });
    return () => rs.forEach((r) => r.dispose());
    // Laid out once, when it is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const stale = doc !== asked.current, of = (i: number) => { const r = got[i]; return r && typeof r === 'object' ? r : null; };
  const row = (label: string, read: (t: EdgeTrial) => string | null) => (
    <tr><td>{label}</td>{BESIDE.map((u, i) => { const t = of(i); return <td key={String(u)}>{got[i] === null ? '...' : t ? read(t) ?? <span className="muted">Not known</span> : <span className="note error">{got[i] as string}</span>}</td>; })}</tr>
  );
  return (
    <div data-testid="edge-compare" data-ready={got.every((g) => g !== null)}>
      <table className="req compare">
        <thead><tr><th>{edge.label}</th>{BESIDE.map((u) => <th key={String(u)}>{BESIDE_LABEL(u)}</th>)}</tr></thead>
        <tbody>
          {row('Beside it', (t) => (t.mix ? mixText(t.mix) : null))}
          {row('Length of streets', (t) => (t.streetLength === null ? null : `${n0(t.streetLength)} m`))}
          {row('Streets, share of the site', (t) => (t.streetShare === null ? null : `${(t.streetShare * 100).toFixed(1)}%`))}
          {row('Land for the path', (t) => (t.lots === null ? null : `${n0(t.path)} m\u00b2`))}
          {row('Lots, first layout', (t) => (t.lots === null ? null : n0(t.lots)))}
          <tr><td />{BESIDE.map((u, i) => <td key={String(u)}><button disabled={!of(i) || of(i)!.lots === null || stale} onClick={() => { useStore.getState().takeEdgeTrial(of(i)!.parts); onClose(); }} aria-label={`Use: ${BESIDE_LABEL(u).toLowerCase()}`} data-testid={`edge-use-${u ?? 'none'}`}>Use</button></td>)}</tr>
        </tbody>
      </table>
      {got.flatMap((g, i) => (g && typeof g === 'object' ? g.notes.map((n) => <p key={`${i}${n}`} className="muted small"><strong>{BESIDE_LABEL(BESIDE[i]!)}:</strong> {n}</p>) : []))}
      <p className="muted small">{stale ? 'The project changed since this was worked out. Compare again.' : 'Lots elsewhere can change too, because the mix is shared across the site. Lots are counted on the first layout. The finished plan usually has more, so treat a difference of a few lots as no difference. Streets and blocks you fixed stay. Undo brings the plan back.'}</p>
      <button className="link" onClick={onClose}>Close</button>
    </div>
  );
}

/** What runs beside land kept open and parks, edge by edge (SPEC 6.17). */
export function LandEdges() {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric), stale = useStore((s) => !!s.sub.fabricStale || !!s.sub.roadsDue), st = useStore.getState;
  const edges = useMemo(() => namedEdges(doc), [doc.boundary, doc.openSpace, doc.planned]), uses = landEdgeUses(edges, doc.landEdges), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null);
  if (!edges.length) return null;
  const key = (e: NamedEdge) => `${e.at.x.toFixed(2)},${e.at.y.toFixed(2)}`, laid = doc.mode === 'subdivision' && doc.streets.length > 0 && !stale && roads && fabric;
  return (
    <div data-testid="land-edges">
      <h3>What runs beside it</h3>
      <p className="muted small">Choose a street or a public path where the plan needs one. No edge has to have either: sensitive land may be better left with no public access. A choice of a street takes effect the next time the streets are proposed.</p>
      {edges.slice(0, all ? undefined : SHOWN).map((e, i) => (
        <div key={key(e)} className="brief-item" data-testid="land-edge">
          <div className="row"><button className="link" onClick={() => st().frameTo([...e.line])}>{e.label}</button><span className="muted small">{n0(e.length)} m</span></div>
          <label className="field"><span>Beside it</span>
            <select value={uses[i] ?? ''} onChange={(x) => st().setLandEdge(e.at, (x.target.value || null) as LandEdgeUse | null)} data-testid="land-edge-use">{BESIDE.map((u) => <option key={String(u)} value={u ?? ''}>{BESIDE_LABEL(u)}</option>)}</select></label>
          <p className="muted small">{BESIDE_NOTE(uses[i] ?? null)}{laid && <> <span data-testid="land-edge-now">On the plan now: {mixText(besideNow(doc, e, roads, fabric))}.</span></>}</p>
          {open === key(e) ? <Compare edge={e} onClose={() => setOpen(null)} /> : <button onClick={() => setOpen(key(e))} disabled={!doc.streets.length} data-testid="land-edge-compare">Compare the choices</button>}
        </div>
      ))}
      {edges.length > SHOWN && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${edges.length} edges`}</button>}
    </div>
  );
}
