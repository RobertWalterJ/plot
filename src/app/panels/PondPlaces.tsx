import { useEffect, useMemo, useRef, useState } from 'react';
import { centroid } from '../../geometry/index.ts';
import { pondStudy, type PondPlace, type PondStudy } from '../pondStudy.ts';
import { POND_STANDING, pondStanding } from '../pondStanding.ts';
import type { Doc } from '../docmodel.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), m = (v: number) => `${n0(v)} m`, ha = (v: number) => `${(v / 10_000).toFixed(1)} ha`;
const away = (d: number | null, none: string) => (d === null ? none : d < 1 ? 'Touches it' : `${m(d)} away`);

/** One line of the table. A null is something Plot does not know, never a zero. */
const ROWS: readonly [string, (p: PondPlace) => string | null][] = [
  ['Status', (p) => (p.standing ? POND_STANDING[p.standing].label : 'Not on the plan')],
  ['Land', (p) => `${n0(p.area)} m\u00b2`],
  ['On the plan there now', (p) => p.takes && ([p.takes.lots ? `${p.takes.lots} ${p.takes.lots === 1 ? 'lot' : 'lots'}` : '', p.takes.streets > 1 ? `${n0(p.takes.streets)} m\u00b2 of street` : '', ...p.takes.blocks.map((b) => b.toLowerCase())].filter(Boolean).join(', ') || (p.block ? 'Only the pond' : 'Nothing'))],
  ['Site draining there now', (p) => p.ground && ha(p.ground.drains)],
  ['Rise across it', (p) => p.ground && `${p.ground.range.toFixed(1)} m`],
  ['To where water leaves', (p) => p.outlet && `${m(p.outlet.distance)}${p.outlet.above === null ? '' : `, ${Math.abs(p.outlet.above).toFixed(1)} m ${p.outlet.above >= 0 ? 'below the pond\u2019s ground' : 'above the pond\u2019s ground'}`}`],
  ['From the lots, along streets', (p) => p.run && `${m(p.run.mean)} on average, ${m(p.run.farthest)} at most`],
  ['Land kept open', (p) => p.hazards && away(p.hazards.keep, 'None on the site')],
  ['In a regulated or study area', (p) => p.hazards && ([p.hazards.permit > 0.005 ? `${Math.round(p.hazards.permit * 100)}% regulated` : '', p.hazards.study > 0.005 ? `${Math.round(p.hazards.study * 100)}% study` : ''].filter(Boolean).join(', ') || 'None entered')],
  ['Street beside it', (p) => p.street && (p.street.beside >= 1 ? m(p.street.beside) : p.street.away === null ? 'No streets' : `None. Nearest is ${m(p.street.away)} away`)],
  ['Phase', (p) => (p.phases ? p.phases.join(' and ') || 'In no phase' : 'No phases drawn')],
];

/** The drainage study that supports the pond where it stands. */
function StudyField({ id, by }: { id: string; by: string }) {
  const [text, setText] = useState(by);
  useEffect(() => setText(by), [by]);
  const save = () => { if (text.trim() !== by) useStore.getState().setPondStudy(id, text); };
  return (
    <label className="field"><span>Drainage study that supports this place</span>
      <input type="text" maxLength={200} value={text} placeholder="Author, title and date" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} data-testid="pond-study-by" />
    </label>
  );
}

/** How settled each pond is, and the places it could go side by side (SPEC 6.18). */
export function PondPlaces() {
  const doc = useStore((s) => s.doc), terrain = useStore((s) => s.terrain.result), sub = useStore((s) => s.sub), laid = sub.roads && sub.fabric && !sub.fabricStale && !sub.roadsDue;
  const ponds = useMemo(() => doc.planned.filter((b) => b.use === 'stormwater'), [doc.planned]), [got, setGot] = useState<{ doc: Doc; study: PondStudy } | null>(null), timer = useRef(0);
  const [busy, setBusy] = useState(false), show = (study: PondStudy | null) => useUi.setState({ places: study ? study.places.map((p) => ({ label: p.label, ring: p.ring })) : [] });
  const stale = !!got && got.doc !== doc;
  useEffect(() => { if (stale) show(null); }, [stale]);
  useEffect(() => () => { window.clearTimeout(timer.current); show(null); }, []);
  const compare = () => {
    setBusy(true);
    timer.current = window.setTimeout(() => {
      const study = pondStudy(doc, { terrain, row: laid ? sub.roads!.row : null, fabric: laid ? sub.fabric! : null });
      setGot({ doc, study }); show(study); setBusy(false);
    }, 20);
  };
  const close = () => { setGot(null); show(null); }, st = useStore.getState, s = got?.study;
  /** The pond a place would move: the first Plot may move. */
  const free = ponds.find((b) => !b.keep);
  return (
    <div data-testid="pond-places">
      {ponds.map((b, i) => {
        const how = pondStanding(b, doc.brief.find((x) => x.id === b.item));
        return (
          <div key={b.id}>
            <p className="small" data-testid="pond-standing" data-standing={how}><strong>{ponds.length > 1 ? `Pond ${i + 1}: ` : ''}{POND_STANDING[how].label}.</strong> {POND_STANDING[how].text}</p>
            <StudyField id={b.id} by={b.study && how === 'supported' ? b.study.by : ''} />
          </div>
        );
      })}
      {!s && <button onClick={compare} disabled={busy} data-testid="pond-compare">{busy ? 'Comparing...' : 'Compare places for the pond'}</button>}
      {s && (
        <div data-testid="pond-table">
          {s.places.length > 0 && (
            <div className="scroll-x">
              <table className="req compare">
                <thead><tr><th />{s.places.map((p) => <th key={p.id}><button className="link" onClick={() => st().frameTo([...p.ring])}>{p.label}</button></th>)}</tr></thead>
                <tbody>
                  {ROWS.map(([label, read]) => <tr key={label}><td>{label}</td>{s.places.map((p) => <td key={p.id}>{read(p) ?? <span className="muted">Not known</span>}</td>)}</tr>)}
                  {free && <tr><td />{s.places.map((p) => <td key={p.id}>{!p.block && <button disabled={stale} onClick={() => { st().startPlacingBlock({ block: free.id }); st().placeBlockAt(centroid(p.ring)); }} aria-label={`Move the pond to ${p.label}`} data-testid="pond-move">Move here</button>}</td>)}</tr>}
                </tbody>
              </table>
            </div>
          )}
          {stale && <p className="note">The project changed since this was worked out. Compare again.</p>}
          {s.places.filter((p) => p.why).map((p) => <p key={p.id} className="muted small"><strong>{p.label}:</strong> {p.why}</p>)}
          {s.notes.map((x) => <p key={x} className="small">{x}</p>)}
          <p className="small" data-testid="pond-water"><strong>Water already there:</strong> {s.water.length ? `${s.water.join('; ')}. It is never counted as a pond.` : 'none entered or mapped. That does not mean there is none.'}</p>
          {s.size && <p className="small" data-testid="pond-land"><strong>Land still to find:</strong> {s.size.flood > 0 ? 'the size includes the flood storage you entered. Storage to limit erosion downstream is not sized.' : s.size.given ? 'you gave the size. Plot does not know whether it includes flood storage or storage to limit erosion downstream.' : 'the size is for cleaning the water only. Flood storage, and storage to limit erosion downstream, are not sized and have no place on the plan yet.'}</p>}
          <p className="muted small">{s.ground} Plot has not checked soils, groundwater, the capacity of the outlet, or whether a maintenance truck can reach the pond and turn. An engineer confirms the place and the size.</p>
          <div className="row"><button onClick={compare} disabled={busy}>Compare again</button><button className="link" onClick={close}>Close</button></div>
        </div>
      )}
    </div>
  );
}
