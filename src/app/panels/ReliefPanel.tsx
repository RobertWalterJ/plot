import { useMemo, useState } from 'react';
import { walk } from '../../core/zones.ts';
import { buildReliefSchedule, reliefScheduleCsv, type ReliefEntry, type ReliefThresholds } from '../../rules/index.ts';
import { removeReliefRule, setReliefDefault, setReliefRule } from '../docmodel.ts';
import { jumpTo } from '../jump.ts';
import { streetRef, withStreetNames } from '../streetFaults.ts';
import { useStore } from '../store.ts';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const MAX_ROWS = 150;

function Th({ label, value, onChange, testid }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; testid?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step="any" value={value ?? ''} data-testid={testid} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
    </label>
  );
}

export function ReliefPanel() {
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const roads = useStore((s) => s.sub.roads);
  const select = useStore((s) => s.select);
  const setRelief = useStore((s) => s.setRelief);
  const [newRule, setNewRule] = useState('');

  const violations = useMemo(() => [...(roads?.violations ?? []), ...(fabric?.violations ?? [])], [roads, fabric]);
  const anyRelief = useMemo(() => [...walk(doc.zones)].some((w) => w.node.rules?.mode === 'relief'), [doc.zones]);
  const schedule = useMemo(() => buildReliefSchedule(violations, { default: doc.relief.default, byRule: doc.relief.byRule }), [violations, doc.relief]);
  const lotById = useMemo(() => new Map((fabric?.lots ?? []).map((l) => [l.id, l])), [fabric]);

  if (!anyRelief && violations.length === 0) return null;

  const rulesPresent = [...new Set(violations.map((v) => v.ruleId))].filter((r) => !(r in doc.relief.byRule));
  const download = () => {
    const blob = new Blob([reliefScheduleCsv(schedule)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plot-relief-schedule.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pick = (e: ReliefEntry) => {
    const lot = lotById.get(e.geometryRef);
    const mi = fabric?.massings.findIndex((m) => m.id === e.geometryRef) ?? -1;
    if (lot) select({ lot: lot.id, zone: lot.blockId });
    else if (mi >= 0) select({ massing: mi, zone: fabric!.massings[mi]!.blockId });
    else jumpTo([e.geometryRef]);
  };
  const list = (title: string, items: ReliefEntry[], testid: string) => (
    <>
      <h3>{title} ({items.length})</h3>
      <ul className="list relief-list" data-testid={testid}>
        {items.slice(0, MAX_ROWS).map((e, i) => {
          const lot = lotById.get(e.geometryRef);
          const ap = fabric?.massings.find((m) => m.id === e.geometryRef);
          return (
            <li key={i}>
              <button className="link" onClick={() => pick(e)} data-testid="relief-entry">{lot ? `Lot ${lot.number}` : ap ? `Apartments ${ap.id}` : streetRef(e.geometryRef, doc.streets) ?? e.geometryRef}</button>
              <span className="small">{withStreetNames(e.title, doc.streets)}, {e.citation.clause}: needs {fmt(e.required)}, has {fmt(e.provided)} ({fmt(e.delta)}{e.deltaPercent === null ? '' : `, ${e.deltaPercent.toFixed(1)}%`}){lot?.accepted ? `. Accepted ${lot.accepted}` : ''}</span>
            </li>
          );
        })}
      </ul>
      {items.length > MAX_ROWS && <p className="muted small">{items.length - MAX_ROWS} more in the CSV.</p>}
    </>
  );
  const ruleRow = (id: string, t: ReliefThresholds) => (
    <div className="grid2" key={id}>
      <Th label={`${id} percent`} value={t.percent} onChange={(v) => setRelief('Relief threshold', setReliefRule(doc.relief, id, 'percent', v), `rel:${id}:p`)} />
      <Th label={`${id} absolute`} value={t.absolute} onChange={(v) => setRelief('Relief threshold', setReliefRule(doc.relief, id, 'absolute', v), `rel:${id}:a`)} />
      <button onClick={() => setRelief('Remove threshold', removeReliefRule(doc.relief, id), `relrm:${id}`)}>Remove</button>
    </div>
  );

  return (
    <section className="panel" aria-label="Relief schedule" data-testid="relief-panel">
      <h2>Relief schedule</h2>
      <p className="muted small">A deviation is within your limits when it is within either one. These limits are your judgement, not by-law values; Plot shows how far each deviation goes and does not judge whether it is minor.</p>
      <div className="grid2">
        <Th label="Percent of required value" value={doc.relief.default.percent} onChange={(v) => setRelief('Relief threshold', setReliefDefault(doc.relief, 'percent', v), 'rel:p')} testid="relief-percent" />
        <Th label="Absolute (rule unit)" value={doc.relief.default.absolute} onChange={(v) => setRelief('Relief threshold', setReliefDefault(doc.relief, 'absolute', v), 'rel:a')} testid="relief-absolute" />
      </div>
      {Object.entries(doc.relief.byRule).map(([id, t]) => ruleRow(id, t))}
      {rulesPresent.length > 0 && (
        <div className="row">
          <select value={newRule} onChange={(e) => setNewRule(e.target.value)} aria-label="Rule for its own limits">
            <option value="">Limits for one rule...</option>
            {rulesPresent.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button disabled={!newRule} onClick={() => { setRelief('Relief threshold', setReliefRule(doc.relief, newRule, 'percent', doc.relief.default.percent), `relnew:${newRule}`); setNewRule(''); }}>Add</button>
        </div>
      )}
      {violations.length === 0 && <p className="muted" data-testid="relief-empty">No deviations from the by-law in this layout.</p>}
      {violations.length > 0 && (
        <>
          <h3>By rule</h3>
          <table className="req" data-testid="relief-summary">
            <thead><tr><th>Rule</th><th>Places</th><th>Worst</th></tr></thead>
            <tbody>
              {schedule.summary.map((r) => (
                <tr key={r.ruleId}><td>{r.title}<div className="muted small">{r.clause}</div></td><td>{r.count}</td><td>{fmt(r.worstDelta)}</td></tr>
              ))}
            </tbody>
          </table>
          {list('Within your limits', schedule.withinLimits, 'relief-within')}
          {list('Beyond your limits', schedule.beyondLimits, 'relief-beyond')}
          <div className="row"><button onClick={download} data-testid="relief-csv">Download CSV</button></div>
        </>
      )}
    </section>
  );
}
