import { PENDING } from '../../generators/lots/index.ts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
// The logo: outlined wordmark whose colours follow the theme (scripts/brand/make-brand.cjs).
import wordmark from '../plot-wordmark-theme.svg?raw';
import { typologyFill } from '../theme.ts';
import { resolveLotColour, useStore } from '../store.ts';
import { STEPS, LAST_STEP, useUi, type Step } from '../uiStore.ts';
import { newMeasure } from '../measure.ts';
import { viewsFor, viewById } from '../views.ts';
import { bindingFor, planTypes } from '../docmodel.ts';
import { BylawPanel } from './BylawPanel.tsx';
import { ExportPanel } from './ExportPanel.tsx';
import { MetricsPanel } from './MetricsPanel.tsx';
import { MixBar } from './MixBar.tsx';
import { HeldMixes, MixPanel } from './MixPanel.tsx';
import { More } from './More.tsx';
import { ParamsPanel } from './ParamsPanel.tsx';
import type { FabricResult } from '../subdivide.ts';
import { BlocksPanel } from './BlocksPanel.tsx';
import { DecisionsPanel, UnsettledNote } from './DecisionsPanel.tsx';
import { KeptCheck } from './KeptPanel.tsx';
import { PhasesPanel } from './PhasesPanel.tsx';
import { PointsPanel } from './PointsPanel.tsx';
import { CentresPanel } from './CentresPanel.tsx';
import { ParksPanel } from './ParksPanel.tsx';
import { openProjectFile, recalculatePlan, saveProject } from '../projectActions.ts';
import { HouseStyles, PatternChips, PatternCurves, PatternGrid } from './PatternPanel.tsx';
import { PrinciplesPanel } from './PrinciplesPanel.tsx';
import { ReliefPanel } from './ReliefPanel.tsx';
import { SitePanel } from './SitePanel.tsx';
import { StatsPanel } from './StatsPanel.tsx';
import { NewStreetClass, StreetsPanel } from './StreetsPanel.tsx';
import { SuggestPanel } from './SuggestPanel.tsx';
import { SavedByPanel, StalePanel } from './StalePanel.tsx';
import { LandGap, MixGap, PlanError, SubStatsPanel } from './SubStatsPanel.tsx';
import { ZonePanel } from './ZonePanel.tsx';
import type { StatId } from '../why.ts';
import { stepSummaries } from '../steps.ts';
import { LedgerPanel } from './LedgerPanel.tsx';
import { LandFaultsPanel, StreetFaultsPanel, ToFixPanel } from './ToFixPanel.tsx';
import { MapToggle } from './GisPanels.tsx';
import { GradingCheck, GradingOptions } from './GradingPanels.tsx';
import { LidPanel } from './LidPanel.tsx';
import { TerrainControls } from './TopoPanel.tsx';
import { SurveyCheckPanel } from './SurveyPanels.tsx';
import { destinationRows, destinationsOf } from '../destinations.ts';
import { neighbourhoodRule } from '../../principles/centres.ts';
import { movementOf, movementRows } from '../movementOf.ts';
import { designReview } from '../designReview.ts';
import { planCentres, walkScore } from '../centres.ts';
import { planParks } from '../parksPlan.ts';
import { LAND_LABELS, landFill, pathFill, pavementFill } from '../drawSub.ts';
import { colours } from '../theme.ts';
import { homesOf, undecidedHomes } from '../yieldRun.ts';
import { partialText } from '../../yield/index.ts';
import { RIRO_ONLY_NOTE, riroOnly, SINGLE_ACCESS_NOTE, singleAccess } from '../access.ts';

/** Validity gate faults about lot shape (SPEC 7.3), counted apart from leftover land and lot rules. */
const SHAPE_FAULTS: string[] = ['notched', 'jagged', 'narrow', 'pinched-frontage', 'vertices', 'no-envelope', 'sharp-angle', 'hull', 'topology'];
import { YieldTabs } from './YieldPanels.tsx';

/** True at phone width, where the step card is a bottom sheet. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 700px)').matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(max-width: 700px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    on();
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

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
  const sums = stepSummaries(doc, fabric, layout, view, !!doc.ground);
  const hasSite = doc.boundary.length >= 3;
  return (
    <>
      {busy && <div className="progress" data-testid="progress" role="progressbar" aria-label="Working"><i /></div>}
      <nav className="rail" aria-label="Steps">
        <span className="brand" role="img" aria-label="Plot" dangerouslySetInnerHTML={{ __html: wordmark }} />
        {STEPS.map((s) => {
          // A tick means the work of the step is there, not that the person has passed it.
          const done = hasSite && (s.n === 1 || (s.n === 3 && (doc.mode === 'subdivision' ? !!fabric?.lots.length : !!layout)));
          return (
            <button key={s.n} className={`step${done ? ' done' : ''}`} aria-current={step === s.n ? 'step' : undefined} onClick={() => setStep(s.n)} data-testid={`step-${s.n}`} title={`${s.n}. ${s.title}: ${sums[s.n - 1]}${done ? ' (done)' : ''}`}>
              <span className="top"><span className="n" aria-hidden={done ? 'true' : undefined}>{done ? '\u2713' : s.n}</span><span className="t">{s.label}</span>{done && <span className="sr-only"> done</span>}</span>
              <span className="sum" data-testid={`step-sum-${s.n}`}>{sums[s.n - 1]}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}

/** Undo and redo show once there is history. Everything else lives in Ctrl K and one small menu. */
export function Tools() {
  const canUndo = useStore((s) => s.undoStack.length > 0);
  const canRedo = useStore((s) => s.redoStack.length > 0);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const setPalette = useUi((s) => s.setPalette);
  const setHelp = useUi((s) => s.setHelp);
  const open = useUi((s) => s.menuOpen);
  const setMenu = useUi((s) => s.setMenu);
  const st = useStore.getState;
  const dark = theme === 'dark' || (theme === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.tools')) setMenu(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open, setMenu]);
  const item = (label: string, run: () => void, testId: string, hint?: string) => (
    <button role="menuitem" onClick={() => { setMenu(false); run(); }} data-testid={testId}><span>{label}</span>{hint && <kbd>{hint}</kbd>}</button>
  );
  return (
    <div className="tools">
      {(canUndo || canRedo) && <button className="icon" onClick={() => st().undo()} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo-btn">{'\u21B6'}</button>}
      {(canUndo || canRedo) && <button className="icon" onClick={() => st().redo()} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo-btn">{'\u21B7'}</button>}
      <button onClick={() => setPalette(true)} title="Command palette (Ctrl+K)" data-testid="palette-btn">Ctrl K</button>
      <button className="icon" aria-haspopup="menu" aria-expanded={open} aria-label="More: save, open, fit, theme, shortcuts, about" onClick={() => setMenu(!open)} data-testid="menu-btn">{'\u22EF'}</button>
      {open && (
        <div className="menu pop" role="menu" data-testid="menu" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } }}>
          {item('Projects', () => useUi.getState().setProjects(true), 'projects-btn')}
          {item('Save project to a file', saveProject, 'project-save')}
          {useStore.getState().doc.mode === 'subdivision' && item('Work the plan out again', recalculatePlan, 'recalculate')}
          {item('Open a project file', openProjectFile, 'project-open')}
          {item('Fit the plan', () => useUi.getState().fitPlan(), 'fit-btn', 'F')}
          {useStore.getState().doc.boundary.length >= 3 && item('Measure', () => useUi.getState().setMeasure(newMeasure()), 'measure-btn', 'M')}
          {item(dark ? 'Light theme' : 'Dark theme', () => setTheme(dark ? 'light' : 'dark'), 'theme-toggle')}
          <MapToggle />
          {item('Keyboard shortcuts', () => setHelp(true), 'help-btn', '?')}
          {item('About Plot', () => useUi.getState().setAbout(true), 'about-btn')}
        </div>
      )}
    </div>
  );
}

interface CardProps {
  n: Step;
  children: ReactNode;
  /** Header text in place of "Step n of 6 / LABEL". */
  label?: string;
  /** default: Back and a primary Next. quiet: Next is not the primary action. none: no footer. */
  footer?: 'default' | 'quiet' | 'none';
  /** What the collapsed phone sheet shows beside its handle (defaults to Next). */
  peek?: ReactNode;
}

function Card({ n, children, label, footer = 'default', peek }: CardProps) {
  const open = useUi((s) => s.cardOpen);
  const sheetOpen = useUi((s) => s.sheetOpen);
  const setOpen = useUi((s) => s.setCardOpen);
  const setSheet = useUi((s) => s.setSheetOpen);
  const setStep = useUi((s) => s.setStep);
  const narrow = useNarrow();
  const title = STEPS[n - 1]!;
  if (!open) return <button className="card-tab machine" onClick={() => setOpen(true)} data-testid="card-open">{n} {title.label}</button>;
  const next = n < LAST_STEP ? <button className={footer === 'default' ? 'primary' : ''} onClick={() => setStep((n + 1) as Step)} data-testid="card-next">Next: {STEPS[n]!.title}</button> : null;
  const foot = footer === 'none' ? null : (
    <footer>
      {n > 1 ? <button onClick={() => setStep((n - 1) as Step)} data-testid="card-back">Back</button> : <span />}
      {next ?? <span />}
    </footer>
  );
  if (narrow) {
    return (
      <section className={`card sheet machine${sheetOpen ? '' : ' collapsed'}`} aria-label={`Step ${n}: ${title.title}`} data-testid={`card-${n}`}>
        <button className="handle" onClick={() => setSheet(!sheetOpen)} aria-expanded={sheetOpen} aria-label={sheetOpen ? 'Collapse the panel' : 'Expand the panel'} data-testid="sheet-handle">
          <span className="grip" aria-hidden="true" /><span>{label ?? `${n} ${title.label}`}</span>
        </button>
        <ResultsStrip inline />
        {sheetOpen ? (<><div className="body">{children}</div>{foot}</>) : <div className="peek">{peek ?? next}</div>}
      </section>
    );
  }
  return (
    <section className="card machine" aria-label={`Step ${n}: ${title.title}`} data-testid={`card-${n}`}>
      <header><span>{label ?? `Step ${n} of ${LAST_STEP} / ${title.label}`}</span><button onClick={() => setOpen(false)} aria-label="Hide this card" data-testid="card-collapse">Hide</button></header>
      <div className="body">{children}</div>
      {foot}
    </section>
  );
}

/** Shown where a step has nothing to work on yet. One primary action: go and add a site. */
export function NeedSite({ what }: { what: string }) {
  const setStep = useUi((s) => s.setStep);
  return (
    <section className="panel" aria-label="No site" data-testid="need-site">
      <h2>Add a site first</h2>
      <p className="muted small">{what}</p>
      <div className="row"><button className="primary" onClick={() => setStep(1)} data-testid="need-site-go">Go to Step 1, Site</button></div>
    </section>
  );
}

const useHasSite = () => useStore((s) => s.doc.boundary.length >= 3);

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
  const empty = useStore((s) => s.doc.boundary.length === 0 && !s.drawing && !s.gis);
  const draw = useStore((s) => s.startDrawing);
  return (
    <Card n={1} label={empty ? 'Start' : undefined} footer={empty ? 'none' : 'default'} peek={empty ? <button className="primary" onClick={() => draw()}>Draw a boundary</button> : undefined}>
      <SitePanel />
    </Card>
  );
}

export function RulesCard() {
  return <Card n={2}><BylawPanel /></Card>;
}

export function LayoutCard() {
  const mode = useStore((s) => s.doc.mode);
  const hasSite = useHasSite();
  return (
    <Card n={3} footer={hasSite ? 'default' : 'quiet'}>
      {!hasSite ? <NeedSite what="Streets, lots and parking need a boundary to work in." /> : (
        <>
          <ModeSwitch />
          {mode === 'parking' ? <ParamsPanel /> : (
            <>
              <StreetsPanel />
              <section className="panel" aria-label="Neighbourhood type"><h2>Neighbourhood type</h2><PatternChips /></section>
              <section className="panel" aria-label="Street pattern"><h2>Street pattern</h2><PatternCurves /></section>
              <CentresPanel />
              <ParksPanel />
              <PointsPanel />
              <BlocksPanel />
              <PhasesPanel />
              <DecisionsPanel />
              <HeldMixes />
              <More id="layout-mix" label="Housing mix">
                <HouseStyles />
                <MixBar />
                <section className="panel"><h2>Housing mix</h2><MixPanel /></section>
              </More>
              <More id="layout-blocks" label="Blocks"><ZonePanel /></More>
              <More id="layout-advanced" label="Advanced layout">
                <NewStreetClass />
                <section className="panel"><h2>Street grid</h2><PatternGrid /></section>
                <PrinciplesPanel />
                <ParamsPanel blocks />
              </More>
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** Homes on the lots and in the blocks placed for the block list, and their net density. */
const homesIn = (f: FabricResult) => {
  const { units, net } = homesOf(f, null);
  // A block whose homes are not decided makes these the figures for the rest of the plan.
  const open = undecidedHomes(f), more = open.length ? ' +' : '';
  return { units: `${units}${more}`, perHa: net.toFixed(1), partial: partialText(open) };
};

/** The figures the strip shows, each with its Why. The strip itself is plain text. */
function FigureRows() {
  const mode = useStore((s) => s.doc.mode);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const setWhy = useUi((s) => s.setWhy);
  const rows: [string, string | number, StatId][] = mode === 'subdivision'
    ? (fabric ? [
      ['Lots', fabric.metrics.lots, 'lots'], ['Units', homesIn(fabric).units, 'units'], ['Units per net ha', homesIn(fabric).perHa, 'density'],
      ...(fabric.parking.length > 0 ? [['Stalls', fabric.stalls, 'stalls'] as [string, number, StatId]] : []), ['Relief', fabric.metrics.relief, 'relief'],
    ] : [])
    : (layout ? [
      ['Stalls', layout.metrics.stalls, 'stalls'], ['Accessible', layout.metrics.accessibleA + layout.metrics.accessibleB, 'accessible'],
      ['Landscape', `${layout.metrics.landscapePercent.toFixed(0)}%`, 'landscape'], ['Relief', layout.violations.length, 'relief'],
    ] : []);
  if (rows.length === 0) return null;
  return (
    <>
    {mode === 'subdivision' && fabric && homesIn(fabric).partial && <p className="note small" data-testid="figures-partial">{homesIn(fabric).partial}</p>}
    <ul className="list" data-testid="figure-rows">
      {rows.map(([k, v, id]) => (
        <li key={id}><span>{k}</span><span className="mono">{v}</span><button className="link small" onClick={() => setWhy({ kind: 'stat', id })} aria-label={`Why: ${k} ${v}`} data-testid={`why-${id}`}>Why</button></li>
      ))}
    </ul>
    </>
  );
}

/** The single-access flag and, for a subdivision, the right-in, right-out only flag (SPEC 4.4), shown once on the Check step. */
function SingleAccessNote() {
  const one = useStore((s) => singleAccess(s.doc.accessPoints));
  const riro = useStore((s) => s.doc.mode === 'subdivision' && riroOnly(s.doc.accessPoints));
  return (
    <>
      {one && <p className="note" data-testid="single-access-flag">{SINGLE_ACCESS_NOTE}</p>}
      {riro && <p className="note" data-testid="riro-only-flag">{RIRO_ONLY_NOTE}</p>}
    </>
  );
}

/** Municipal design guidance against the plan, each line with the guide it comes from. Worked out only while it is open. */
function DesignReview() {
  const [open, setOpen] = useState(false);
  return (
    <details className="quiet" data-testid="design-review" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-testid="design-review-open">Design review</summary>
      {open && <DesignReviewList />}
    </details>
  );
}

function DesignReviewList() {
  const { streets, accessPoints, principles, zoningId, boundary, besideHouses, surroundings } = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric), row = useStore((s) => s.sub.roads?.row);
  const items = useMemo(() => (fabric && row ? designReview({ streets, accessPoints, principles, zoningId, boundary, besideHouses, surroundings }, fabric, row) : []), [streets, accessPoints, principles, zoningId, boundary, besideHouses, surroundings, fabric, row]);
  if (!items.length) return <p className="muted small">Lay out streets and lots first.</p>;
  return (
    <>
      <p className="muted small">Advice from municipal design guides. It is not a by-law check, and your municipality may ask for something else.</p>
      <ul className="review" data-testid="design-review-list">
        {[...items].sort((a, b) => Number(a.ok) - Number(b.ok)).map((r, i) => (
          <li key={`${r.id}${i}`} data-ok={r.ok ? '1' : '0'}>
            <strong>{r.ok ? 'Meets' : 'Look at'}</strong> {r.text}
            <details className="quiet"><summary>Source</summary><p className="muted small">{r.source.document}, {r.source.clause}: {r.source.text}</p></details>
          </li>
        ))}
      </ul>
    </>
  );
}

/** How the plan walks: what homes can reach on foot, and how direct the way is. Worked out only while it is open. */
function WalkScore() {
  const [open, setOpen] = useState(false);
  return (
    <details className="quiet" data-testid="walk-score" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-testid="walk-score-open">Walking</summary>
      {open && <WalkScoreList />}
    </details>
  );
}

function WalkScoreList() {
  const doc = useStore((s) => s.doc), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads);
  const rows = useMemo(() => (fabric && roads ? walkScore(doc, fabric, roads.bulbs.map((b) => ({ centre: b.centre, radius: b.fittedStreetLineRadius })), planCentres(doc, roads, fabric)) : []), [doc, fabric, roads]);
  if (!rows.length) return <p className="muted small">Lay out streets and lots first.</p>;
  return (
    <>
      <p className="muted small">Homes within a 400 m walk along streets and paths, about five minutes. These are measures, not by-law checks.</p>
      <ul className="review" data-testid="walk-score-list">
        {rows.map((r) => <li key={r.id} data-id={r.id} data-ok={r.ok === false ? '0' : '1'}>{r.label}: <strong>{r.value}</strong>{r.note ? <span className="muted">{` ${r.note}`}</span> : null}</li>)}
      </ul>
    </>
  );
}

/** Which routes the plan gives cars, trucks and people, with any closures (SPEC 6.15). Worked out only while it is open. */
function Movement() {
  const [open, setOpen] = useState(false);
  return (
    <details className="quiet" data-testid="movement" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-testid="movement-open">Movement</summary>
      {open && <MovementList />}
    </details>
  );
}

function MovementList() {
  const streets = useStore((s) => s.doc.streets), accessPoints = useStore((s) => s.doc.accessPoints), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), select = useStore((s) => s.select);
  const rows = useMemo(() => (fabric && roads ? movementRows({ streets, accessPoints }, movementOf({ streets, accessPoints }, roads, fabric)) : []), [streets, accessPoints, fabric, roads]);
  const openSpace = useStore((s) => s.doc.openSpace), stale = useStore((s) => !!s.sub.fabricStale || s.sub.fabricStatus !== 'done'), walk = neighbourhoodRule('walk').value;
  const places = useMemo(() => (fabric && roads && !stale ? destinationRows(destinationsOf({ streets, accessPoints, openSpace }, roads, fabric, walk), walk) : []), [streets, accessPoints, openSpace, fabric, roads, stale, walk]);
  if (!rows.length) return <p className="muted small">Lay out streets and lots first.</p>;
  return (
    <>
      <p className="muted small">Routes and distances along streets and rear lanes. Turn restrictions are not counted, and this is not a traffic forecast. For emergency, waste and service trucks it says where they are allowed, not whether the street suits them: width, turning, grade and pavement strength are separate checks for the municipality and the fire service.</p>
      <ul className="review" data-testid="movement-list">
        {rows.map((r) => <li key={r.id} data-id={r.id} data-ok={r.ok === false ? '0' : '1'}>{r.ok === false && <strong>Look at </strong>}{r.text}{r.street && <> <button className="link small" onClick={() => select({ street: r.street! })}>Show</button></>}</li>)}
      </ul>
      {places.length > 0 && <>
        <h3>Getting to parks, schools and shops</h3>
        <ul className="review" data-testid="destination-list">
          {places.map((r) => <li key={r.id} data-id={r.id} data-ok={r.ok === null ? '' : r.ok ? '1' : '0'}>{r.ok === false && <strong>Look at </strong>}{r.text} <button className="link small" onClick={() => useStore.getState().frameTo([r.at])}>Show</button></li>)}
        </ul>
      </>}
    </>
  );
}

function CheckBody() {
  const mode = useStore((s) => s.doc.mode);
  if (mode !== 'subdivision') {
    return (
      <>
        <LedgerPanel />
        <SingleAccessNote />
        <SurveyCheckPanel />
        <StatsPanel />
        <details className="quiet"><summary data-testid="all-figures">Why these figures</summary><FigureRows /></details>
      </>
    );
  }
  return (
    <>
      <LedgerPanel />
      <PlanError />
      <SavedByPanel />
      <StalePanel />
      <SuggestPanel />
      <LandFaultsPanel />
      <StreetFaultsPanel />
      <ToFixPanel />
      <UnsettledNote />
      <KeptCheck />
      <SingleAccessNote />
      <SurveyCheckPanel />
      <MixGap />
      <LandGap />
      <WalkScore />
      <Movement />
      <DesignReview />
      <ReliefPanel />
      <details className="quiet" data-testid="all-figures-details">
        <summary data-testid="all-figures">Statistics and how they are calculated</summary>
        <FigureRows />
        <SubStatsPanel />
        <MetricsPanel />
      </details>
    </>
  );
}

export function CheckCard() {
  const tab = useUi((s) => s.checkTab);
  const setTab = useUi((s) => s.setCheckTab);
  const hasSite = useHasSite();
  return (
    <Card n={4} footer={hasSite ? 'default' : 'quiet'}>
      <div className="seg tabs" role="group" aria-label="Check views">
        <button className={tab === 'check' ? 'on' : ''} aria-pressed={tab === 'check'} onClick={() => setTab('check')} data-testid="check-tab-check">Check</button>
        <button className={tab === 'yield' ? 'on' : ''} aria-pressed={tab === 'yield'} onClick={() => setTab('yield')} data-testid="check-tab-yield">Yield and versions</button>
      </div>
      {tab === 'yield' ? <YieldTabs /> : hasSite ? <CheckBody /> : <NeedSite what="The check reads rules against a layout. Quick yield, under Yield and scenarios, needs no site." />}
    </Card>
  );
}

/** Step 5: what the ground does. Terrain views, grading and drainage. */
export function AnalyseCard() {
  const hasSite = useHasSite();
  const hasGround = useStore((s) => !!s.doc.ground);
  const laid = useStore((s) => !!s.sub.fabric);
  const mode = useStore((s) => s.doc.mode);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const setStep = useUi((s) => s.setStep);
  // Arriving with ground and a layout, show the grading; leaving, put the mock-up back.
  useEffect(() => {
    const u = useUi.getState(), s = useStore.getState();
    if (s.doc.ground && s.doc.mode === 'subdivision' && u.view === 'mockup') u.setView('grading');
    return () => { if (useUi.getState().view === 'grading') useUi.getState().setView('mockup'); };
  }, []);
  const grading = view === 'grading';
  return (
    <Card n={5} footer={hasGround ? 'default' : 'quiet'}>
      {!hasGround ? (
        <section className="panel" aria-label="No ground" data-testid="need-ground">
          <h2>Import elevation data first</h2>
          <p className="muted small">Terrain views, grading and drainage start from existing ground levels: a survey, points or an elevation model (DXF, CSV or GeoTIFF).</p>
          <div className="row"><button className="primary" onClick={() => { setStep(1); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="import-topo"], [data-testid="topo-input"]')?.click(), 80); }} data-testid="need-ground-go">Import a topo file</button></div>
        </section>
      ) : (
        <>
          <section className="panel" aria-label="Terrain"><h2>Terrain</h2><TerrainControls /></section>
          <section className="panel" aria-label="Grading" data-testid="ground-views">
            <h2>Grading</h2>
            {!hasSite ? <p className="muted small">Draw or load a site to grade it.</p> : mode !== 'subdivision' ? <p className="muted small">Grading works on a subdivision layout. Switch to Subdivision on Step 3.</p> : (
              <>
                <div className="chips">
                  <button className={grading ? 'on' : ''} aria-pressed={grading} onClick={() => setView(grading ? 'mockup' : 'grading')} data-testid="layout-grading">Show grading on the plan</button>
                </div>
                {grading && <GradingOptions />}
              </>
            )}
          </section>
          {grading && mode === 'subdivision' && <GradingCheck />}
        </>
      )}
      {mode === 'subdivision' && laid && <section className="panel" aria-label="Low impact development"><LidPanel /></section>}
    </Card>
  );
}

/** Step 6: choose the sheet, then Export. */
export function ExportCard() {
  const mode = useStore((s) => s.doc.mode);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const showToast = useUi((s) => s.showToast);
  const hasSite = useHasSite();
  const active = viewById(view);
  const Options = active.Options;
  const applies = active.modes.includes(mode) && !active.requiresGround;
  useEffect(() => { if (!applies) setView('mockup'); }, [applies, setView]);
  return (
    <Card n={6} footer={hasSite ? 'default' : 'quiet'}>
      {!hasSite ? <NeedSite what="Drawings and tables are made from a laid-out site." /> : (
        <>
          <section className="panel" aria-label="View">
            <h2>Sheet</h2>
            <div className="chips" role="group" aria-label="View">
              {viewsFor(mode, false).map((v) => (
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
        </>
      )}
    </Card>
  );
}

export function StepCard() {
  const step = useUi((s) => s.step);
  return step === 1 ? <SiteCard /> : step === 2 ? <RulesCard /> : step === 3 ? <LayoutCard /> : step === 4 ? <CheckCard /> : step === 5 ? <AnalyseCard /> : <ExportCard />;
}

/** The results readout, once there is a result: plain figures. Why lives on the Check card. */
export function ResultsStrip({ inline = false }: { inline?: boolean }) {
  const mode = useStore((s) => s.doc.mode);
  const fabric = useStore((s) => s.sub.fabric);
  const stale = useStore((s) => !!s.sub.fabricStale || s.sub.status === 'running');
  // A first layout is shown while the leftover search runs (SPEC Phase 14): current, but not yet final.
  const resolving = useStore((s) => s.sub.fabricStatus === 'resolving');
  // Lots of blocks the running layout has finished and drawn so far (SPEC Phase 14).
  const progress = useStore((s) => s.sub.progress?.length ?? 0);
  const laying = useStore((s) => s.laying);
  // Plot says so where it could not lay the plan out: a blank drawing with no reason reads as a plan still to come.
  const failed = useStore((s) => s.sub.error);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const genBusy = useStore((s) => s.gen.status === 'running');
  const setStep = useUi((s) => s.setStep);
  const cell = (k: string, v: string | number, id: string) => (
    <div className="cell"><span className="k">{k}</span><span className="v" data-testid={id}>{v}</span></div>
  );
  const more = <button className="cell go" onClick={() => setStep(4)} aria-label="Open the check step" data-testid="strip-open-check"><span className="k">Check</span><span className="v">{'\u2192'}</span></button>;
  const cls = `strip machine${inline ? ' inline' : ''}`;

  if (mode === 'subdivision') {
    if (!fabric) return laying ? <div className={cls} role="group" aria-label="Results" data-testid="results-strip" data-stale="1">{cell('Streets', 'Drawing', 'strip-laying')}</div> : failed ? <div className={cls} role="alert" data-testid="plan-failed">{cell('Plan', 'Could not be laid out', 'strip-failed')}{more}</div> : null;
    const m = fabric.metrics;
    return (
      <div className={cls} role="group" aria-label="Results" data-testid="results-strip" data-stale={stale || laying ? '1' : '0'} data-resolving={resolving ? '1' : '0'} data-progress={progress} data-gate-faults={fabric.validity?.filter((f) => !f.review).length ?? 0} data-leftover-faults={fabric.validity?.filter((f) => !f.review && !SHAPE_FAULTS.includes(f.kind)).length ?? 0} data-shape-faults={fabric.validity?.filter((f) => !f.review && SHAPE_FAULTS.includes(f.kind)).length ?? 0} data-review-lots={fabric.lots.filter((l) => l.review).length}>
        {cell('Lots', m.lots, 'strip-lots')}
        {cell('Units', homesIn(fabric).units, 'strip-units')}
        {cell('Units/net ha', homesIn(fabric).perHa, 'strip-density')}
        {fabric.parking.length > 0 && cell('Stalls', fabric.stalls, 'strip-stalls')}
        {cell('Relief', m.relief, 'strip-relief')}
        {laying && cell('Streets', 'Drawing', 'strip-laying')}
        {failed && !laying && cell('Last change', 'Could not be laid out', 'strip-failed')}
        {resolving && cell('Still dividing', `${fabric.remnants.filter((r) => r.reason === PENDING).length} pieces`, 'strip-pending')}
        {more}
      </div>
    );
  }
  if (!layout) return null;
  return (
    <div className={cls} role="group" aria-label="Results" data-testid="results-strip" data-stale={genBusy ? '1' : '0'}>
      {cell('Stalls', layout.metrics.stalls, 'stall-count')}
      {cell('Accessible', layout.metrics.accessibleA + layout.metrics.accessibleB, 'strip-accessible')}
      {cell('Landscape', `${layout.metrics.landscapePercent.toFixed(0)}%`, 'strip-landscape')}
      {cell('Relief', layout.violations.length, 'strip-relief')}
      {more}
    </div>
  );
}

/** Colour key as a one-line chip. It opens to the key, the colour choice and the plan toggles. */
export function Legend() {
  const mode = useStore((s) => s.doc.mode);
  const doc = useStore((s) => s.doc);
  const typologies = planTypes(doc);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const choice = useStore((s) => s.lotColour);
  const setLotColour = useStore((s) => s.setLotColour);
  const open = useUi((s) => s.legendOpen);
  const setOpen = useUi((s) => s.setLegend);
  const show = useUi();
  useUi((s) => s.theme);
  const blocks = doc.zones.children.filter((c) => c.kind === 'block');
  const relief = fabric?.lots.filter((l) => l.status === 'relief' || l.status === 'action').length ?? 0;
  const attention = mode === 'subdivision' ? relief > 0 || blocks.some((b) => bindingFor(doc, b.id).mode === 'flex') : (layout?.violations.length ?? 0) > 0;
  const colour = resolveLotColour(choice, attention);
  const sw = (bg: string) => <span className="swatch" style={{ background: bg }} />;
  // Every use on the plan, in the colour the plan draws it.
  const C = colours(), uses = [...new Set([...(fabric?.remnants ?? []).flatMap((r) => r.use ?? []), ...(fabric?.placed ?? []).map((b) => b.use)])].filter((u) => u !== 'walkway' || !fabric?.walkways.length);
  const items: [string, string][] = mode === 'parking'
    ? [['Stall', 'var(--bg)'], ['Accessible', 'var(--fill-access)'], ['Aisle', 'var(--fill-road)'], ['Landscape', 'var(--fill-open)']]
    : [
      ...typologies.map((t, i): [string, string] => [t.label ?? t.id, typologyFill(i)]),
      ...(fabric?.liveWork?.length ? [['Live-work space', landFill(C, 'mixed_use')] as [string, string]] : []),
      ...(fabric?.massings.length ? [['Apartments', 'var(--fill-apt)'] as [string, string]] : []),
      ...(fabric?.parking.length ? [['Parking', 'var(--fill-parking)'] as [string, string]] : []),
      ...(fabric?.openSpace.length ? [['Open space', 'var(--fill-open)'] as [string, string]] : []),
      ...(fabric?.walkways.length ? [['Walkway', 'var(--fill-walk)'] as [string, string]] : []),
      [fabric?.lanes.length ? 'Street and lane' : 'Street', 'var(--fill-road)'],
      ...uses.map((u): [string, string] => [LAND_LABELS[u], landFill(C, u)]),
      ...(fabric?.remnants.some((r) => !r.use) ? [['Leftover land', 'var(--fill-remnant)'] as [string, string]] : []),
    ];
  const toggle = (label: string, key: 'showNumbers' | 'showEnvelopes' | 'showCentrelines' | 'showEdgeDims' | 'showBlockLabels' | 'showHouses', testId: string) => (
    <label className="check" key={key}><input type="checkbox" checked={show[key]} onChange={(e) => show.setShow({ [key]: e.target.checked })} data-testid={testId} /> {label}</label>
  );
  return (
    <aside className="legend machine" aria-label="Legend" data-testid="legend" data-open={open ? '1' : '0'}>
      <button className="legend-chip" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Hide the legend' : 'Show the legend'} data-testid="legend-chip">
        <span className="chip-sw" aria-hidden="true">{items.slice(0, 3).map(([l, bg]) => <span key={l} className="swatch" style={{ background: bg }} />)}</span>
        <span>{colour === 'status' ? 'Rule checks' : mode === 'subdivision' ? 'Land use' : 'Parking'}{colour === 'status' && relief > 0 ? `, ${relief} relief` : ''}</span>
        <span aria-hidden="true">{open ? '\u2212' : '+'}</span>
      </button>
      {open && (
        <div className="body">
          <ul className="list">{items.map(([label, bg]) => (<li key={label}>{sw(bg)}<span>{label}</span></li>))}</ul>
          <div className="seg" role="group" aria-label="Colour by">
            <button className={colour === 'typology' ? 'on' : ''} aria-pressed={colour === 'typology'} onClick={() => setLotColour('typology')} data-testid="colour-typology">{mode === 'subdivision' ? 'Land use' : 'Parking'}</button>
            <button className={colour === 'status' ? 'on' : ''} aria-pressed={colour === 'status'} onClick={() => setLotColour('status')} data-testid="colour-status">Rule checks</button>
          </div>
          {mode === 'subdivision' && show.showHouses && doc.streets.length > 0 && <p className="muted small" data-testid="legend-streets">Closer in, streets show {sw(pavementFill(C))} pavement and {sw('var(--fill-walk)')} sidewalk. Ring with a dot: street light. Circle (H): fire hydrant. Square (T): transformer.</p>}
          {fabric?.placed?.some((b) => b.town || b.flats || b.shops || b.plan) && <p className="muted small" data-testid="legend-doors">Solid triangle: principal entrance.{fabric.placed.some((b) => b.flats) && ' Outlined triangle: secondary entrance. Arrow pointing out: exit only. Pair of small triangles: service double doors.'}</p>}
          {(fabric?.parkPlanting || fabric?.placed?.some((b) => b.land)) && <p className="muted small" data-testid="legend-trees">Trees: circle for shade, star for evergreen, rose for flowering. Dashed rings: berm.</p>}
          {show.showGreenRoute && planParks(doc, useStore.getState().sub.roads, fabric)?.route && <p className="muted small" data-testid="legend-route">Green line: green route, solid on paths and through parks, dashed along streets with no path.{show.showHouses && doc.streetDesign.paths && <> Closer in, {sw(pathFill(C))} is the walking and cycling path beside a street, with outlines where it crosses.</>}</p>}
          {fabric?.lots.some((l) => l.review) && <p className="muted small">Blue dashes: lot to review.</p>}
          {colour === 'status' && <p className="muted small">Plain: passes the loaded checks. One hatch: inside the flexible limits. Cross-hatch: needs zoning relief.</p>}
          <h3>On the plan</h3>
          {mode === 'subdivision' && toggle('Lot numbers', 'showNumbers', 'opt-numbers')}
          {mode === 'subdivision' && toggle('Buildings and landscape', 'showHouses', 'opt-houses')}
          {mode === 'subdivision' && toggle('Building envelopes', 'showEnvelopes', 'opt-envelopes')}
          {mode === 'subdivision' && toggle('Street centrelines', 'showCentrelines', 'opt-centrelines')}
          {mode === 'subdivision' && toggle('Block labels', 'showBlockLabels', 'opt-blocklabels')}
          {toggle('Boundary dimensions', 'showEdgeDims', 'opt-edgedims')}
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
