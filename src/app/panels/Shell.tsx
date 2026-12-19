import { useEffect, type ReactNode } from 'react';
import { typologyFill } from '../theme.ts';
import { useStore } from '../store.ts';
import { STEPS, useUi, type Step } from '../uiStore.ts';
import { viewsFor } from '../views.ts';
import { BylawPanel } from './BylawPanel.tsx';
import { ExportPanel } from './ExportPanel.tsx';
import { MetricsPanel } from './MetricsPanel.tsx';
import { MixBar } from './MixBar.tsx';
import { MixPanel } from './MixPanel.tsx';
import { More } from './More.tsx';
import { ParamsPanel } from './ParamsPanel.tsx';
import { PatternChips, PatternCurves, PatternGrid } from './PatternPanel.tsx';
import { PrinciplesPanel } from './PrinciplesPanel.tsx';
import { ReliefPanel } from './ReliefPanel.tsx';
import { ScenarioPanel } from './ScenarioPanel.tsx';
import { SitePanel } from './SitePanel.tsx';
import { StatsPanel } from './StatsPanel.tsx';
import { StreetsPanel } from './StreetsPanel.tsx';
import { SubStatsPanel } from './SubStatsPanel.tsx';
import { ZonePanel } from './ZonePanel.tsx';
import { viewById } from '../views.ts';
import type { StatId } from '../why.ts';
import { stepSummaries } from '../steps.ts';
import { LedgerPanel } from './LedgerPanel.tsx';
import { MapToggle } from './GisPanels.tsx';
import { GradingCheck } from './GradingPanels.tsx';
import { QuickZoningPanel, YieldCheck } from './YieldPanels.tsx';

/** True while a layout is being worked out (drives the red progress line and the dimmed strip). */
export function useBusy(): boolean {
  const mode = useStore((s) => s.doc.mode);
  const subBusy = useStore((s) => !!s.sub.fabricStale || s.sub.status === 'running');
  const genBusy = useStore((s) => s.gen.status === 'running');
  return mode === 'subdivision' ? subBusy : genBusy;
}

export function StepRail() {
  const step = useUi((s) => s.step);
  const setStep = useUi((s) => s.setStep);
  const busy = useBusy();
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const view = useUi((s) => s.view);
  const sums = stepSummaries(doc, fabric, layout, view);
  return (
    <>
      {busy && <div className="progress" data-testid="progress" role="progressbar" aria-label="Working"><i /></div>}
      <nav className="rail" aria-label="Steps">
        <span className="brand">Plot</span>
        {STEPS.map((s) => (
          <button key={s.n} className="step" aria-current={step === s.n ? 'step' : undefined} onClick={() => setStep(s.n)} data-testid={`step-${s.n}`} title={`${s.n}. ${s.title}: ${sums[s.n - 1]}`}>
            <span className="top"><span className="n">{s.n}</span><span className="t">{s.label}</span></span>
            <span className="sum" data-testid={`step-sum-${s.n}`}>{sums[s.n - 1]}</span>
          </button>
        ))}
      </nav>
    </>
  );
}

export function Tools() {
  const canUndo = useStore((s) => s.undoStack.length > 0);
  const canRedo = useStore((s) => s.redoStack.length > 0);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const setPalette = useUi((s) => s.setPalette);
  const setHelp = useUi((s) => s.setHelp);
  const st = useStore.getState;
  const dark = theme === 'dark' || (theme === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <div className="tools">
      <button className="icon" onClick={() => st().undo()} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo-btn">{'\u21B6'}</button>
      <button className="icon" onClick={() => st().redo()} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo-btn">{'\u21B7'}</button>
      <MapToggle />
      <button className="wide-only" onClick={() => st().fit()} title="Fit the site (F)" data-testid="fit-btn">Fit</button>
      <button className="wide-only" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label="Switch between light and dark" data-testid="theme-toggle">{dark ? 'Light' : 'Dark'}</button>
      <button onClick={() => setPalette(true)} title="Command palette (Ctrl+K)" data-testid="palette-btn">Ctrl K</button>
      <button className="icon wide-only" onClick={() => setHelp(true)} aria-label="Shortcuts" title="Shortcuts (?)" data-testid="help-btn">?</button>
    </div>
  );
}

function Card({ n, wide, children }: { n: Step; wide?: boolean; children: ReactNode }) {
  const open = useUi((s) => s.cardOpen);
  const setOpen = useUi((s) => s.setCardOpen);
  const setStep = useUi((s) => s.setStep);
  const title = STEPS[n - 1]!;
  if (!open) return <button className="card-tab machine" onClick={() => setOpen(true)} data-testid="card-open">{n} {title.label}</button>;
  return (
    <section className={`card machine${wide ? ' wide' : ''}`} aria-label={`Step ${n}: ${title.title}`} data-testid={`card-${n}`}>
      <header><span>Step {n} of 5 / {title.label}</span><button onClick={() => setOpen(false)} aria-label="Hide this card" data-testid="card-collapse">Hide</button></header>
      <div className="body">{children}</div>
      <footer>
        {n > 1 ? <button onClick={() => setStep((n - 1) as Step)} data-testid="card-back">Back</button> : <span />}
        {n < 5 ? <button className="primary" onClick={() => setStep((n + 1) as Step)} data-testid="card-next">Next: {STEPS[n]!.title}</button> : <span />}
      </footer>
    </section>
  );
}

function ModeSwitch() {
  const mode = useStore((s) => s.doc.mode);
  const setMode = useStore((s) => s.setMode);
  return (
    <div className="row" role="group" aria-label="What to lay out">
      <div className="seg">
        <button className={mode === 'parking' ? 'on' : ''} aria-pressed={mode === 'parking'} onClick={() => setMode('parking')} data-testid="mode-parking">Parking</button>
        <button className={mode === 'subdivision' ? 'on' : ''} aria-pressed={mode === 'subdivision'} onClick={() => setMode('subdivision')} data-testid="mode-subdivision">Subdivision</button>
      </div>
    </div>
  );
}

export function SiteCard() {
  return <Card n={1}><SitePanel /></Card>;
}

export function RulesCard() {
  return <Card n={2}><BylawPanel /><section className="panel" aria-label="Quick zoning"><QuickZoningPanel /></section></Card>;
}

function GroundViewSwitch() {
  const hasGround = useStore((s) => !!s.doc.ground);
  const mode = useStore((s) => s.doc.mode);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const terrainOn = useUi((s) => s.terrainView.on);
  const setTerrain = useUi((s) => s.setTerrainView);
  if (!hasGround) return null;
  return (
    <section className="panel" aria-label="Ground" data-testid="ground-views">
      <h2>On the plan</h2>
      <div className="chips">
        <button className={terrainOn ? 'on' : ''} aria-pressed={terrainOn} onClick={() => setTerrain({ on: !terrainOn })} data-testid="layout-terrain">Terrain</button>
        {mode === 'subdivision' && <button className={view === 'grading' ? 'on' : ''} aria-pressed={view === 'grading'} onClick={() => setView(view === 'grading' ? 'mockup' : 'grading')} data-testid="layout-grading">Grading</button>}
      </div>
    </section>
  );
}

export function LayoutCard() {
  const mode = useStore((s) => s.doc.mode);
  return (
    <Card n={3}>
      <ModeSwitch />
      <GroundViewSwitch />
      {mode === 'parking' ? <ParamsPanel /> : (
        <>
          <StreetsPanel />
          <section className="panel" aria-label="Pattern"><h2>Pattern</h2><PatternChips /><PatternCurves /></section>
          <section className="panel" aria-label="Mix"><h2>Housing mix</h2><MixBar /></section>
          <More id="layout" label="More">
            <section className="panel"><h2>Mix details</h2><MixPanel /></section>
            <section className="panel"><h2>Street grid</h2><PatternGrid /></section>
            <PrinciplesPanel />
            <ZonePanel />
            <ParamsPanel blocks />
          </More>
        </>
      )}
    </Card>
  );
}

function GradingCheckIfGround() {
  const hasGround = useStore((s) => !!s.doc.ground);
  return hasGround ? <GradingCheck /> : null;
}

/** Parking projects have no units, so only Quick yield applies. */
function YieldCheckQuick() {
  const setOpen = useUi((s) => s.setYieldOpen);
  return (
    <section className="panel" aria-label="Yield">
      <h2>Yield</h2>
      <p className="muted small">A parking layout has no units. Quick yield works from a parcel area.</p>
      <div className="row"><button onClick={() => { setOpen(true, 'quick'); }} data-testid="open-quick-yield">Quick yield</button></div>
    </section>
  );
}

export function CheckCard() {
  const mode = useStore((s) => s.doc.mode);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const big = mode === 'subdivision' ? fabric?.metrics.units : layout?.metrics.stalls;
  return (
    <Card n={4} wide>
      {big !== undefined && (
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <span className="display" data-testid="big-number">{big}</span>
          <span className="mono">{mode === 'subdivision' ? 'Units' : 'Stalls'}</span>
        </div>
      )}
      <LedgerPanel />
      {mode === 'subdivision' ? <><SubStatsPanel /><GradingCheckIfGround /><YieldCheck /><MetricsPanel /><ReliefPanel /><ScenarioPanel /></> : <><StatsPanel /><YieldCheckQuick /></>}
    </Card>
  );
}

export function DraftCard() {
  const mode = useStore((s) => s.doc.mode);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const showToast = useUi((s) => s.showToast);
  const hasGround = useStore((s) => !!s.doc.ground);
  const active = viewById(view);
  const Options = active.Options;
  // A view that does not apply to this mode (the mode changed) or needs ground that is gone falls back to the mock-up.
  const applies = active.modes.includes(mode) && (!active.requiresGround || hasGround);
  useEffect(() => { if (!applies) setView('mockup'); }, [applies, setView]);
  return (
    <Card n={5}>
      <section className="panel" aria-label="View">
        <h2>View</h2>
        <div className="chips" role="group" aria-label="View">
          {viewsFor(mode, hasGround).map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} aria-pressed={view === v.id} aria-disabled={v.ready ? undefined : true}
              onClick={() => (v.ready ? setView(v.id) : showToast(`${v.label} is coming later`))} title={v.description} data-testid={`view-${v.id}`}>
              {v.label}{v.ready ? '' : ' (soon)'}
            </button>
          ))}
        </div>
        <p className="muted small">{active.description}</p>
        {Options && <Options />}
      </section>
      <ExportPanel />
    </Card>
  );
}

export function StepCard() {
  const step = useUi((s) => s.step);
  return step === 1 ? <SiteCard /> : step === 2 ? <RulesCard /> : step === 3 ? <LayoutCard /> : step === 4 ? <CheckCard /> : <DraftCard />;
}

/** The results readout: always visible once there is a result. Each figure opens its Why card. */
export function ResultsStrip() {
  const mode = useStore((s) => s.doc.mode);
  const fabric = useStore((s) => s.sub.fabric);
  const stale = useStore((s) => !!s.sub.fabricStale || s.sub.status === 'running');
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const genBusy = useStore((s) => s.gen.status === 'running');
  const setStep = useUi((s) => s.setStep);
  const setWhy = useUi((s) => s.setWhy);
  const setYieldOpen = useUi((s) => s.setYieldOpen);
  const cell = (k: string, v: string | number, id: string, stat: StatId) => (
    <button className="cell" onClick={() => setWhy({ kind: 'stat', id: stat })} aria-label={`Why: ${k} ${v}`} data-testid={`why-${stat}`}>
      <span className="k">{k}</span><span className="v" data-testid={id}>{v}</span>
    </button>
  );
  const more = <button className="cell go" onClick={() => setStep(4)} aria-label="Open the check step" data-testid="strip-open-check"><span className="k">Check</span><span className="v">{'\u2192'}</span></button>;

  if (mode === 'subdivision') {
    if (!fabric) return null;
    const m = fabric.metrics;
    return (
      <div className="strip machine" role="group" aria-label="Results" data-testid="results-strip" data-stale={stale ? '1' : '0'}>
        {cell('Lots', m.lots, 'strip-lots', 'lots')}
        {cell('Units', m.units, 'strip-units', 'units')}
        {cell('Units/ha', m.unitsPerHa.toFixed(1), 'strip-density', 'density')}
        {fabric.parking.length > 0 && cell('Stalls', fabric.stalls, 'strip-stalls', 'stalls')}
        {cell('Relief', m.relief, 'strip-relief', 'relief')}
        <button className="cell go" onClick={() => setYieldOpen(true, 'layout')} aria-label="Open the yield card" data-testid="strip-yield"><span className="k">Yield</span><span className="v">{'\u2192'}</span></button>
        {more}
      </div>
    );
  }
  if (!layout) return null;
  return (
    <div className="strip machine" role="group" aria-label="Results" data-testid="results-strip" data-stale={genBusy ? '1' : '0'}>
      {cell('Stalls', layout.metrics.stalls, 'stall-count', 'stalls')}
      {cell('Accessible', layout.metrics.accessibleA + layout.metrics.accessibleB, 'strip-accessible', 'accessible')}
      {cell('Landscape', `${layout.metrics.landscapePercent.toFixed(0)}%`, 'strip-landscape', 'landscape')}
      {cell('Relief', layout.violations.length, 'strip-relief', 'relief')}
      {more}
    </div>
  );
}

/** Colour key and the compliance toggle. */
export function Legend() {
  const mode = useStore((s) => s.doc.mode);
  const typologies = useStore((s) => s.doc.lotMix.typologies);
  const fabric = useStore((s) => s.sub.fabric);
  const lotColour = useStore((s) => s.lotColour);
  const setLotColour = useStore((s) => s.setLotColour);
  const open = useUi((s) => s.legendOpen);
  const setOpen = useUi((s) => s.setLegend);
  useUi((s) => s.theme);
  const sw = (bg: string) => <span className="swatch" style={{ background: bg }} />;
  const items: [string, string][] = mode === 'parking'
    ? [['Stall', 'var(--bg)'], ['Accessible', 'var(--fill-access)'], ['Aisle', 'var(--fill-road)'], ['Landscape', 'var(--fill-open)']]
    : [
      ...typologies.map((t, i): [string, string] => [t.label ?? t.id, typologyFill(i)]),
      ...(fabric?.massings.length ? [['Apartments', 'var(--fill-apt)'] as [string, string]] : []),
      ...(fabric?.parking.length ? [['Parking', 'var(--fill-parking)'] as [string, string]] : []),
      ...(fabric?.openSpace.length ? [['Open space', 'var(--fill-open)'] as [string, string]] : []),
      ...(fabric?.walkways.length ? [['Walkway', 'var(--fill-walk)'] as [string, string]] : []),
      ['Street', 'var(--fill-road)'],
      ...(fabric?.remnants.length ? [['Remnant', 'var(--fill-remnant)'] as [string, string]] : []),
    ];
  return (
    <aside className="legend machine" aria-label="Legend" data-testid="legend">
      <header><span>Legend</span><button onClick={() => setOpen(!open)} aria-label={open ? 'Hide legend' : 'Show legend'}>{open ? '\u2212' : '+'}</button></header>
      {open && (
        <div className="body">
          <ul className="list">{items.map(([label, bg]) => (<li key={label}>{sw(bg)}<span>{label}</span></li>))}</ul>
          <div className="seg" role="group" aria-label="Colour by">
            <button className={lotColour === 'typology' ? 'on' : ''} aria-pressed={lotColour === 'typology'} onClick={() => setLotColour('typology')} data-testid="colour-typology">Program</button>
            <button className={lotColour === 'status' ? 'on' : ''} aria-pressed={lotColour === 'status'} onClick={() => setLotColour('status')} data-testid="colour-status">Compliance</button>
          </div>
          {lotColour === 'status' && <p className="muted small">Plain: passes. One hatch: flex. Cross-hatch: relief.</p>}
        </div>
      )}
    </aside>
  );
}

export function Toast() {
  const t = useUi((s) => s.toast);
  if (!t) return null;
  return <div className="toast machine" role="status" data-testid="toast">{t}</div>;
}

/** Before there is a site: a worked example. Draw, import, or try a sample, and where the command palette is. */
export function EmptyState() {
  const hasSite = useStore((s) => s.doc.boundary.length > 0);
  const drawing = useStore((s) => s.drawing);
  const st = useStore.getState;
  if (hasSite || drawing) return null;
  return (
    <section className="empty machine" aria-label="Start" data-testid="empty-state">
      <header><span>Start</span></header>
      <div className="body">
        <button className="primary" onClick={() => { st().setMode('subdivision'); st().loadSampleSubdivision(); useUi.getState().setStep(3); }} data-testid="empty-sample">Try a sample site</button>
        <button onClick={() => { st().setMode('subdivision'); st().loadSampleSuburb(); useUi.getState().setStep(3); }} data-testid="empty-suburb">Sample suburb</button>
        <button onClick={() => st().startDrawing()} data-testid="empty-draw">Draw a boundary</button>
        <button onClick={() => { useUi.getState().reveal({ step: 1 }); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="import-file"]')?.click(), 60); }} data-testid="empty-import">Import DXF or GeoJSON</button>
        <button onClick={() => { useUi.getState().setYieldOpen(true, 'quick'); }} data-testid="empty-quick-yield">Quick yield</button>
        <p className="muted small">Ctrl+K opens every command.</p>
      </div>
    </section>
  );
}
