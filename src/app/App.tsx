import { useEffect } from 'react';
import { Canvas } from './Canvas.tsx';
import { About } from './panels/About.tsx';
import { BylawPanel } from './panels/BylawPanel.tsx';
import { ParamsPanel } from './panels/ParamsPanel.tsx';
import { SitePanel } from './panels/SitePanel.tsx';
import { StatsPanel } from './panels/StatsPanel.tsx';
import { DEFAULTS } from './defaults.ts';
import { saveDoc, useStore } from './store.ts';
import { useParking } from './useParking.ts';

function useKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|number|search)$/.test((t as HTMLInputElement).type)));
      if (typing) {
        if (e.key === 'Escape') t.blur();
        return;
      }
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo(); else s.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (e.key === 'Enter' && s.drawing) {
        e.preventDefault();
        if (s.drawing.length >= 3) s.closeDrawing();
      } else if (e.key === 'Escape') {
        if (s.drawing) s.cancelDrawing(); else s.select({});
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !s.drawing) {
        e.preventDefault();
        s.deleteSelectedNode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function useAutosave() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useStore.subscribe((s, prev) => {
      if (s.doc === prev.doc) return;
      clearTimeout(timer);
      timer = setTimeout(() => saveDoc(useStore.getState().doc), DEFAULTS.autosaveDelayMs);
    });
    return () => { clearTimeout(timer); unsub(); };
  }, []);
}

export function App() {
  useKeys();
  useAutosave();
  useParking();
  return (
    <div className="app">
      <header className="top">
        <h1>Plot</h1>
        <span className="tag">Surface parking</span>
        <About />
      </header>
      <aside className="side left">
        <SitePanel />
        <BylawPanel />
        <ParamsPanel />
      </aside>
      <main className="center"><Canvas /></main>
      <aside className="side right"><StatsPanel /></aside>
    </div>
  );
}
