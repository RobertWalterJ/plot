import { streetLine } from '../../io/csvExport.ts';
import { polygonArea } from '../../geometry/index.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, openSpaceUse, type LotLineRole } from '../../generators/lots/index.ts';
import { housesOf } from '../../principles/houses.ts';
import { LINE_ROLE_LABEL, LINE_ROLE_SHORT } from '../drawAccess.ts';
import { useStore } from '../store.ts';
import { RULE_STATUS, Source } from './LotStandards.tsx';
import { More } from './More.tsx';
import { SitingPlan } from './SitingPlan.tsx';

const ROLES = Object.keys(LINE_ROLE_LABEL) as LotLineRole[];

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));
const UNIT: Record<string, string> = { m: 'm', m2: 'm\u00b2', percent: '%', degrees: '\u00b0' };

export function LotDetail() {
  const id = useStore((s) => s.selection.lot);
  const lot = useStore((s) => s.sub.fabric?.lots.find((l) => l.id === id));
  const lots = useStore((s) => s.sub.fabric?.lots);
  const remIndex = useStore((s) => s.selection.remnant);
  const rem = useStore((s) => (remIndex === undefined ? undefined : s.sub.fabric?.remnants[remIndex]));
  const row = useStore((s) => s.sub.roads?.row);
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
  const plan = lots ? housesOf(lots) : undefined, house = plan?.houses.find((h) => h.lot === lot.id);
  // A lot no house fits, or one held for the person, may be better as a small park: only if it opens to a street and is wide enough to use.
  const parkette = (!house || lot.status === 'action') && row ? openSpaceUse(lot.polygon, row, DEFAULT_OPEN_SPACE_PARAMS) === 'park' : false;
  const provided: Record<string, number> = { frontage: lot.frontage, area: lot.area };
  return (
    <section className="panel" aria-label="Lot" data-testid="lot-detail">
      <h2>Lot {lot.number} <button className="link" onClick={() => select({ zone: lot.blockId })} aria-label="Close lot">Close</button></h2>
      <dl className="facts">
        <dt>Typology</dt><dd>{lot.typology} ({lot.zone})</dd>
        <dt>Frontage</dt><dd data-testid="lot-frontage">{fmt(lot.frontage)} m</dd>
        {streetLine(lot) < lot.frontage * 0.8 && <><dt>On the street</dt><dd data-testid="lot-street-line">{fmt(streetLine(lot))} m</dd></>}
        <dt>Depth</dt><dd>{fmt(lot.depth)} m</dd>
        <dt>Area</dt><dd>{fmt(lot.area)} m{'\u00b2'}</dd>
        <dt>Units</dt><dd>{lot.units}</dd>
        <dt>Corner lot</dt><dd data-testid="lot-corner">{lot.corner ? 'Yes' : 'No'}</dd>
        {lot.status !== 'action' && <><dt>House</dt><dd data-testid="lot-house">{house
          ? <>{house.name}, front {house.elevation}, {house.width.toFixed(1)} x {house.depth.toFixed(1)} m, {house.storeys} storeys, about {Math.round(house.floorArea / 5) * 5} m² of floor; {house.cars}-car garage on the {house.garageSide}, {house.garageSetback.toFixed(1)} m from the front lot line{plan!.apart.includes(lot.id) ? '. The side lot lines are not parallel, so it cannot share its whole wall' : ''}{plan!.short.includes(lot.id) ? '. The lot is shallow, so this is a short plan, less deep than any measured' : ''}{plan!.few.includes(lot.id) ? '. Only one of the house plans fits' : ''}</>
          : 'None of the house plans fit. Look at the shape of this lot'}</dd></>}
        {lot.merged && <><dt>Merged</dt><dd data-testid="lot-merged">Merged with a short neighbour</dd></>}
        <dt>Status</dt><dd>{lot.status === 'pass' ? 'Passes' : lot.accepted ? `Accepted as it is, ${lot.accepted}` : lot.status === 'action' ? 'To fix' : 'Relief needed'}</dd>
      </dl>
      {parkette && (
        <div className="row">
          <button onClick={() => useStore.getState().parkFromLot(lot.id)} data-testid="lot-to-park">Make it a parkette</button>
          <span className="muted small">It opens to a street, is wide enough to use, and counts toward parkland.</span>
        </div>
      )}
      {house && lot.status !== 'action' && <More id="siting" label="Siting plan"><SitingPlan lot={lot} house={house} /></More>}
      {lot.lines.length > 0 && (
        <p className="small" data-testid="lot-lines-summary">
          Lot lines: {lot.lines.map((l, i) => <span key={i} title={LINE_ROLE_LABEL[l.role]}>{i ? ', ' : ''}{LINE_ROLE_SHORT[l.role]}{l.role !== l.auto ? '*' : ''} {fmt(Math.round(l.setback * 100) / 100)} m</span>)}
          {lot.lines.some((l) => l.role !== l.auto) && <span className="muted"> (* set by you)</span>}
          {lot.keptClear && <span className="muted" data-testid="lot-kept-clear"> Envelope kept off an easement or right-of-way.</span>}
        </p>
      )}
      {lot.lines.length > 0 && (
        <More id="lot-lines" label="Lot line roles">
          <table className="req" data-testid="lot-lines">
            <thead><tr><th>Line</th><th>Role</th><th>Setback</th></tr></thead>
            <tbody>
              {lot.lines.map((l, i) => {
                const at = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
                return (
                  <tr key={i}>
                    <td>{i + 1} <span className="muted small">{fmt(Math.round(Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) * 100) / 100)} m</span></td>
                    <td>
                      <select value={l.role} aria-label={`Lot line ${i + 1} role`} data-testid="lot-line-role" onChange={(e) => useStore.getState().setLotLineRole(lot.id, at, e.target.value as LotLineRole)}>
                        {ROLES.map((r) => <option key={r} value={r}>{LINE_ROLE_LABEL[r]}{r === l.auto ? ' (auto)' : ''}</option>)}
                      </select>
                    </td>
                    <td className="mono" data-testid="lot-line-setback">{fmt(Math.round(l.setback * 100) / 100)} m</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </More>
      )}
      <table className="req">
        <thead><tr><th>Requirement</th><th>Value</th><th>Clause</th></tr></thead>
        <tbody>
          {Object.entries(lot.requirements).map(([k, r]) => (
            <tr key={k}>
              <td>{r.title}{provided[k] !== undefined && <div className="muted small">provided {fmt(provided[k]!)}</div>}</td>
              <td>{r.comparator} {fmt(r.value)} {UNIT[r.unit] ?? r.unit}{r.overriddenBy && <div className="muted small">set by {r.overriddenBy}</div>}</td>
              <td className="small"><Source c={r.citation} />{r.status !== 'verified' && <div className="muted">{RULE_STATUS[r.status]}</div>}</td>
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
                <div>{v.title}{v.unconfirmed && ' (not confirmed: shown for information, the lot does not fail on it)'}</div>
                <div className="muted small">{v.citation.document} {v.citation.clause}: needs {fmt(v.required)}, has {fmt(v.provided)} ({fmt(v.delta)})</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
