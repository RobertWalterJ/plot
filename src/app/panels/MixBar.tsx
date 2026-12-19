import { useRef } from 'react';
import { dragBoundary, nudge, percentages } from '../mixbar.ts';
import { readableOn, typologyFill } from '../theme.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** The housing mix as one stacked bar. Drag the handle between two segments to move share from one to the other. */
export function MixBar() {
  useUi((s) => s.theme);
  const mix = useStore((s) => s.doc.lotMix);
  const setMix = useStore((s) => s.setLotMix);
  const box = useRef<HTMLDivElement>(null);
  const shares = mix.typologies.map((t) => Math.max(0, t.share));
  const total = shares.reduce((s, v) => s + v, 0) || 1;
  const pct = percentages(shares);

  const apply = (next: number[]) => setMix('Mix shares', { ...mix, typologies: mix.typologies.map((t, i) => ({ ...t, share: Math.round(next[i]! * 10) / 10 })) }, 'mixbar');

  const onDown = (i: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = box.current!;
    const rect = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const frac = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      apply(dragBoundary(shares, i, frac * total));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const onKey = (i: number) => (e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? 5 : 1) * (total / 100);
    if (e.key === 'ArrowLeft') { e.preventDefault(); apply(nudge(shares, i, -step)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); apply(nudge(shares, i, step)); }
  };

  return (
    <div data-testid="mixbar">
      <div className="mixbar" ref={box}>
        {mix.typologies.map((t, i) => (
          <div key={t.id} className="seg-part" style={{ width: `${(shares[i]! / total) * 100}%`, background: typologyFill(i), color: readableOn(typologyFill(i)) }} title={`${t.label ?? t.id}: ${pct[i]}%`} data-testid={`mix-seg-${t.id}`} data-pct={pct[i]}>
            {shares[i]! / total > 0.1 ? `${pct[i]}` : ''}
            {i < mix.typologies.length - 1 && (
              <div className="handle" role="slider" tabIndex={0} aria-label={`Share between ${t.label ?? t.id} and ${mix.typologies[i + 1]!.label ?? mix.typologies[i + 1]!.id}`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct.slice(0, i + 1).reduce((a, b) => a + b, 0)}
                onPointerDown={onDown(i)} onKeyDown={onKey(i)} data-testid={`mix-handle-${i}`} />
            )}
          </div>
        ))}
      </div>
      <p className="muted small">{mix.typologies.map((t, i) => `${t.label ?? t.id} ${pct[i]}%`).join(', ')}. Drag a handle to shift share.</p>
    </div>
  );
}
