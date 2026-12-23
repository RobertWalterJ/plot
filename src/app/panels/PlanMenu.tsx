import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { copyText, planMenu, type MenuItem } from '../contextMenu.ts';
import { measureText, newMeasure } from '../measure.ts';
import { useUi } from '../uiStore.ts';

/** The menu on the plan: right-click, or press and hold on a touch screen. */
export function PlanMenu() {
  const at = useUi((s) => s.context);
  const close = () => useUi.getState().setContext(null);
  const box = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<MenuItem | null>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  useEffect(() => setSub(null), [at]);
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('wheel', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('wheel', away); };
  }, [at]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!at || !el) return;
    setPos({ left: Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 12)), top: Math.max(8, Math.min(at.y, window.innerHeight - el.offsetHeight - 12)) });
    el.querySelector<HTMLElement>('[role^="menuitem"]')?.focus({ preventScroll: true });
  }, [at, sub]);
  if (!at) return null;
  const menu = planMenu(at.at);
  const pick = (i: MenuItem) => { if (i.sub) setSub(i); else { close(); i.run?.(); } };
  const keys = (e: React.KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])], n = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(n + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); }
    else if (e.key === 'ArrowLeft' && sub) setSub(null);
    else if (e.key === 'Escape') { e.stopPropagation(); if (sub) setSub(null); else close(); }
  };
  return (
    <div className="menu plan-menu" ref={box} role="menu" aria-label={menu.title} style={pos} onKeyDown={keys} onContextMenu={(e) => e.preventDefault()} data-testid="plan-menu">
      {sub ? <button role="menuitem" onClick={() => setSub(null)} data-testid="plan-menu-back"><span>{'\u2039'} {sub.label}</span></button>
        : <div className="plan-menu-head"><b>{menu.title}</b>{menu.detail && <span>{menu.detail}</span>}</div>}
      {(sub?.sub ?? menu.items).map((i) => (
        <button key={i.id} role={i.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.on} aria-haspopup={i.sub ? 'menu' : undefined} onClick={() => pick(i)} data-testid={`plan-menu-${i.id}`}>
          <span>{i.label}</span>{i.sub ? <kbd>{'\u203a'}</kbd> : i.on ? <kbd>{'\u2713'}</kbd> : i.hint ? <kbd>{i.hint}</kbd> : null}
        </button>
      ))}
    </div>
  );
}

/** The measuring readout: what to do next, then the figures, with copy and clear. */
export function MeasureBar() {
  const m = useUi((s) => s.measure);
  const set = useUi((s) => s.setMeasure);
  if (!m) return null;
  const text = measureText(m);
  return (
    <div className="hint measure" role="status" data-testid="measure-bar">
      <span data-testid="measure-text">{text || (m.points.length ? 'Click the next point.' : 'Click a point to measure from.')}{text && !m.done && m.points.length >= 3 ? '. Click the first point for an area.' : ''}</span>
      {text && !m.done && <button onClick={() => set({ ...m, done: true })} data-testid="measure-done">Done</button>}
      {text && m.done && <button onClick={() => void copyText(text)} data-testid="measure-copy">Copy</button>}
      {text && m.done && <button onClick={() => set(newMeasure())} data-testid="measure-again">New</button>}
      <button onClick={() => set(null)} aria-label="Stop measuring" data-testid="measure-close">{'\u00d7'}</button>
    </div>
  );
}
