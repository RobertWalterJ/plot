import { useEffect } from 'react';
import { Canvas } from './Canvas.tsx';
import { Palette } from './panels/Palette.tsx';
import { WhyCard } from './panels/WhyCard.tsx';
import { BasemapAttribution, CrsTag, PlaceCard } from './panels/GisPanels.tsx';
import { RulesetEditor } from './panels/RulesetEditor.tsx';
import { SelectionCard } from './panels/SelectionCard.tsx';
import { useFormalView } from './useSheet.ts';
import { Legend, ResultsStrip, StepCard, StepRail, Toast, Tools, useNarrow } from './panels/Shell.tsx';
import { Shortcuts } from './panels/Shortcuts.tsx';
import { MeasureBar, PlanMenu } from './panels/PlanMenu.tsx';
import { newMeasure } from './measure.ts';
import { ProjectsDialog } from './panels/ProjectsDialog.tsx';
import { About } from './panels/About.tsx';
import { DEFAULTS } from './defaults.ts';
import { saveDoc, useStore } from './store.ts';
import { resetColours } from './theme.ts';
import { useUi, type Step } from './uiStore.ts';
import { installScrub } from './scrub.ts';
import { useParking } from './useParking.ts';
import { useSubdivision } from './useSubdivision.ts';
import { useGrading, useTerrain } from './useGrading.ts';

const hasSelection = (s: Record<string, unknown>) => Object.values(s).some((v) => v !== undefined);

/**
 * Keyboard: Ctrl+K palette, ? shortcuts, Ctrl+Z undo, 1 to 6 steps, F fit.
 * Esc deselects first, then backs out of the tool in use.
 */
export function handleKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement | null;
  const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|number|search)$/.test((t as HTMLInputElement).type)));
  const mod = e.ctrlKey || e.metaKey;
  const ui = useUi.getState();
  if (mod && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    ui.setPalette(!ui.paletteOpen);
    return;
  }
  if (typing) {
    if (e.key === 'Escape') t.blur();
    return;
  }
  const s = useStore.getState();
  if (e.key === 'Escape') {
    if (ui.paletteOpen) ui.setPalette(false);
    else if (ui.clean) ui.setClean(false);
    else if (ui.isolate) ui.setIsolate(false);
    else if (ui.helpOpen) ui.setHelp(false);
    else if (ui.aboutOpen) ui.setAbout(false);
    else if (ui.projectsOpen) ui.setProjects(false);
    else if (s.rulesetEditorOpen) s.setRulesetEditor(false);
    else if (ui.why) ui.setWhy(null);
    else if (ui.menuOpen) ui.setMenu(false);
    else if (ui.context) ui.setContext(null);
    else if (ui.measure) ui.setMeasure(ui.measure.points.length ? newMeasure() : null);
    else if (ui.detailsOpen) ui.setDetails(false);
    else if (hasSelection(s.selection as Record<string, unknown>) || ui.highlight.length) { s.select({}); ui.setHighlight([]); }
    else if (s.placingStation) useStore.setState({ placingStation: false });
    else if (s.placingAccess) useStore.setState({ placingAccess: false });
    else if (s.placingBlock) useStore.setState({ placingBlock: null });
    else if (s.lotTool) s.startLotTool(null);
    else if (s.blockDraft) s.cancelBlock();
    else if (s.streetDraft) s.cancelStreet();
    else if (s.drawing) s.cancelDrawing();
    return;
  }
  if (ui.paletteOpen) return;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) s.redo(); else s.undo();
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    s.redo();
  } else if (e.key === '?') {
    e.preventDefault();
    ui.setHelp(!ui.helpOpen);
  } else if (e.key === 'Enter' && ui.measure && ui.measure.points.length > 1) {
    e.preventDefault();
    ui.setMeasure({ ...ui.measure, done: true });
  } else if (e.key === 'Enter' && s.blockDraft) {
    e.preventDefault();
    if (s.blockDraft.points.length >= 3) s.finishBlock();
  } else if (e.key === 'Enter' && s.streetDraft) {
    e.preventDefault();
    s.finishStreet();
  } else if (e.key === 'Enter' && s.drawing) {
    e.preventDefault();
    if (s.drawing.length >= 3) s.closeDrawing();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && !s.drawing && !s.streetDraft && !s.blockDraft) {
    e.preventDefault();
    if (s.selection.lot) s.editLot({ kind: 'remove', of: { lot: s.selection.lot } });
    else s.deleteSelectedNode();
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && /^[1-6]$/.test(e.key)) {
    ui.setStep(Number(e.key) as Step);
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && e.key.toLowerCase() === 'f') {
    ui.fitPlan();
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && e.key.toLowerCase() === 'm' && s.doc.boundary.length >= 3 && !s.drawing && !s.streetDraft) {
    ui.setMeasure(ui.measure ? null : newMeasure());
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && e.key.toLowerCase() === 'h') {
    ui.setClean(!ui.clean);
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && e.key.toLowerCase() === 't' && s.doc.ground) {
    ui.setTerrainView({ on: !ui.terrainView.on });
  } else if (!mod && !e.altKey && !s.rulesetEditorOpen && e.key.toLowerCase() === 'i') {
    ui.setIsolate(!ui.isolate);
  }
}

function useKeys() {
  useEffect(() => {
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);
}

function useAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, later: ReturnType<typeof setTimeout> | undefined;
    const save = () => { const now = useStore.getState(); saveDoc(now.doc, now.sub.fabricStale ? now.savedPlan ?? undefined : now.sub.planKeys, now.projectId); };
    const unsub = useStore.subscribe((s, prev) => {
      // Which finished plan belongs to it is known later than the change, and must not hold the change back.
      if (s.sub.planKeys !== prev.sub.planKeys || s.projectId !== prev.projectId) { clearTimeout(later); later = setTimeout(save, DEFAULTS.autosaveDelayMs); }
      if (s.doc === prev.doc) return;
      clearTimeout(timer);
      timer = setTimeout(save, DEFAULTS.autosaveDelayMs);
    });
    return () => { clearTimeout(timer); clearTimeout(later); unsub(); };
  }, []);
}

/** Details belong to one selection: close them when it changes. Redraw when the system theme changes. */
function useUiEffects() {
  useEffect(() => {
    const unsub = useStore.subscribe((s, prev) => { if (s.selection !== prev.selection && useUi.getState().detailsOpen) useUi.getState().setDetails(false); });
    const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
    const onChange = () => { resetColours(); useUi.setState((u) => ({ toast: u.toast })); useStore.setState((s) => ({ view: { ...s.view } })); };
    mq?.addEventListener('change', onChange);
    return () => { unsub(); mq?.removeEventListener('change', onChange); };
  }, []);
}

export function App() {
  useKeys();
  useAutosave();
  useParking();
  useSubdivision();
  useTerrain();
  useGrading();
  useUiEffects();
  useEffect(() => installScrub(), []);
  const clean = useUi((s) => s.clean);
  const isolate = useUi((s) => s.isolate);
  const narrow = useNarrow();
  const hasSite = useStore((s) => s.doc.boundary.length >= 3);
  const formalView = useFormalView();
  // The selection card gives way to the menu, and to measuring, which needs the plan clear.
  const menuOpen = useUi((s) => s.context !== null || s.measure !== null);
  return (
    <div className={`app${clean ? ' clean' : ''}`}>
      <div className="canvas-wrap"><Canvas /></div>
      <StepRail />
      <Tools />
      <StepCard />
      {!narrow && <ResultsStrip />}
      {hasSite && !formalView && <Legend />}
      {!menuOpen && <SelectionCard />}
      <PlanMenu />
      <MeasureBar />
      <WhyCard />
      <Toast />
      <PlaceCard />
      <BasemapAttribution />
      <CrsTag />
      <Palette />
      <Shortcuts />
      <About />
      <ProjectsDialog />
      <RulesetEditor />
      {clean && <button className="chip-corner" onClick={() => useUi.getState().setClean(false)} data-testid="clean-chip">Interface hidden. H or Esc brings it back</button>}
      {isolate && !clean && <button className="chip-corner" style={{ left: 'auto', right: 16 }} onClick={() => useUi.getState().setIsolate(false)} data-testid="isolate-chip">Isolating the selection. I or Esc returns</button>}
    </div>
  );
}
