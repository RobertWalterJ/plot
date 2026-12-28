import { downloadText } from './download.ts';
import { layoutCurrent, layoutDue, layoutFailed } from './exportAction.ts';
import { find, piecesOf } from './finished.ts';
import { MOST_BYTES, projectFileName, writeProject } from './projectFile.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';

/** Save once the plan on screen is the one for the last change, so the file holds the finished plan. */
export async function saveProject(): Promise<void> {
  if (layoutDue(useStore.getState())) useUi.getState().showToast('Your file will be saved when the layout is ready.');
  await layoutCurrent();
  const s = useStore.getState(), plan = s.doc.mode === 'subdivision' && !layoutFailed(s) && s.sub.fabricStatus === 'done' && s.sub.planKeys?.fabric ? s.sub.planKeys : null;
  const keys = [...new Set([...Object.values(plan ?? {}), ...(plan?.fabric ? [piecesOf(plan.fabric)] : []), ...s.scenarios.flatMap((x) => Object.values(x.plan ?? {}))])];
  const results = (await Promise.all(keys.map((k) => find(k)))).filter((r) => r !== undefined);
  downloadText(projectFileName(s.exportSettings.title.project), writeProject(s.doc, s.scenarios, s.customs, new Date(), plan, results, s.goals), 'application/json');
}

export function openProjectFile(): void {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > MOST_BYTES) { useUi.getState().showToast('This file is too large to be a Plot project.'); return; }
    void f.text().then((t) => useStore.getState().openProject(t), () => useUi.getState().showToast('This file could not be read.'));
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
