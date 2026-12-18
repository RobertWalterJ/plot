import { useStore } from '../store.ts';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const UNIT: Record<string, string> = { m: 'm', m2: 'm\u00b2', percent: '%', ratio: '' };

export function MassingDetail() {
  const idx = useStore((s) => s.selection.massing);
  const m = useStore((s) => (idx === undefined ? undefined : s.sub.fabric?.massings[idx]));
  const select = useStore((s) => s.select);
  if (!m) return null;
  return (
    <section className="panel" aria-label="Apartment block" data-testid="massing-detail">
      <h2>Apartment block {m.id} <button className="link" onClick={() => select({ zone: m.blockId })} aria-label="Close apartment block">Close</button></h2>
      <dl className="facts">
        <dt>Height</dt><dd>{fmt(m.height)} m</dd>
        <dt>Storeys</dt><dd data-testid="massing-storeys">{m.storeys}</dd>
        <dt>Gross floor area</dt><dd>{Math.round(m.gfa).toLocaleString('en-CA')} m{'\u00b2'}</dd>
        <dt>Floor space index</dt><dd>{fmt(m.fsi)}</dd>
        <dt>Coverage</dt><dd>{fmt(m.coverage)}%</dd>
        <dt>Units</dt><dd data-testid="massing-units">{m.units}</dd>
        <dt>Amenity space required</dt><dd>{Math.round(m.amenityRequired)} m{'\u00b2'}</dd>
      </dl>
      <h3>Tiers</h3>
      <table className="req" data-testid="massing-tiers">
        <thead><tr><th>Storeys</th><th>Height</th><th>Setbacks front / rear / side</th></tr></thead>
        <tbody>
          {m.tiers.map((t, i) => (
            <tr key={i}>
              <td>{t.fromStorey === t.toStorey ? t.fromStorey : `${t.fromStorey} to ${t.toStorey}`}</td>
              <td>{fmt(t.bottom)} to {fmt(t.top)} m</td>
              <td>{fmt(t.setbacks.front)} / {fmt(t.setbacks.rear)} / {fmt(t.setbacks.side)} m</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Requirements</h3>
      <table className="req">
        <thead><tr><th>Requirement</th><th>Value</th><th>Clause</th></tr></thead>
        <tbody>
          {m.requirements.map((r, i) => (
            <tr key={i}>
              <td>{r.title}</td>
              <td>{r.comparator} {fmt(r.value)} {UNIT[r.unit] ?? r.unit}{r.overriddenBy && <div className="muted small">set by {r.overriddenBy}</div>}</td>
              <td className="small">{r.citation.document}, {r.citation.clause}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {m.violations.length > 0 && (
        <>
          <h3>Violations</h3>
          <ul className="list bad-list">
            {m.violations.map((v, i) => (
              <li key={i}><div>{v.title}</div><div className="muted small">{v.citation.document} {v.citation.clause}: needs {fmt(v.required)}, has {fmt(v.provided)} ({fmt(v.delta)})</div></li>
            ))}
          </ul>
        </>
      )}
      {m.notes.length > 0 && <><h3>Notes</h3><ul className="list notes">{m.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
    </section>
  );
}
