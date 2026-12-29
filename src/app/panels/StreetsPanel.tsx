import { streetLabel } from '../streetFaults.ts';
import { useMemo } from 'react';
import { lineLength } from '../../geometry/index.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { className, roadClasses } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { SetWidths } from './WidthField.tsx';

/**
 * One Street tool: Draw street, with Curve as a sub-option. Delete and the
 * class of an existing street live on that street's selection card.
 */
export function StreetsPanel() {
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const streetDraft = useStore((s) => s.streetDraft);
  const curve = useStore((s) => s.streetCurve);
  const roads = useStore((s) => s.sub.roads);
  const st = useStore.getState;
  const widthOf = (id: string) => roads?.roads.find((r) => r.id === id)?.width;
  const n = doc.streets.length, kept = doc.streets.filter((s) => s.keep || s.mark).length;
  // Widest first: what each class adds up to.
  const classes = [...new Map([...doc.streets].sort((a, b) => Number(b.width !== undefined) - Number(a.width !== undefined)).map((s) => [s.roadClass, s])).values()].map((s) => ({ name: className(s.roadClass), width: widthOf(s.id), length: doc.streets.reduce((t, x) => t + (x.roadClass === s.roadClass ? lineLength(x.points) : 0), 0) })).sort((a, b) => (b.width ?? 0) - (a.width ?? 0));

  return (
    <section className="panel" aria-label="Streets">
      <h2>Streets</h2>
      <div className="row between">
        <button onClick={() => st().startStreet()} disabled={!!streetDraft || doc.boundary.length < 3} data-testid="draw-street">Draw street</button>
        <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={curve} onChange={(e) => st().setStreetCurve(e.target.checked)} data-testid="curve-toggle" /> Curve (or hold Alt)</label>
      </div>
      {n === 0 && doc.boundary.length >= 3 && <p className="muted">Draw a street across the site. Click points, then press Enter or double-click to finish.</p>}
      {kept > 0 && <p className="muted small" data-testid="streets-kept">{kept === n ? (n === 1 ? 'This street stays' : 'All of these streets stay') : `${kept} of ${n} streets stay`} when Plot redraws the plan. A street you draw or move is kept. Select a street to change this.</p>}
      {n > 0 && (
        <ul className="list" data-testid="street-classes">
          {classes.map((c) => <li key={c.name}><span>{c.name}</span><span className="muted small">{c.width ? `${c.width} m wide, ` : ''}{(c.length / 1000).toFixed(1)} km</span></li>)}
        </ul>
      )}
      <SetWidths />
      {n > 0 && (
        <details className="quiet" open={!!selection.street} data-testid="street-details">
          <summary data-testid="street-count">{n} {n === 1 ? 'street' : 'streets'}</summary>
          <ul className="list" data-testid="street-list">
            {doc.streets.map((s, i) => (
              <li key={s.id} className={selection.street === s.id ? 'sel' : ''}>
                <button className="link" onClick={() => st().select({ street: s.id })}>{streetLabel(doc.streets, s.id)}</button>
                <span className="muted small">{className(s.roadClass)}, {Math.round(lineLength(s.points))} m{widthOf(s.id) !== undefined ? `, ROW ${widthOf(s.id)} m` : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** The class that new streets get. Part of Advanced layout. */
export function NewStreetClass() {
  const doc = useStore((s) => s.doc);
  const streetClass = useStore((s) => s.streetClass);
  const rev = useStore((s) => s.rulesetRev);
  const classes = useMemo(() => roadClasses(defaultPresetIds(doc)), [doc, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = classes.includes(streetClass) ? streetClass : classes[0] ?? '';
  return (
    <label className="field">
      <span>Class for new streets</span>
      <select value={value} onChange={(e) => useStore.setState({ streetClass: e.target.value })} data-testid="street-class">
        {classes.map((c) => <option key={c} value={c}>{className(c)}</option>)}
      </select>
    </label>
  );
}
