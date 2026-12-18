import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCommands, searchCommands } from '../commands.ts';
import { useUi } from '../uiStore.ts';

/** Ctrl+K: every action and setting, searchable by words. */
export function Palette() {
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const commands = useMemo(() => (open ? buildCommands() : []), [open]);
  const results = useMemo(() => searchCommands(commands, q), [commands, q]);

  useEffect(() => { if (open) { setQ(''); setIdx(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  if (!open) return null;
  const run = (i: number) => {
    const c = results[i];
    if (!c) return;
    setOpen(false);
    // Run after the palette has closed so focus moves cleanly.
    setTimeout(() => c.run(), 0);
  };
  return (
    <div className="palette-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }} data-testid="palette-bg">
      <div className="palette machine" role="dialog" aria-label="Command palette" data-testid="palette">
        <input ref={input} value={q} placeholder="Type to search actions and settings" aria-label="Search commands" data-testid="palette-input"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(results.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); run(idx); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
          }} />
        <ul ref={list} role="listbox" data-testid="palette-list">
          {results.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onMouseDown={(e) => { e.preventDefault(); run(i); }} data-testid="palette-item">
              <span>{c.label}</span>
              <span className="g">{c.shortcut ? <span className="sc">{c.shortcut} </span> : null}{c.group}</span>
            </li>
          ))}
          {results.length === 0 && <li aria-selected="false"><span className="muted">Nothing matches. Try other words.</span></li>}
        </ul>
      </div>
    </div>
  );
}
