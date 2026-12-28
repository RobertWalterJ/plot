import { downloadText } from './download.ts';
import { MOST_BYTES, projectFileName, writeProject } from './projectFile.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';

export function saveProject(): void {
  const s = useStore.getState();
  downloadText(projectFileName(s.exportSettings.title.project), writeProject(s.doc, s.scenarios, s.customs), 'application/json');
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
