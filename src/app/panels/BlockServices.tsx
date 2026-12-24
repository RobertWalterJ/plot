import { useState } from 'react';
import type { PlacedBrief } from '../subdivide.ts';
import { CheckRow } from './CheckRow.tsx';

/** Site services of a laid-out block (fire route, transformer, where waste and loading stand) or the site of a school: what is not met, then each check with its source. */
export function BlockServices({ block: { services, use } }: { block: PlacedBrief }) {
  // Held here, so the list stays open while the block is laid out again.
  const [open, setOpen] = useState(false);
  if (!services?.checks.length) return null;
  const below = services.checks.filter((c) => c.status === 'below'), title = use === 'school' ? 'School site' : 'Site services';
  return (
    <div data-testid="card-services">
      <dl className="facts">
        <dt>{title}</dt><dd data-testid="services-status">{below.length ? `${below.length} ${below.length === 1 ? 'check' : 'checks'} not met` : 'All checks met'}</dd>
      </dl>
      {below.length > 0 && <p className="small" data-testid="services-below">{below.map((c) => `${c.label}: ${c.text}`).join(' ')}</p>}
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{title} checks</summary>
        {services.checks.map((c) => <CheckRow key={c.item} check={c} testid={`services-check-${c.item}`} />)}
      </details>
    </div>
  );
}
