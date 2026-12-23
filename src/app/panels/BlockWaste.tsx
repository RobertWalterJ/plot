import { useStore } from '../store.ts';
import type { PlacedBrief } from '../subdivide.ts';

const n = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 0 });
const some = (v: number, one: string, many: string) => (v > 0 ? [`${n(v)} ${v === 1 ? one : many}`] : []);

/** Waste collection and loading in a laid-out block: what is not met, what was reduced for truck access, and each check with its source. */
export function BlockWaste({ block }: { block: PlacedBrief }) {
  const off = useStore((s) => s.doc.planned.find((p) => p.id === block.id)?.parking?.truck === 'none'), set = useStore((s) => s.setPlannedParking), { waste, wasteCost: cost } = block;
  if (!waste && !off) return null;
  const below = waste?.checks.filter((c) => c.status === 'below') ?? [], took = cost ? [...some(cost.spaces, 'parking space', 'parking spaces'), ...some(cost.homes, 'dwelling unit', 'dwelling units'), ...some(cost.floor, 'm\u00b2 of commercial floor area', 'm\u00b2 of commercial floor area')] : [];
  return (
    <div data-testid="card-waste">
      <dl className="facts">
        <dt>Waste collection and loading</dt><dd data-testid="waste-status">{off ? 'Not provided' : below.length ? `${below.length} ${below.length === 1 ? 'check' : 'checks'} not met` : 'All checks met'}</dd>
        {took.length > 0 && <><dt>Reduced for truck access</dt><dd data-testid="waste-cost">{took.join(', ')}</dd></>}
      </dl>
      {below.length > 0 && <p className="small" data-testid="waste-below">{below.map((c) => `${c.label}: ${c.text}`).join(' ')}</p>}
      <details>
        <summary>Waste collection and loading checks</summary>
        {!block.plan && (
          <label className="field"><span>Collection vehicle access</span>
            <select value={off ? 'none' : ''} data-testid="waste-truck" onChange={(e) => set(block.id, { truck: (e.target.value || undefined) as 'none' | undefined })}>
              <option value="">Provided</option><option value="none">Not provided</option>
            </select>
          </label>
        )}
        {waste?.checks.map((c) => (
          <p className="small" key={c.item} data-testid={`waste-check-${c.item}`}>
            {c.label}: {c.text} <span className="muted">({c.basis === 'none' ? 'no rule' : c.basis === 'draft' ? 'not confirmed' : c.basis}{c.source && c.basis !== 'none' ? <>, {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</> : null})</span>
          </p>
        ))}
      </details>
    </div>
  );
}
