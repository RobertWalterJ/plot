import { newId } from '../core/zones.ts';
import { polygon, polygonArea } from '../geometry/index.ts';
import { freeName, listProjects, projectText, putProject, type KeptProject } from './projects.ts';
import { downloadText } from './download.ts';
import { layoutCurrent, layoutDue, layoutFailed } from './exportAction.ts';
import { find, piecesOf } from './finished.ts';
import { MOST_BYTES, projectFileName, readProject, writeProject } from './projectFile.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';
import { homesOf } from './yieldRun.ts';

/** The open project as a file holds it: the finished plan with it, where the plan on screen is the one for the last change. */
async function openText(): Promise<string> {
  const s = useStore.getState(), plan = s.doc.mode === 'subdivision' && !layoutFailed(s) && s.sub.fabricStatus === 'done' && !s.sub.fabricStale && s.sub.planKeys?.fabric ? s.sub.planKeys : null;
  const keys = [...new Set([...Object.values(plan ?? {}), ...(plan?.fabric ? [piecesOf(plan.fabric)] : []), ...s.scenarios.flatMap((x) => Object.values(x.plan ?? {}))])];
  const results = (await Promise.all(keys.map((k) => find(k)))).filter((r) => r !== undefined);
  return writeProject(s.doc, s.scenarios, s.customs, new Date(), plan, results, s.goals, s.exportSettings);
}
/** Save once the plan on screen is the one for the last change, so the file holds the finished plan. */
export async function saveProject(): Promise<void> {
  if (layoutDue(useStore.getState())) useUi.getState().showToast('Your file will be saved when the layout is ready.');
  await layoutCurrent();
  downloadText(projectFileName(useStore.getState().exportSettings.title.project), await openText(), 'application/json');
}

/** Put the open project in the list, so another can be opened over it. True where it is safely there, or there is nothing to keep. */
export async function putAway(): Promise<boolean> {
  const s = useStore.getState(); if (s.doc.boundary.length < 3 && !s.scenarios.length) return true;
  const id = s.projectId ?? newId('project'), others = (await listProjects()).filter((p) => p.id !== id).map((p) => p.name), f = s.sub.fabric;
  const ok = await putProject({ id, name: freeName(s.exportSettings.title.project.trim() || 'Untitled project', others), savedAt: new Date().toISOString(), lots: s.doc.mode === 'subdivision' && f ? f.metrics.lots : 0, homes: s.doc.mode === 'subdivision' && f ? homesOf(f, null).units : 0, area: s.doc.boundary.length < 3 ? 0 : polygonArea(polygon([...s.doc.boundary])), versions: s.scenarios.length }, await openText());
  if (ok) useStore.setState({ projectId: id });
  return ok;
}
const FULL = 'This browser has no room to keep the open project. Save it to a file, or remove a project from the list, then try again.';
export async function openKept(id: string): Promise<boolean> {
  const toast = useUi.getState().showToast, text = await projectText(id), name = (await listProjects()).find((p) => p.id === id)?.name;
  if (!text) { toast('This project could not be read.'); return false; }
  if (!(await putAway())) { toast(FULL); return false; }
  return useStore.getState().openProject(text, { id, name });
}
export async function newProject(): Promise<boolean> {
  if (!(await putAway())) { useUi.getState().showToast(FULL); return false; }
  useStore.getState().startProject(); useUi.getState().setStep(1); return true;
}
export async function duplicateProject(p: KeptProject): Promise<void> {
  const text = await projectText(p.id); if (!text) return;
  const { size: _, ...about } = p;
  if (!(await putProject({ ...about, id: newId('project'), name: freeName(`${p.name} copy`, (await listProjects()).map((x) => x.name)), savedAt: new Date().toISOString() }, text))) useUi.getState().showToast(FULL);
}

export function openProjectFile(): void {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > MOST_BYTES) { useUi.getState().showToast('This file is too large to be a Plot project.'); return; }
    void f.text().then(async (t) => {
      // Read first: a file that is not a project puts nothing away.
      try { readProject(t); } catch (e) { useUi.getState().showToast(e instanceof Error ? e.message : 'This file could not be read.'); return; }
      const kept = await putAway(); useStore.getState().openProject(t, kept ? {} : undefined);
    }, () => useUi.getState().showToast('This file could not be read.'));
  };
  input.click();
}

/** Lay the plan out again from its inputs, and say what came of it. Every decision stays, and any that no longer fits is listed in Check. */
export async function recalculatePlan(): Promise<void> {
  const lots = () => useStore.getState().sub.fabric?.metrics.lots ?? 0, had = lots();
  useStore.getState().recalculate();
  await new Promise<void>((done) => { if (useStore.getState().sub.fabricStale) { done(); return; } const stop = useStore.subscribe((s) => { if (s.sub.fabricStale) { stop(); done(); } }); });
  await layoutCurrent();
  if (!layoutFailed(useStore.getState())) useUi.getState().showToast(lots() === had ? `The plan was worked out again: ${had} lots, as before.` : `The plan was worked out again: ${lots()} lots, where there were ${had}.`);
}
