import { PlanOptions } from './PlanOptions.tsx';
import { withStreetNames } from '../streetFaults.ts';
import { planTypes } from '../docmodel.ts';
import { Fragment, useMemo, useState } from 'react';
import { PENDING } from '../../generators/lots/index.ts';
import { polygonArea } from '../../geometry/index.ts';
import { areaByProgram } from '../../core/zones.ts';
import { typologyFill } from '../theme.ts';
import { BUILD_INFO } from '../buildInfo.ts';
import { DEFAULTS } from '../defaults.ts';
import { landAccount, landPlanOf, type LandAccount } from '../landAccount.ts';
import { usedShare } from '../../generators/lots/lotForm.ts';
import { evaluatePlan, type Evaluation } from '../planEvaluation.ts';
import { planSettings } from '../planSettings.ts';
import { homesOf } from '../yieldRun.ts';
import { useStore } from '../store.ts';
import type { FabricResult } from '../subdivide.ts';
import { LimitBar } from './LimitBar.tsx';
import { PROGRAM_LABELS } from './ZonePanel.tsx';

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`;
const pct = (n: number) => `${n.toFixed(1)}%`;

/** How far the achieved housing mix is from the target: one bullet bar. */
export function MixGap() {
  const fabric = useStore((s) => s.sub.fabric), own = useStore((s) => !!s.doc.blockShares);
  if (!fabric || fabric.lots.length === 0) return null;
  return (
    <section className="panel" aria-label="Housing mix gap">
      <div data-testid="mix-gap" data-value={fabric.maxMixGap.toFixed(2)}>
        <LimitBar label="Largest difference from the housing mix target" value={Math.round(fabric.maxMixGap * 10) / 10} limit={DEFAULTS.mixTolerance} unit="points" comparator="max" />
        {own && fabric.maxMixGap > DEFAULTS.mixTolerance && <PlanOptions homes />}
      </div>
    </section>
  );
}

/** The land account of the plan on show, with its streets and every block of the project. */
function useLandAccount(): LandAccount | null {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric);
  return useMemo(() => (roads && fabric ? landAccount(landPlanOf(doc, roads, fabric)) : null), [doc.zones, roads, fabric]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The one reading of the plan on show (SPEC 26.16). */
function usePlanEvaluation(): Evaluation | null {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric);
  return useMemo(() => (roads && fabric ? evaluatePlan(doc, roads, fabric) : null), [doc.zones, doc.maxLotDepth, roads, fabric]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** How plain the lots are and what the rear lanes are used for. Information only (SPEC 26.20). */
function LotForms({ e }: { e: Evaluation }) {
  const { lots, lanes } = e.form; if (!lots.length) return null;
  const least = lots.reduce((a, b) => (b.plain < a.plain ? b : a)), part = (v: number) => pct(v * 100);
  return (
    <dl className="facts" data-testid="lot-form">
      <dt>Lots filling a plain rectangle, on average</dt><dd>{part(lots.reduce((n, l) => n + l.plain, 0) / lots.length)}</dd>
      <dt>Least regular lot</dt><dd>{least.id}, {part(least.plain)}</dd>
      {lanes.map((l) => <Fragment key={l.id}><dt>{lanes.length > 1 ? `Rear lane ${l.id}` : 'Rear lane'} used along its two sides</dt><dd>{part(usedShare(l))}, {l.lots} {l.lots === 1 ? 'lot' : 'lots'}</dd></Fragment>)}
    </dl>
  );
}

/** Where the land goes, with developable land that has no lots or use yet on a line of its own. */
function LandUse({ site }: { site: number }) {
  const a = useLandAccount(), e = usePlanEvaluation(), share = (v: number) => (site ? `${ha(v)} (${pct((v / site) * 100)})` : ha(v));
  if (!a || !e) return null;
  const lines: [string, number, string][] = [['In lots', a.lots, 'lots'], ['Apartment blocks', a.apartments, 'apartments'], ['Blocks for other uses', a.blocks, 'blocks'], ['Future or undecided blocks', a.later, 'later'], ['Parks, ponds and open space', a.open, 'open'], ['Land kept open', a.kept, 'kept'], ['Walkways and rear lanes', a.ways, 'ways'], ['Land left out by the survey', a.survey, 'survey']];
  return (
    <>
      <h3>Where the land goes</h3>
      <dl className="facts" data-testid="land-account">
        {lines.filter(([, v]) => v >= 50).map(([label, v, id]) => <Fragment key={id}><dt>{label}</dt><dd data-testid={`land-${id}`}>{share(v)}</dd></Fragment>)}
        <dt>Developable land with no lots or use</dt><dd data-testid="land-unresolved">{a.pending >= 50 ? 'Still working' : a.unresolved < 50 ? 'None' : share(a.unresolved)}</dd>
        {a.pending < 50 && a.suggested >= 50 && <><dt>Of that, could be a small park or walkway</dt><dd data-testid="land-suggested">{share(a.suggested)}</dd></>}
        {a.pending < 50 && e.undecided.beyond >= 50 && <><dt>Of that, more than {e.depth} m from a street</dt><dd data-testid="land-beyond">{share(e.undecided.beyond)}</dd></>}
        {e.undecided.unplanned >= 50 && <><dt>Open land in development blocks, not planned</dt><dd data-testid="land-unplanned">{share(e.undecided.unplanned)}</dd></>}
        {e.deep.idle >= 50 && <><dt>In lots, more than {e.depth} m from the front</dt><dd data-testid="land-idle">{share(e.deep.idle)}</dd></>}
        {e.deep.chosen >= 50 && <><dt>In lots you chose to make deeper</dt><dd data-testid="land-chosen">{share(e.deep.chosen)}</dd></>}
      </dl>
      <LotForms e={e} />
      {e.buildings.blocks.length > 0 && <p className="muted small" data-testid="land-no-plan">No building arrangement yet: {e.buildings.blocks.join(', ')}.</p>}
    </>
  );
}

/** Developable land with no lots or use, said where the plan is checked. Nothing where there is none. */
export function LandGap() {
  const site = useStore((s) => s.sub.roads?.metrics.siteArea ?? 0), a = useLandAccount();
  if (!a || a.pending >= 50 || a.unresolved < 50) return null;
  return (
    <section className="panel" aria-label="Land without lots">
      <p data-testid="land-gap"><strong>{ha(a.unresolved)}</strong> of developable land{site ? `, ${pct((a.unresolved / site) * 100)} of the site,` : ''} has no lots or use yet. Change the streets there, or give it a use on the Layout step.</p>
    </section>
  );
}

/** Why the plan could not be laid out, with the likely remedy first where a street or lot type has no rule. */
export const plainError = (e: string): string => (/^(The site outline|The loaded rules) /.test(e) ? `The plan could not be laid out. ${e}` : /^No case of rule/.test(e) ? `The plan could not be laid out: the loaded rules have nothing for one of its street or lot types. Choose another type for it, or load rules that cover it. (${e})` : `The plan could not be laid out. (${e})`);

/** First in Check where the plan could not be laid out. */
export function PlanError() {
  const e = useStore((s) => (s.doc.mode === 'subdivision' ? s.sub.error : null)), streets = useStore((s) => s.doc.streets);
  return e ? <p className="note error" data-testid="plan-error">{withStreetNames(plainError(e), streets)}</p> : null;
}

export function SubStatsPanel() {
  const doc = useStore((s) => s.doc);
  const sub = useStore((s) => s.sub);
  const { roads, fabric } = sub, [all, setAll] = useState(false), homes = fabric && homesOf(fabric, roads?.metrics.siteArea ?? null);
  const byProgram = useMemo(() => areaByProgram(doc.zones), [doc.zones]);
  const label = (id: string) => planTypes(doc).find((t) => t.id === id)?.label ?? id;
  const notes = [...(roads?.notes ?? []).map((n) => withStreetNames(n, doc.streets)), ...(fabric?.notes ?? []), ...(fabric?.parking.flatMap((p) => p.notes.map((n) => `${p.name}: ${n}`)) ?? [])];
  const violations = [...(roads?.violations ?? []), ...(fabric?.violations ?? [])];

  return (
    <section className="panel stats" aria-label="Statistics">
      <h2>Results</h2>
      {sub.status === 'running' && <p className="muted" data-testid="gen-status">Laying out streets...</p>}
      {sub.error && <p className="note error">{withStreetNames(plainError(sub.error), doc.streets)}</p>}
      {!roads && sub.status !== 'running' && <p className="muted">Load a site to see statistics.</p>}

      {roads && (
        <dl className="facts">
          <dt>Site area</dt><dd data-testid="stat-site-area">{ha(roads.metrics.siteArea)}</dd>
          <dt>Road area</dt><dd data-testid="stat-road-area">{ha(roads.metrics.roadArea)} ({pct(roads.metrics.roadPercent)})</dd>
          <dt>Block area</dt><dd data-testid="stat-block-area">{ha(roads.metrics.blockArea)} in {roads.metrics.blocks} blocks</dd>
          <dt>Street length</dt><dd>{Math.round(roads.metrics.roadLength)} m</dd>
          {Object.entries(byProgram).filter(([k]) => k !== 'road_network').map(([k, a]) => (<Fragment key={k}><dt>{PROGRAM_LABELS[k] ?? k}</dt><dd>{ha(a)}</dd></Fragment>))}
        </dl>
      )}

      {sub.fabricStatus === 'running' && <p className="muted">Laying out lots...</p>}
      {sub.fabricStatus === 'resolving' && <p className="muted" data-testid="lots-resolving">Finishing {fabric?.remnants.filter((r) => r.reason === PENDING).length ?? 0} piece(s) of leftover street land (outlined in blue). The lots shown are final unless they touch one.</p>}
      {fabric && homes && fabric.lots.length > 0 && (
        <>
          <dl className="facts">
            <dt>Lots</dt><dd data-testid="stat-lots">{fabric.metrics.lots}</dd>
            <dt>Units</dt><dd data-testid="stat-units">{homes.units}{homes.inBlocks > 0 ? `, ${homes.inBlocks} of them in blocks` : ''}</dd>
            <dt>Net density</dt><dd data-testid="stat-density">{homes.net.toFixed(1)} units/ha of lots and blocks with homes</dd>
            {homes.gross !== null && <><dt>Gross density</dt><dd data-testid="stat-gross">{homes.gross.toFixed(1)} units/ha of the whole site</dd></>}
            <dt>Lots needing relief</dt><dd>{fabric.metrics.relief}</dd>
            {!!fabric.traffic?.streets.length && <><dt>Busiest street</dt><dd data-testid="stat-traffic">about {Math.round(Math.max(...fabric.traffic.streets.map((s) => s.volume)) / 50) * 50} vehicles a day, estimated from homes only</dd></>}
            {!!fabric.traffic?.cutOff && <><dt>Homes with no way out</dt><dd data-testid="stat-cutoff">{fabric.traffic.cutOff}</dd></>}
          </dl>
          <LandUse site={roads?.metrics.siteArea ?? 0} />
          <h3>Mix: achieved against target</h3>
          <table className="req" data-testid="mix-table">
            <thead><tr><th>Typology</th><th>Lots</th><th>Units</th><th>Target</th><th>Achieved</th><th>Gap</th></tr></thead>
            <tbody>
              {fabric.mix.map((m, i) => (
                <tr key={m.typology} data-testid="mix-row">
                  <td><span className="swatch" style={{ background: typologyFill(i) }} /> {label(m.typology)}</td>
                  <td>{m.lots}</td><td>{m.units}</td>
                  {m.beside ? <td colSpan={3} className="muted">beside the mix</td> : <><td>{pct(m.target)}</td><td>{pct(m.achieved)}</td>
                  <td>{(m.achieved - m.target >= 0 ? '+' : '') + (m.achieved - m.target).toFixed(1)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {fabric && fabric.remnants.length > 0 && (
        <>
          <h3>Land not in lots ({fabric.remnants.length})</h3>
          <ul className="list" data-testid="remnants">
            {fabric.remnants.map((r, i) => <li key={i}>{Math.round(polygonArea(r.polygon))} m{'\u00b2'}: {r.reason}</li>)}
          </ul>
        </>
      )}
      {fabric && fabric.parking.length > 0 && (
        <>
          <h3>Parking blocks</h3>
          <dl className="facts">
            {fabric.parking.map((p) => (<Fragment key={p.blockId}><dt>{p.name}</dt><dd data-testid="block-stalls">{p.layout ? `${p.layout.metrics.stalls} stalls` : 'No layout'}</dd></Fragment>))}
            <dt>Total stalls</dt><dd data-testid="stall-total">{fabric.stalls}</dd>
          </dl>
        </>
      )}

      {violations.length > 0 && (
        <>
          <h3>Rules not met ({violations.length})</h3>
          <ul className="list bad-list">
            {violations.slice(0, all ? undefined : 20).map((v, i) => (
              <li key={i}>
                <div>{v.title}</div>
                <div className="muted small">{v.citation.document} {v.citation.clause}: needs {v.required}, has {Math.round(v.provided * 100) / 100} ({Math.round(v.delta * 100) / 100})</div>
              </li>
            ))}
          </ul>
          {!all && violations.length > 20 && <button onClick={() => setAll(true)} data-testid="violations-all">Show the other {violations.length - 20}</button>}
        </>
      )}
      {notes.length > 0 && (
        <>
          <h3>Notes</h3>
          <ul className="list notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </>
      )}
      {roads && (
        <details className="quiet" data-testid="plan-settings">
          <summary>Settings behind these numbers</summary>
          <dl className="facts">
            <dt>Plot version</dt><dd>{BUILD_INFO.version}, build {BUILD_INFO.commit}</dd>
            {planSettings(doc).map((s) => <Fragment key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></Fragment>)}
          </dl>
        </details>
      )}
    </section>
  );
}
