import { useMemo } from 'react';
import { lineLength } from '../../geometry/index.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { roadClasses } from '../rulesets.ts';
import { useStore } from '../store.ts';

export function StreetsPanel() {
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const streetDraft = useStore((s) => s.streetDraft);
  const streetClass = useStore((s) => s.streetClass);
  const curve = useStore((s) => s.streetCurve);
  const roads = useStore((s) => s.sub.roads);
  const st = useStore.getState;

  const rev = useStore((s) => s.rulesetRev);
  const classes = useMemo(() => roadClasses(defaultPresetIds(doc)), [doc, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = doc.streets.find((s) => s.id === selection.street);
  const classValue = selected?.roadClass ?? (classes.includes(streetClass) ? streetClass : classes[0] ?? '');
  const widthOf = (id: string) => roads?.roads.find((r) => r.id === id)?.width;

  return (
    <section className="panel" aria-label="Streets">
      <h2>Streets</h2>
      <div className="row">
        <button onClick={() => st().startStreet()} disabled={!!streetDraft || doc.boundary.length < 3} data-testid="draw-street">Draw street</button>
        <button onClick={() => st().deleteSelectedStreet()} disabled={!selected} data-testid="delete-street">Delete street</button>
      </div>
      <label className="check"><input type="checkbox" checked={curve} onChange={(e) => st().setStreetCurve(e.target.checked)} data-testid="curve-toggle" /> Curve (or hold Alt)</label>
      <label className="field">
        <span>{selected ? 'Class of selected street' : 'Class for new streets'}</span>
        <select value={classValue} onChange={(e) => st().setStreetClass(e.target.value)} data-testid="street-class">
          {classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      {doc.boundary.length < 3 && <p className="muted">Load a site first.</p>}
      {doc.streets.length === 0 && doc.boundary.length >= 3 && <p className="muted">Draw a street across the site. Click points, then press Enter or double-click to finish.</p>}
      <ul className="list" data-testid="street-list">
        {doc.streets.map((s, i) => (
          <li key={s.id} className={selection.street === s.id ? 'sel' : ''}>
            <button className="link" onClick={() => st().select({ street: s.id })}>Street {i + 1}</button>
            <span className="muted small">{s.roadClass}, {Math.round(lineLength(s.points))} m{widthOf(s.id) !== undefined ? `, ROW ${widthOf(s.id)} m` : ''}</span>
          </li>
        ))}
      </ul>
      {selected && <p className="muted small">Drag a node to move it. Select a node and press Delete to remove it. Drag ends onto the site edge or another street to join them.</p>}
    </section>
  );
}
