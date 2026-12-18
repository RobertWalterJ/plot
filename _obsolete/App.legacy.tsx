import { useEffect } from 'react';
import { Canvas } from './Canvas.tsx';
import { About } from './panels/About.tsx';
import { BylawPanel } from './panels/BylawPanel.tsx';
import { ParamsPanel } from './panels/ParamsPanel.tsx';
import { SitePanel } from './panels/SitePanel.tsx';
import { StatsPanel } from './panels/StatsPanel.tsx';
import { LotDetail } from './panels/LotDetail.tsx';
import { MassingDetail } from './panels/MassingDetail.tsx';
import { MetricsPanel } from './panels/MetricsPanel.tsx';
import { PatternPanel } from './panels/PatternPanel.tsx';
import { PrinciplesPanel } from './panels/PrinciplesPanel.tsx';
import { MixPanel } from './panels/MixPanel.tsx';
import { StreetsPanel } from './panels/StreetsPanel.tsx';
import { SubStatsPanel } from './panels/SubStatsPanel.tsx';
import { ExportPanel } from './panels/ExportPanel.tsx';
import { RulesetEditor } from './panels/RulesetEditor.tsx';
import { ReliefPanel } from './panels/ReliefPanel.tsx';
import { ScenarioPanel } from './panels/ScenarioPanel.tsx';
import { ZonePanel } from './panels/ZonePanel.tsx';
import { DEFAULTS } from './defaults.ts';
import { saveDoc, useStore } from './store.ts';
import { useParking } from './useParking.ts';
import { useSubdivision } from './useSubdivision.ts';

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
      } else if (e.key === 'Enter' && s.streetDraft) {
        e.preventDefault();
        s.finishStreet();
      } else if (e.key === 'Enter' && s.drawing) {
        e.preventDefault();
        if (s.drawing.length >= 3) s.closeDrawing();
      } else if (e.key === 'Escape') {
        if (s.placingStation) useStore.setState({ placingStation: false }); else if (s.streetDraft) s.cancelStreet(); else if (s.drawing) s.cancelDrawing(); else s.select({});
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !s.drawing && !s.streetDraft) {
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
  useSubdivision();
  const mode = useStore((s) => s.doc.mode);
  const setMode = useStore((s) => s.setMode);
  const sub = mode === 'subdivision';
  return (
    <div className="app">
      <header className="top">
        <h1>Plot</h1>
        <div className="seg" role="group" aria-label="Mode">
          <button className={!sub ? 'on' : ''} aria-pressed={!sub} onClick={() => setMode('parking')} data-testid="mode-parking">Parking</button>
          <button className={sub ? 'on' : ''} aria-pressed={sub} onClick={() => setMode('subdivision')} data-testid="mode-subdivision">Subdivision</button>
        </div>
        <About />
      </header>
      <aside className="side left">
        <SitePanel />
        {sub && <StreetsPanel />}
        <BylawPanel />
        {sub ? <><PatternPanel /><MixPanel /><PrinciplesPanel /></> : <ParamsPanel />}
        {sub && <ParamsPanel />}
      </aside>
      <main className="center"><Canvas /></main>
      <RulesetEditor />
      <aside className="side right">
        {sub ? (<><LotDetail /><MassingDetail /><ZonePanel /><SubStatsPanel /><MetricsPanel /><ReliefPanel /><ScenarioPanel /><ExportPanel /></>) : <><StatsPanel /><ExportPanel /></>}
      </aside>
    </div>
  );
}
