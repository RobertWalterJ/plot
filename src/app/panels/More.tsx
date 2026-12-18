import type { ReactNode } from 'react';
import { useUi } from '../uiStore.ts';

/** Advanced options that expand in place. State is shared so the palette can open them. */
export function More({ id, label = 'More', children }: { id: string; label?: string; children: ReactNode }) {
  const open = useUi((s) => !!s.more[id]);
  const setMore = useUi((s) => s.setMore);
  return (
    <div className="more">
      <button className="more-toggle" aria-expanded={open} onClick={() => setMore(id, !open)} data-testid={`more-${id}`}>
        <span>{label}</span><span aria-hidden="true">{open ? '\u2212' : '+'}</span>
      </button>
      {open && <div className="more-body" data-testid={`more-body-${id}`}>{children}</div>}
    </div>
  );
}
