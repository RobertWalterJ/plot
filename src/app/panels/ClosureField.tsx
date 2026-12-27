import { useEffect, useState } from 'react';
import { clearStretch, MODES, type Closure } from '../../principles/movement.ts';
import { lineLength } from '../../geometry/index.ts';
import { newId } from '../../core/zones.ts';
import { MODE_LABEL } from '../movementOf.ts';
import { useStore } from '../store.ts';

/** Who may pass at a place on a street (SPEC 6.15). The street, its lots and its land stay as they are. */
export function ClosureField({ id }: { id: string }) {
  const street = useStore((s) => s.doc.streets.find((x) => x.id === id)), roads = useStore((s) => s.sub.roads?.roads), road = roads?.find((r) => r.id === id), set = useStore.getState().setClosures;
  if (!street) return null;
  const own = street.closures ?? [], long = road?.length ?? lineLength(street.points), put = (c: Closure) => set(id, own.map((x) => (x.id === c.id ? c : x)));
  const start = () => (road ? clearStretch({ id, points: road.centreline, kind: 'street' }, roads!.map((r) => ({ id: r.id, points: r.centreline, kind: 'street' }))) : 0.5);
  return (
    <>
      {own.map((c) => (
        <fieldset key={c.id} className="closure" data-testid="closure">
          <legend>Closure: who may pass</legend>
          <label className="field"><span>Distance along (m)</span><Along value={c.at * long} max={long} save={(v) => put({ ...c, at: v / long })} /></label>
          {MODES.map((m) => (
            <label key={m} className="check"><input type="checkbox" checked={c.open.includes(m)} onChange={(e) => put({ ...c, open: MODES.filter((x) => (x === m ? e.target.checked : c.open.includes(x))) })} data-testid={`closure-${m}`} /> {MODE_LABEL[m]}</label>
          ))}
          <button className="link small" onClick={() => set(id, own.filter((x) => x.id !== c.id))} data-testid="closure-remove">Remove closure</button>
        </fieldset>
      ))}
      <div className="row"><button onClick={() => set(id, [...own, { id: newId('c'), at: start(), open: ['cycle', 'walk'] }])} title="Stop cars part way along this street. Its lots, land and walking routes stay as they are." data-testid="closure-add">Close to cars part way</button></div>
    </>
  );
}

function Along({ value, max, save }: { value: number; max: number; save: (v: number) => void }) {
  const [text, setText] = useState(String(Math.round(value)));
  useEffect(() => setText(String(Math.round(value))), [value]);
  const done = () => { const v = Number(text); if (text.trim() && Number.isFinite(v) && v >= 0 && v <= max) { if (Math.round(v) !== Math.round(value)) save(v); } else setText(String(Math.round(value))); };
  return <input type="number" min={0} max={Math.floor(max)} step={5} value={text} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} data-testid="closure-at" />;
}
