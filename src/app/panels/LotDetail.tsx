import { polygonArea } from '../../geometry/index.ts';
import { useStore } from '../store.ts';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));
const UNIT: Record<string, string> = { m: 'm', m2: 'm\u00b2', percent: '%', degrees: '\u00b0' };

export function LotDetail() {
  const id = useStore((s) => s.selection.lot);
  const lot = useStore((s) => s.sub.fabric?.lots.find((l) => l.id === id));
  const remIndex = useStore((s) => s.selection.remnant);
  const rem = useStore((s) => (remIndex === undefined ? undefined : s.sub.fabric?.remnants[remIndex]));
  const select = useStore((s) => s.select);
  if (!lot && rem) {
    return (
      <section className="panel" aria-label="Remnant" data-testid="remnant-detail">
        <h2>Remnant <button className="link" onClick={() => select({})} aria-label="Close remnant">Close</button></h2>
        <dl className="facts"><dt>Area</dt><dd>{fmt(polygonArea(rem.polygon))} m{'\u00b2'}</dd></dl>
        <p data-testid="remnant-reason">{rem.reason}</p>
      </section>
    );
  }
  if (!lot) return null;
  const provided: Record<string, number> = { frontage: lot.frontage, area: lot.area };
  return (
    <section className="panel" aria-label="Lot" data-testid="lot-detail">
      <h2>Lot {lot.number} <button className="link" onClick={() => select({ zone: lot.blockId })} aria-label="Close lot">Close</button></h2>
      <dl className="facts">
        <dt>Typology</dt><dd>{lot.typology} ({lot.zone})</dd>
        <dt>Frontage</dt><dd data-testid="lot-frontage">{fmt(lot.frontage)} m</dd>
        <dt>Depth</dt><dd>{fmt(lot.depth)} m</dd>
        <dt>Area</dt><dd>{fmt(lot.area)} m{'\u00b2'}</dd>
        <dt>Units</dt><dd>{lot.units}</dd>
        <dt>Corner lot</dt><dd data-testid="lot-corner">{lot.corner ? 'Yes' : 'No'}</dd>
        {lot.merged && <><dt>Merged</dt><dd data-testid="lot-merged">Merged with a short neighbour</dd></>}
        <dt>Status</dt><dd>{lot.status === 'pass' ? 'Passes' : 'Relief needed'}</dd>
      </dl>
      <table className="req">
        <thead><tr><th>Requirement</th><th>Value</th><th>Clause</th></tr></thead>
        <tbody>
          {Object.entries(lot.requirements).map(([k, r]) => (
            <tr key={k}>
              <td>{r.title}{provided[k] !== undefined && <div className="muted small">provided {fmt(provided[k]!)}</div>}</td>
              <td>{r.comparator} {fmt(r.value)} {UNIT[r.unit] ?? r.unit}{r.overriddenBy && <div className="muted small">set by {r.overriddenBy}</div>}</td>
              <td className="small">{r.citation.document}, {r.citation.clause}{r.status !== 'verified' && <div className="muted">{r.status}</div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lot.violations.length > 0 && (
        <>
          <h3>Violations</h3>
          <ul className="list bad-list">
            {lot.violations.map((v, i) => (
              <li key={i}>
                <div>{v.title}</div>
                <div className="muted small">{v.citation.document} {v.citation.clause}: needs {fmt(v.required)}, has {fmt(v.provided)} ({fmt(v.delta)})</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
