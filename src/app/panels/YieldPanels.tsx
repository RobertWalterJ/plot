import { useMemo, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { DENSITY_LIMITS, DENSITY_STATUS, QUICK_ZONING_STANDARDS, TAKEOUT_LABELS, compareDensity, isBinding, describeSource, landBudgetCsv, yieldCsv, type Metric, type QuickZoningForm, type TakeoutKind, type YieldResult } from '../../yield/index.ts';
import { addImported } from '../customRulesets.ts';
import { downloadText } from '../download.ts';
import { allPresets } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { DENSITY_TARGETS, buildQuickZoning, fmtMetric, groupMetrics, quickYieldCsv, quickYieldFromForm, quickZoningDefaults, whyMetric, yieldFromLayout } from '../yieldRun.ts';
import type { QuickMethodKind, QuickForm, Triple, YieldSettings } from '../yieldModel.ts';
import { More } from './More.tsx';
import { ScenarioPanel } from './ScenarioPanel.tsx';
import { fmt } from '../gradingReport.ts';

/** The yield of the current layout, recomputed when the layout or the yield settings change. Null until there are lots. */
export function useLayoutYield(): YieldResult | null {
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const roads = useStore((s) => s.sub.roads);
  return useMemo(() => {
    if (doc.mode !== 'subdivision' || !fabric || !roads) return null;
    try { return yieldFromLayout(doc, roads, fabric); } catch { return null; }
  }, [doc, fabric, roads]);
}

const SRC_TAG: Record<Metric['source']['kind'], string> = { ruleset: 'Rule', user: 'You', layout: 'Layout', assumption: 'Assumed', derived: 'Calc' };

function useSetYield() {
  const run = useStore((s) => s.run);
  const y = useStore((s) => s.doc.yield);
  return (label: string, fn: (y: YieldSettings) => YieldSettings, key: string) => run(label, { yield: fn(y) }, key);
}

function MetricRow({ m, r }: { m: Metric; r: YieldResult }) {
  const setWhy = useUi((s) => s.setWhy);
  return (
    <tr data-testid="yield-metric" data-key={m.key}>
      <td>{m.label}</td>
      <td className="num" data-testid={`ym-${m.key}`}>{fmtMetric(m)}</td>
      <td><span className="src" title={describeSource(m.source)} data-kind={m.source.kind}>{SRC_TAG[m.source.kind]}</span></td>
      <td><button className="link small" onClick={() => setWhy({ kind: 'card', why: whyMetric(m, r) })} aria-label={`Why: ${m.label}`} data-testid={`why-ym-${m.key}`}>Why</button></td>
    </tr>
  );
}

function LandBudget({ r }: { r: YieldResult }) {
  const setWhy = useUi((s) => s.setWhy);
  const lines = r.land.lines;
  return (
    <section className="panel" aria-label="Land budget" data-testid="land-budget">
      <h2>Land budget</h2>
      <table className="req">
        <thead><tr><th>Line</th><th className="num">Area</th><th className="num">Of gross</th><th /></tr></thead>
        <tbody>
          <tr data-testid="land-gross"><td>Gross site area</td><td className="num">{fmt.n2(r.land.grossM2 / 1e4)} ha</td><td className="num">100%</td><td><span className="src" title={describeSource(r.land.grossSource)}>{SRC_TAG[r.land.grossSource.kind]}</span></td></tr>
          {lines.filter((l) => l.group === 'takeout').map((l) => (
            <tr key={l.key} data-testid="land-takeout"><td>less {l.label.toLowerCase()}</td><td className="num">{fmt.n2(l.areaM2 / 1e4)} ha</td><td className="num">{fmt.n1(l.percentOfGross)}%</td><td><span className="src" title={describeSource(l.source)}>{SRC_TAG[l.source.kind]}</span></td></tr>
          ))}
          <tr className="sum" data-testid="land-net"><td>Net developable</td><td className="num">{fmt.n2(r.land.netDevelopableM2 / 1e4)} ha</td><td className="num">{fmt.n1((r.land.netDevelopableM2 / r.land.grossM2) * 100)}%</td>
            <td><button className="link small" onClick={() => { const m = r.byKey['land.netDevelopableM2']; if (m) setWhy({ kind: 'card', why: whyMetric(m, r) }); }} data-testid="why-land-net">Why</button></td></tr>
          {lines.filter((l) => l.group === 'non-residential').map((l) => (
            <tr key={l.key}><td>less {l.label.toLowerCase()}</td><td className="num">{fmt.n2(l.areaM2 / 1e4)} ha</td><td className="num">{fmt.n1(l.percentOfGross)}%</td><td /></tr>
          ))}
          {lines.filter((l) => l.group === 'unallocated').map((l) => (
            <tr key={l.key}><td>not in a category (remnants)</td><td className="num">{fmt.n2(l.areaM2 / 1e4)} ha</td><td className="num">{fmt.n1(l.percentOfGross)}%</td><td /></tr>
          ))}
          <tr className="sum" data-testid="land-res"><td>Net residential</td><td className="num">{fmt.n2(r.land.netResidentialM2 / 1e4)} ha</td><td className="num">{fmt.n1((r.land.netResidentialM2 / r.land.grossM2) * 100)}%</td>
            <td><button className="link small" onClick={() => { const m = r.byKey['land.netResidentialM2']; if (m) setWhy({ kind: 'card', why: whyMetric(m, r) }); }}>Why</button></td></tr>
        </tbody>
      </table>
      {r.land.warnings.map((w, i) => <p key={i} className="note">{w}</p>)}
    </section>
  );
}

const NUM = ({ v, set, step = 1, label, testId, min = 0 }: { v: number; set: (n: number) => void; step?: number; label: string; testId?: string; min?: number }) => (
  <label className="field"><span>{label}</span><input type="number" step={step} min={min} value={v} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) set(n); }} data-testid={testId} /></label>
);

function Settings() {
  const y = useStore((s) => s.doc.yield);
  const set = useSetYield();
  const kinds: TakeoutKind[] = ['natural-heritage-hazard', 'buffer', 'school', 'reserve', 'other'];
  return (
    <More id="yield-settings" label="Yield assumptions">
      <p className="muted small">Starting values are assumptions to replace, not standards.</p>
      <h3>Average floor area per unit (m{'\u00b2'})</h3>
      <div className="grid2">
        {(['detached', 'semi-detached', 'townhouse'] as const).map((k) => (
          <NUM key={k} label={k} v={y.gfaPerUnit[k] ?? 0} step={5} set={(n) => set('Floor area per unit', (s) => ({ ...s, gfaPerUnit: { ...s.gfaPerUnit, [k]: n } }), `y-gfa-${k}`)} testId={`y-gfa-${k}`} />
        ))}
      </div>
      <label className="field"><span>Jobs on the site</span>
        <input type="number" min="0" value={y.jobs ?? ''} placeholder="none" onChange={(e) => set('Jobs', (s) => ({ ...s, jobs: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) }), 'y-jobs')} data-testid="y-jobs" />
      </label>
      <h3>Takeouts the layout cannot measure</h3>
      {y.takeouts.map((t) => (
        <div className="row" key={t.id}>
          <select value={t.kind} aria-label="Takeout kind" onChange={(e) => set('Takeout', (s) => ({ ...s, takeouts: s.takeouts.map((x) => (x.id === t.id ? { ...x, kind: e.target.value as TakeoutKind } : x)) }), `y-to-k-${t.id}`)}>
            {kinds.map((k) => <option key={k} value={k}>{TAKEOUT_LABELS[k]}</option>)}
          </select>
          <input type="number" min="0" max="100" step="1" value={t.percent} aria-label="Percent of gross" style={{ width: 64 }} onChange={(e) => set('Takeout', (s) => ({ ...s, takeouts: s.takeouts.map((x) => (x.id === t.id ? { ...x, percent: Math.max(0, Number(e.target.value) || 0) } : x)) }), `y-to-p-${t.id}`)} />
          <span className="muted small">% of gross</span>
          <button onClick={() => set('Remove takeout', (s) => ({ ...s, takeouts: s.takeouts.filter((x) => x.id !== t.id) }), `y-to-rm-${t.id}`)} aria-label="Remove takeout">Remove</button>
        </div>
      ))}
      <button onClick={() => set('Add takeout', (s) => ({ ...s, takeouts: [...s.takeouts, { id: `t${Date.now()}`, kind: 'natural-heritage-hazard', percent: 0 }] }), `y-to-add-${Date.now()}`)} data-testid="add-takeout">Add a takeout</button>
      <h3>Parkland</h3>
      <label className="field"><span>Policy</span>
        <select value={y.parkland.policy} onChange={(e) => set('Parkland policy', (s) => ({ ...s, parkland: { ...s.parkland, policy: e.target.value as 'toronto' | 'planning-act' } }), 'y-pk-policy')} data-testid="y-pk-policy">
          <option value="toronto">Toronto Chapter 415 on the Planning Act</option><option value="planning-act">Planning Act only</option>
        </select>
      </label>
      <label className="field"><span>Process</span>
        <select value={y.parkland.path} onChange={(e) => set('Parkland path', (s) => ({ ...s, parkland: { ...s.parkland, path: e.target.value as 'subdivision' | 'site-plan' } }), 'y-pk-path')}>
          <option value="subdivision">Plan of subdivision (s.51.1)</option><option value="site-plan">Site plan, rezoning or permit (s.42)</option>
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={y.parkland.alternativeRate} onChange={(e) => set('Parkland alternative rate', (s) => ({ ...s, parkland: { ...s.parkland, alternativeRate: e.target.checked } }), 'y-pk-alt')} /> The alternative rate applies here</label>
      <label className="field"><span>Land value per hectare ($)</span>
        <input type="number" min="0" value={y.parkland.landValuePerHa ?? ''} placeholder="for a cash-in-lieu estimate" onChange={(e) => set('Land value', (s) => ({ ...s, parkland: { ...s.parkland, landValuePerHa: e.target.value === '' ? null : Number(e.target.value) } }), 'y-pk-value')} />
      </label>
      <label className="field"><span>Density target to compare with</span>
        <select value={y.densityTarget} onChange={(e) => set('Density target', (s) => ({ ...s, densityTarget: e.target.value }), 'y-target')} data-testid="y-target">
          <option value="none">None</option>
          {DENSITY_TARGETS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
    </More>
  );
}

/** One municipal density, with what it means and whether it is in force, beside the plan's own figure on the same measure. */
function DensityCompare({ r }: { r: YieldResult }) {
  const id = useStore((s) => s.doc.yield.densityLimit);
  const set = useSetYield();
  const limit = DENSITY_LIMITS.find((l) => l.id === id), c = limit && compareDensity(limit, r);
  return (
    <details className="quiet group" data-testid="density-compare">
      <summary>Compare with a municipality</summary>
      <label className="field"><span>Density in an Ontario plan or by-law</span>
        <select value={limit ? id : 'none'} onChange={(e) => set('Density comparison', (s) => ({ ...s, densityLimit: e.target.value }), 'y-limit')} data-testid="y-limit">
          <option value="none">None</option>
          {DENSITY_LIMITS.map((l) => <option key={l.id} value={l.id}>{l.municipality}: {l.designation}{isBinding(l) ? '' : ` (${DENSITY_STATUS[l.status].toLowerCase()})`}</option>)}
        </select>
      </label>
      {limit && c && (
        <div data-testid="density-compared" data-verdict={r.partial ? 'not-testable' : c.verdict}>
          <p className="small">{r.partial ? <><strong>Not testable yet.</strong> Homes are not decided for part of the plan. Without them: {c.text}</> : <><strong>{c.range[0]!.toUpperCase() + c.range.slice(1)}.</strong> {c.text}</>}</p>
          <p className={isBinding(limit) ? 'muted small' : 'small notice'} data-testid="density-status">{DENSITY_STATUS[limit.status]}.{limit.note ? ` ${limit.note}` : ''}</p>
          <p className="muted small">Buildings: {limit.buildings}. <a href={limit.url} target="_blank" rel="noreferrer">{limit.document}</a>, {limit.section}, page {limit.page}. For comparison only: Plot never applies it to the layout.</p>
        </div>
      )}
    </details>
  );
}

function LayoutYield() {
  const r = useLayoutYield();
  const setWhy = useUi((s) => s.setWhy);
  if (!r) return <p className="muted" data-testid="yield-empty">Lay out a subdivision with lots to see its yield. Quick yield works from a parcel area alone.</p>;
  const groups = groupMetrics(r);
  return (
    <>
      {r.partial && <p className="note small" data-testid="yield-partial">{r.partial}</p>}
      <LandBudget r={r} />
      {groups.map((g, i) => (
        <details className="quiet group" key={g.id} open={i === 0} aria-label={g.title} data-testid={`yield-group-${g.id}`}>
          <summary>{g.title}</summary>
          <table className="req"><tbody>{g.metrics.map((m) => <MetricRow key={m.key} m={m} r={r} />)}</tbody></table>
          {g.id === 'parkland' && r.parkland && (
            <p className="muted small" data-testid="parkland-line">
              {r.parkland.exempt ? 'Exempt from parkland.' : `Land: ${fmt.n0(r.parkland.landM2)} m\u00b2. Cash-in-lieu: ${fmt.n0(r.parkland.cashEquivalentM2)} m\u00b2 of land value${r.parkland.cashValue !== null ? `, $${fmt.n0(r.parkland.cashValue)}` : ''}.`}
            </p>
          )}
        </details>
      ))}
      <DensityCompare r={r} />
      {r.violations.length > 0 && (
        <section className="panel" aria-label="Limits broken" data-testid="yield-violations">
          <h2>Limits broken</h2>
          <ul className="list">
            {r.violations.map((v, i) => (
              <li key={i}><span>{v.title}: {fmt.n2(v.provided)} against {fmt.n2(v.required)} {v.unit}</span><button className="link small" onClick={() => setWhy({ kind: 'violation', violation: v })}>Why</button></li>
            ))}
          </ul>
        </section>
      )}
      {r.notes.length > 0 && <details className="quiet"><summary>Notes ({r.notes.length})</summary><ul>{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
      <div className="row" style={{ marginTop: 10 }}>
        <button onClick={() => downloadText('plot-yield.csv', yieldCsv(r), 'text/csv')} data-testid="yield-csv">Download yield CSV</button>
        <button onClick={() => downloadText('plot-land-budget.csv', landBudgetCsv(r.land), 'text/csv')} data-testid="land-csv">Land budget CSV</button>
      </div>
      <Settings />
    </>
  );
}

function Triplet({ label, v, set, step, testId, unit }: { label: string; v: Triple; set: (t: Triple) => void; step: number; testId: string; unit?: string }) {
  const ch = (k: keyof Triple) => (e: React.ChangeEvent<HTMLInputElement>) => { const n = Number(e.target.value); if (Number.isFinite(n)) set({ ...v, [k]: n }); };
  const ok = v.min <= v.likely && v.likely <= v.max;
  return (
    <div className="triple" data-testid={testId} data-ok={ok ? '1' : '0'}>
      <div className="muted small">{label}{unit ? ` (${unit})` : ''}</div>
      <div className="grid3">
        {(['min', 'likely', 'max'] as const).map((k) => (
          <label className="field" key={k}><span>{k === 'likely' ? 'Likely' : k === 'min' ? 'Min' : 'Max'}</span><input type="number" step={step} value={v[k]} onChange={ch(k)} data-testid={`${testId}-${k}`} /></label>
        ))}
      </div>
      {!ok && <p className="note">Needs min, then likely, then max.</p>}
    </div>
  );
}

/** Quick yield: a parcel (or the drawn site), takeouts, a mix and one method, as low, likely and high. Always an estimate. */
export function QuickYieldPanel() {
  const doc = useStore((s) => s.doc);
  const set = useSetYield();
  const q = doc.yield.quick;
  const patch = (fn: (q: QuickForm) => QuickForm, key: string) => set('Quick yield', (s) => ({ ...s, quick: fn(s.quick) }), key);
  const out = useMemo(() => {
    try { return { r: quickYieldFromForm(doc), error: '' }; } catch (e) { return { r: null, error: e instanceof Error ? e.message : 'The form cannot be used.' }; }
  }, [doc]);
  const siteHa = doc.boundary.length >= 3 ? polygonArea({ outer: doc.boundary, holes: [] }) / 1e4 : null;
  const methods: [QuickMethodKind, string][] = [['density', 'Density'], ['fsi', 'FSI'], ['lots', 'Lot sizes']];
  return (
    <div data-testid="quick-yield">
      <p className="muted small">An estimate from a parcel and a few assumptions, not a layout.</p>
      <label className="field"><span>Parcel area (ha){siteHa !== null && q.areaM2 === null ? `, the drawn site is ${siteHa.toFixed(2)}` : ''}</span>
        <input type="number" min="0" step="0.1" value={q.areaM2 === null ? '' : q.areaM2 / 1e4} placeholder={siteHa !== null ? `${siteHa.toFixed(2)} (drawn site)` : 'for example 10'}
          onChange={(e) => patch((f) => ({ ...f, areaM2: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) * 1e4 }), 'q-area')} data-testid="quick-area" />
      </label>
      <Triplet label="Takeouts, share of the parcel" unit="%" v={q.takeoutPercent} step={1} testId="quick-takeout" set={(t) => patch((f) => ({ ...f, takeoutPercent: t }), 'q-takeout')} />
      <div className="seg" role="group" aria-label="Method" style={{ margin: '4px 0 8px' }}>
        {methods.map(([id, label]) => <button key={id} className={q.method === id ? 'on' : ''} aria-pressed={q.method === id} onClick={() => patch((f) => ({ ...f, method: id }), 'q-method')} data-testid={`quick-method-${id}`}>{label}</button>)}
      </div>
      {q.method === 'density' && <Triplet label="Units per net residential hectare" v={q.density} step={1} testId="quick-density" set={(t) => patch((f) => ({ ...f, density: t }), 'q-density')} />}
      {q.method === 'fsi' && (
        <>
          <Triplet label="Floor space index" v={q.fsi} step={0.05} testId="quick-fsi" set={(t) => patch((f) => ({ ...f, fsi: t }), 'q-fsi')} />
          <Triplet label="Efficiency (share of floor area that is saleable)" v={q.efficiency} step={0.01} testId="quick-eff" set={(t) => patch((f) => ({ ...f, efficiency: t }), 'q-eff')} />
          <Triplet label="Average unit size" unit="m2" v={q.unitArea} step={5} testId="quick-unit" set={(t) => patch((f) => ({ ...f, unitArea: t }), 'q-unit')} />
        </>
      )}
      <h3>Mix (share of units)</h3>
      {q.mix.map((t) => (
        <div key={t.id}>
          <div className="row">
            <span style={{ flex: 1 }}>{t.label}</span>
            <input type="number" min="0" step="5" value={t.share} aria-label={`${t.label} share`} style={{ width: 64 }} onChange={(e) => patch((f) => ({ ...f, mix: f.mix.map((x) => (x.id === t.id ? { ...x, share: Math.max(0, Number(e.target.value) || 0) } : x)) }), `q-share-${t.id}`)} data-testid={`quick-share-${t.id}`} />
          </div>
          {q.method === 'lots' && <Triplet label={`${t.label}, lot area per unit`} unit="m2" v={t.lotArea} step={5} testId={`quick-lot-${t.id}`} set={(v) => patch((f) => ({ ...f, mix: f.mix.map((x) => (x.id === t.id ? { ...x, lotArea: v } : x)) }), `q-lot-${t.id}`)} />}
        </div>
      ))}
      {out.error && <p className="note error" data-testid="quick-error">{out.error}</p>}
      {out.r && (
        <>
          <table className="req" data-testid="quick-result">
            <thead><tr><th>Estimate</th><th className="num">Low</th><th className="num">Likely</th><th className="num">High</th></tr></thead>
            <tbody>
              {Object.entries(out.r.range).filter(([, v]) => v.low !== null || v.likely !== null).map(([k, v]) => {
                const m = out.r!.cases.likely.byKey[k];
                if (!m) return null;
                return <tr key={k} data-key={k}><td>{m.label.replace(' (estimate)', '')}</td>{(['low', 'likely', 'high'] as const).map((c) => <td className="num" key={c} data-testid={`quick-${k}-${c}`}>{fmtMetric({ value: v[c], unit: m.unit })}</td>)}</tr>;
              })}
            </tbody>
          </table>
          <p className="muted small" data-testid="quick-label">Estimate. {out.r.assumptions[1]}</p>
          <div className="row"><button onClick={() => downloadText('plot-quick-yield.csv', quickYieldCsv(out.r!), 'text/csv')} data-testid="quick-csv">Download CSV</button></div>
        </>
      )}
    </div>
  );
}

type Tab = 'layout' | 'quick' | 'scenarios';

/** The "Yield and scenarios" tab of the Check card: land budget and yield of the layout, Quick yield, and scenarios. */
export function YieldTabs() {
  const active: Tab = useUi((s) => s.yieldTab);
  const pick = (t: Tab) => useUi.getState().setYieldTab(t);
  return (
    <div data-testid="yield-card">
      <div className="seg" role="group" aria-label="Yield views" style={{ marginBottom: 10 }}>
        {([['layout', 'Layout'], ['quick', 'Quick yield'], ['scenarios', 'Scenarios']] as const).map(([id, label]) => (
          <button key={id} className={active === id ? 'on' : ''} aria-pressed={active === id} onClick={() => pick(id)} data-testid={`yield-tab-${id}`}>{label}</button>
        ))}
      </div>
      {active === 'layout' && <LayoutYield />}
      {active === 'quick' && <QuickYieldPanel />}
      {active === 'scenarios' && <ScenarioPanel />}
    </div>
  );
}

/** Rules step: a short form of the dozen standards a yield test needs, producing a user ruleset that becomes the active by-law. */
export function QuickZoningPanel() {
  const doc = useStore((s) => s.doc);
  const customs = useStore((s) => s.customs);
  const setCustoms = useStore((s) => s.setCustoms);
  const run = useStore((s) => s.run);
  const open = useUi((s) => !!s.more.quickzoning);
  const [form, setForm] = useState<QuickZoningForm | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [done, setDone] = useState('');
  const f = form ?? (open ? quickZoningDefaults(doc) : null);
  const apply = () => {
    if (!f) return;
    const built = buildQuickZoning(doc, f);
    if (!built.ruleset) { setProblems(built.problems); return; }
    const taken = allPresets().map((p) => p.id);
    const res = addImported(customs, taken, built.ruleset, 'zoning');
    if (!res.entry) { setProblems(res.problems); return; }
    setCustoms(res.list);
    run('Quick zoning', { zoningId: res.entry.id, settings: {} }, `quickzoning:${res.entry.id}`);
    setProblems([]);
    setDone(`Now using ${res.entry.ruleset.name}.`);
  };
  return (
    <More id="quickzoning" label="Quick zoning">
      {f && (
        <div data-testid="quick-zoning">
          <p className="muted small">The standards a yield test needs, filled from the by-law in force. Fields you fill replace the by-law's rule and are cited as your input. Leave a field blank to keep the by-law's own value.</p>
          <label className="field"><span>Name</span><input type="text" value={f.name} onChange={(e) => setForm({ ...f, name: e.target.value })} data-testid="qz-name" /></label>
          <label className="field"><span>Where the values come from</span><input type="text" value={f.source ?? ''} placeholder="for example By-law 123, section 4" onChange={(e) => setForm({ ...f, source: e.target.value })} data-testid="qz-source" /></label>
          <div className="grid2">
            {QUICK_ZONING_STANDARDS.map((s) => (
              <label className="field" key={s.field} title={s.title}><span>{s.label}</span>
                <input type="number" step="any" min="0" value={f[s.field] ?? ''} onChange={(e) => setForm({ ...f, [s.field]: e.target.value === '' ? undefined : Number(e.target.value) })} data-testid={`qz-${s.field}`} />
              </label>
            ))}
            {f.maxUnitsPerHa !== undefined && (
              <label className="field"><span>Units per hectare of</span>
                <select value={f.unitsPerHaBasis ?? ''} onChange={(e) => setForm({ ...f, unitsPerHaBasis: (e.target.value || undefined) as QuickZoningForm['unitsPerHaBasis'] })} data-testid="qz-basis">
                  <option value="">The by-law does not say</option><option value="gross">Gross land</option><option value="net">Net land</option>
                </select>
              </label>
            )}
          </div>
          {problems.map((p, i) => <p className="note error" key={i}>{p}</p>)}
          {done && <p className="note" data-testid="qz-done">{done} Edit it later in the ruleset editor.</p>}
          <div className="row">
            <button className="primary" onClick={apply} data-testid="qz-apply">Use this zoning</button>
            <button onClick={() => { setForm(null); setDone(''); setProblems([]); }} data-testid="qz-reset">Reset</button>
          </div>
        </div>
      )}
    </More>
  );
}
