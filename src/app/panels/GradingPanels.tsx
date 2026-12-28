import { Fragment, useMemo } from 'react';
import type { GradeSiteResult } from '../../grading/index.ts';
import { jumpTo } from '../jump.ts';
import { pinsNow } from '../parcels.ts';
import { ffePin, spotPin } from '../gradingModel.ts';
import { gradingRules } from '../gradeRun.ts';
import { GRADING_PRELIMINARY, fmt, groupByRule, notCheckedLines, stormSummary, whyGrading, type GradeFigure, type RuleGroup } from '../gradingReport.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { colours } from '../theme.ts';
import { safeRules } from '../why.ts';
import { WarningList } from './TopoPanel.tsx';
import { GRADING_STANDARDS } from '../gradingModel.ts';
import { More } from './More.tsx';

/** The one quiet line every grading screen carries. */
export const Preliminary = () => <p className="note-line" data-testid="grading-preliminary">{GRADING_PRELIMINARY}</p>;

const useRun = () => useStore((s) => s.grade);

/** One short status line: working, stale, blocked or done. Quiet by design. */
export function GradeStatus() {
  const grade = useRun();
  const hasGround = useStore((s) => !!s.doc.ground);
  const hasFabric = useStore((s) => !!s.sub.fabric);
  const text = !hasGround ? 'No existing ground yet.' : !hasFabric ? 'Waiting for a layout with lots.'
    : grade.status === 'error' ? `The grading run failed: ${grade.error}`
      : grade.status === 'running' || grade.stale ? 'Grading: working'
        : grade.run?.result ? `Grading: done in ${((grade.wallMs ?? 0) / 1000).toFixed(1)} s` : grade.run ? 'Grading: stopped by a finding below' : 'Grading: not run yet';
  // The figures below stay while new ones are worked out, so it is said that they are for the plan as it was.
  const old = hasGround && !!grade.run?.result && (grade.stale || grade.status === 'error');
  return <>
    <p className="mono-status" data-testid="grade-status" data-state={grade.status === 'running' || grade.stale ? 'working' : grade.status}>{text}</p>
    {old && <p className="note" data-testid="grade-not-current"><strong>Not current.</strong> The grading and stormwater results below are for the plan before your last change.{grade.status === 'error' ? ' The new run failed.' : ' New ones are on the way.'}</p>}
  </>;
}

/** Grading view options: what shows on the plan. Lives on the Analyse card. */
export function GradingOptions() {
  const show = useUi((s) => s.gradingShow);
  const set = useUi((s) => s.setGradingShow);
  const pins = useStore((s) => s.doc.grading.pins);
  const patch = useStore((s) => s.patchGrading);
  const run = useRun().run;
  useUi((s) => s.theme);
  const K = colours();
  return (
    <div data-testid="grading-options">
      <h3>Show on every lot</h3>
      <div className="chips" role="group" aria-label="Show on every lot">
        {([['ffe', 'First floor'], ['types', 'Drainage type'], ['swales', 'Swales'], ['spots', 'Spot elevations']] as const).map(([id, label]) => (
          <button key={id} className={show[id] ? 'on' : ''} aria-pressed={show[id]} onClick={() => set({ [id]: !show[id] })} data-testid={`grading-show-${id}`}>{label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Ground shading" style={{ marginBottom: 8 }}>
        {([['none', 'Plain'], ['cutfill', 'Cut and fill'], ['catchments', 'Catchments']] as const).map(([id, label]) => (
          <button key={id} className={show.ground === id ? 'on' : ''} aria-pressed={show.ground === id} onClick={() => set({ ground: id })} data-testid={`grading-ground-${id}`}>{label}</button>
        ))}
      </div>
      {show.ground === 'cutfill' && (
        <ul className="list swatches" data-testid="cutfill-legend">
          <li><span className="swatch" style={{ background: K.cut }} /><span>Cut (ground lowered)</span></li>
          <li><span className="swatch" style={{ background: K.fill }} /><span>Fill (ground raised)</span></li>
        </ul>
      )}
      <p className="muted small">Click a lot to see its first-floor level and spot heights, and to pin the level{show.spots ? ', or a spot elevation to pin that.' : '. Turn on spot elevations to pin one.'}</p>
      <div className="row between">
        <span className="muted small" data-testid="pin-count">{pins.length} {pins.length === 1 ? 'pin' : 'pins'}</span>
        <button onClick={() => patch('Clear pins', { pins: [] }, 'pins-clear')} disabled={pins.length === 0} data-testid="clear-pins">Clear pins</button>
      </div>
      {run?.result?.retainingWalls && run.result.retainingWalls.length > 0 && <p className="muted small">{run.result.retainingWalls.length === 1 ? '1 place implies a retaining wall.' : `${run.result.retainingWalls.length} places imply a retaining wall.`}</p>}
    </div>
  );
}

/** Fields for the selected lot in the Grading view: type, first-floor level (scrubbable) and the pin. */
export function LotGradingFields({ lotId }: { lotId: string }) {
  const run = useRun().run?.result;
  const doc = useStore((s) => s.doc), lots = useStore((s) => s.sub.fabric?.lots), pins = useMemo(() => pinsNow(doc, lots ?? []), [doc.parcels, doc.grading, lots]); // eslint-disable-line react-hooks/exhaustive-deps
  const setPin = useStore((s) => s.setFfePin);
  const lg = run?.lots.find((l) => l.lotId === lotId);
  if (!lg) return <p className="muted small">No grading for this lot yet.</p>;
  const pin = ffePin(pins, lotId);
  const value = pin?.z ?? lg.ffe;
  return (
    <div data-testid="lot-grading">
      <dl className="facts">
        <dt>Drainage</dt><dd data-testid="lot-grading-type">{lg.type}{lg.typeSource === 'override' ? ' (set)' : ''}</dd>
        <dt>Street line</dt><dd>{lg.streetLine === null ? '' : `${lg.streetLine.toFixed(2)} m`}</dd>
        <dt>Lowest basement</dt><dd>{lg.minBasementFloor === null ? 'not set' : `${lg.minBasementFloor.toFixed(2)} m`}</dd>
      </dl>
      {value !== null && (
        <label className="field"><span>First floor (m){pin ? ', pinned' : ''}</span>
          <input type="number" step="0.01" value={Number(value.toFixed(3))} onChange={(e) => { const z = Number(e.target.value); if (Number.isFinite(z)) setPin(lotId, z); }} data-testid="ffe-input" />
        </label>
      )}
      <div className="row">
        <button onClick={() => lg.ffe !== null && setPin(lotId, lg.ffe)} disabled={!!pin || lg.ffe === null} data-testid="ffe-pin">Pin</button>
        <button onClick={() => setPin(lotId, null)} disabled={!pin} data-testid="ffe-unpin">Unpin</button>
      </div>
    </div>
  );
}

export function SpotFields({ index }: { index: number }) {
  const run = useRun().run?.result;
  const pins = useStore((s) => s.doc.grading.pins);
  const setPin = useStore((s) => s.setSpotPin);
  const s = run?.spotElevations[index];
  if (!s) return null;
  const pin = spotPin(pins, s.x, s.y);
  const value = pin?.z ?? s.z;
  return (
    <div data-testid="spot-grading">
      <dl className="facts"><dt>Kind</dt><dd>{s.kind}</dd></dl>
      <label className="field"><span>Elevation (m){pin ? ', pinned' : ''}</span>
        <input type="number" step="0.01" value={Number(value.toFixed(3))} onChange={(e) => { const z = Number(e.target.value); if (Number.isFinite(z)) setPin(s.x, s.y, z); }} data-testid="spot-input" />
      </label>
      <div className="row">
        <button onClick={() => setPin(s.x, s.y, s.z)} disabled={!!pin} data-testid="spot-pin">Pin</button>
        <button onClick={() => setPin(s.x, s.y, null)} disabled={!pin} data-testid="spot-unpin">Unpin</button>
      </div>
    </div>
  );
}

function Row({ label, value, fig, why, testId }: { label: string; value: string; fig?: GradeFigure; why: (f: GradeFigure) => void; testId: string }) {
  return (
    <tr data-testid={testId}>
      <td>{label}</td>
      <td className="num" data-testid={`${testId}-value`}>{value}</td>
      <td>{fig && <button className="link small" onClick={() => why(fig)} data-testid={`why-${testId}`}>Why</button>}</td>
    </tr>
  );
}

/** The Check step's grading section: violations by rule, stormwater, earthwork, water balance. */
export function GradingCheck() {
  const grade = useRun();
  const settings = useStore((s) => s.doc.grading);
  const showView = () => { useUi.getState().setView('grading'); };
  const setWhy = useUi((s) => s.setWhy);
  const r: GradeSiteResult | null | undefined = grade.run?.result;
  const rules = useMemo(() => safeRules(() => gradingRules(settings.standardIds)), [settings.standardIds]);
  const groups = useMemo(() => (r ? groupByRule(r.violations) : []), [r]);
  const storm = useMemo(() => (r ? stormSummary(r) : null), [r]);
  const view = useUi((s) => s.view);
  const why = (fig: GradeFigure, arg?: number | RuleGroup) => { if (r) { const w = whyGrading(fig, r, rules, arg, settings.fillPerCut); if (w) setWhy({ kind: 'card', why: w }); } };
  const e = r?.earthwork;
  return (
    <section className="panel" aria-label="Grading" data-testid="grading-check">
      <h2>Grading results</h2>
      <GradeStatus />
      {grade.run && <WarningList warnings={grade.run.warnings} testId="grading-warnings" />}
      {r && storm && e && (
        <>
          <div className="row between">
            <span data-testid="grading-verdict">{r.violations.filter((v) => v.severity === 'violation').length} violations, {r.violations.filter((v) => v.severity === 'advisory').length} advisories</span>
            <button onClick={showView} aria-pressed={view === 'grading'} className={view === 'grading' ? 'on' : ''} data-testid="show-grading-view">Show on the plan</button>
          </div>
          {groups.length > 0 && (
            <table className="req" data-testid="grading-groups">
              <thead><tr><th>Rule</th><th>Places</th><th /></tr></thead>
              <tbody>
                {groups.map((g) => (
                  <Fragment key={g.ruleId}>
                    <tr data-testid="grading-group" data-rule={g.ruleId}>
                      <td><div>{g.title}</div><div className="muted small">{g.citation}</div></td>
                      <td className="num">{g.violations.length > 0 ? `${g.violations.length}` : ''}{g.advisories.length > 0 ? `${g.violations.length > 0 ? ' + ' : ''}${g.advisories.length} adv.` : ''}</td>
                      <td><button className="link small" onClick={() => why('group', g)} data-testid="why-grading-group">Why</button>{' '}<button className="link small" onClick={() => { showView(); jumpTo([...g.violations, ...g.advisories].map((v) => v.geometryRef)); }}>Show</button></td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
          {groups.length === 0 && <p className="muted small">No grading rule is broken by this layout.</p>}
          <NotChecked lines={notCheckedLines(r.notChecked)} />

          <h3>Stormwater (estimate)</h3>
          <table className="req" data-testid="storm-table"><tbody>
            {storm.flows.map((f) => <Row key={f.returnPeriod} label={`Peak flow, ${f.returnPeriod}-year`} value={f.total === null ? 'not found' : `${fmt.n0(f.total)} L/s`} fig="peak" why={() => why('peak', f.returnPeriod)} testId={`peak-${f.returnPeriod}`} />)}
            {storm.storage && <Row label="Storage" value={`${fmt.n0(storm.storage.volume)} m3`} fig="storage" why={why} testId="storage" />}
            {storm.storage && <Row label="Release rate" value={`${fmt.n1(storm.storage.release)} L/s`} fig="release" why={why} testId="release" />}
          </tbody></table>
          {storm.notFound && <p className="muted small" data-testid="storm-not-found">{storm.notFound}</p>}

          <h3>Earthwork (estimate)</h3>
          <table className="req" data-testid="earthwork-table"><tbody>
            <tr data-testid="earthwork-area"><td>Land measured</td><td className="num">{fmt.n0(e.area)} m2 of {fmt.n0(e.asked)} m2</td><td /></tr>
            <Row label="Cut" value={`${fmt.n0(e.cut)} m3`} fig="cut" why={why} testId="cut" />
            <Row label="Fill" value={`${fmt.n0(e.fill)} m3`} fig="fill" why={why} testId="fill" />
            <Row label="Net (cut less fill)" value={`${fmt.n0(e.net)} m3`} fig="net" why={why} testId="net" />
            <Row label="Soil to import" value={`${fmt.n0(e.importVolume)} m3`} fig="import" why={why} testId="import" />
            <Row label="Soil to export" value={`${fmt.n0(e.exportVolume)} m3`} fig="export" why={why} testId="export" />
          </tbody></table>
          {e.noData && <p className="small" data-testid="earthwork-no-data">{e.noData}</p>}
          {r.balance && r.balance.shifts.some((q) => Math.abs(q.shift) >= 0.005) && (
            <p className="muted small" data-testid="balance-note">
              Street levels were moved to balance cut and fill, by {Math.max(...r.balance.shifts.map((q) => Math.abs(q.shift))).toFixed(2)} m at most. Each street is in the notes. Grades are unchanged. Before balancing: cut {fmt.n0(r.balance.before.cut)} m3, fill {fmt.n0(r.balance.before.fill)} m3.
            </p>
          )}
          {r.parks.length > 0 && (
            <table className="req" data-testid="park-grading">
              <thead><tr><th>Park</th><th>Cut</th><th>Fill</th><th>Drains to</th></tr></thead>
              <tbody>{r.parks.map((k, i) => (
                <Fragment key={k.id}>
                  <tr><td>{k.id}</td><td className="num">{fmt.n0(k.cut)} m3</td><td className="num">{fmt.n0(k.fill)} m3</td>
                    <td>{k.basins.length === 0 ? 'street or lower ground' : `${k.basins.length} catch ${k.basins.length === 1 ? 'basin' : 'basins'}${k.drains === 'both' ? ' and street' : ''}`}</td></tr>
                  {k.notes.map((n) => <tr key={n} data-testid={`park-grading-note-${i}`}><td colSpan={4} className="muted small">{n}</td></tr>)}
                </Fragment>
              ))}</tbody>
            </table>
          )}
          {r.parks.some((k) => k.bermEarth > 0) && <p className="muted small">Berms use {fmt.n0(r.parks.reduce((s, k) => s + k.bermEarth, 0))} m3 of the parks' fill.</p>}
          <p className="muted small" data-testid="earthwork-scope">Covers the lots, streets, lanes and parks, from existing ground to finished ground. Not counted: basements, topsoil stripping, road base, ponds and other blocks. Basement soil alone can be more than the rest.</p>
          <p className="muted small" data-testid="excess-soil-note">{e.excessSoilNote}</p>

          <h3>Water balance (estimate)</h3>
          <table className="req" data-testid="water-table"><tbody>
            <Row label="To retain" value={r.waterBalance.requiredVolume === null ? 'not computed' : `${fmt.n1(r.waterBalance.requiredVolume)} m3`} fig="required" why={why} testId="wb-required" />
            <Row label="Provided by LID" value={`${fmt.n1(r.waterBalance.providedByLid)} m3`} fig="retention" why={why} testId="wb-provided" />
          </tbody></table>
          {r.waterBalance.notes.map((n, i) => <p key={i} className="muted small">{n}</p>)}
        </>
      )}
      <More id="grading-settings" label="Grading settings">
        <p className="muted small">Standards loaded. Leave one out and its rules are listed as not checked.</p>
        {GRADING_STANDARDS.map((s) => (
          <label className="check" key={s.id}>
            <input type="checkbox" checked={settings.standardIds.includes(s.id)} data-testid={`standard-${s.id.split('/').pop()}`}
              onChange={(e) => useStore.getState().patchGrading('Grading standards', { standardIds: e.target.checked ? [...settings.standardIds, s.id] : settings.standardIds.filter((x) => x !== s.id) }, 'grading-standards')} /> {s.label}
          </label>
        ))}
        <label className="field"><span>First floor above ground (m)</span>
          <input type="number" step="0.05" value={settings.ffeAboveGround} onChange={(e) => useStore.getState().patchGrading('First floor height', { ffeAboveGround: Number(e.target.value) || 0 }, 'grading-ffe')} />
        </label>
        <label className="field"><span>Basement floor to first floor (m)</span>
          <input type="number" step="0.1" min="0" value={settings.basementFloorToFirstFloor ?? ''} placeholder="not set" onChange={(e) => useStore.getState().patchGrading('Basement height', { basementFloorToFirstFloor: e.target.value === '' ? null : Number(e.target.value) }, 'grading-bsmt')} />
        </label>
        <label className="field"><span>Fill per unit of cut</span>
          <input type="number" step="0.05" min="0.1" value={settings.fillPerCut} onChange={(e) => useStore.getState().patchGrading('Fill per cut', { fillPerCut: Number(e.target.value) || 1 }, 'grading-fpc')} />
        </label>
        <label className="field"><span>Analysis grid cell (m)</span>
          <input type="number" step="0.5" min="0.5" value={settings.gridCell} onChange={(e) => useStore.getState().patchGrading('Grid cell', { gridCell: Math.max(0.5, Number(e.target.value) || 2) }, 'grading-cell')} />
        </label>
      </More>
      <Preliminary />
    </section>
  );
}

function NotChecked({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <details className="quiet" data-testid="not-checked">
      <summary>Not checked: no standard loaded ({lines.length})</summary>
      <ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
    </details>
  );
}
