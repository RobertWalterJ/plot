import { useStore } from '../store.ts';
import type { PlacedBrief } from '../subdivide.ts';
import type { LandscapeCheck } from '../../principles/blockLandscape.ts';

const n = (v: number, d = 0) => v.toLocaleString('en-CA', { maximumFractionDigits: d });
const value = (c: LandscapeCheck, v: number) => `${n(v, c.unit === 'm' ? 1 : 0)}${c.unit === '%' ? '%' : c.unit ? ` ${c.unit}` : ''}`;
const rule = (c: LandscapeCheck) => (c.required === null ? 'no rule found' : `${c.sense === 'least' ? 'at least' : 'at most'} ${value(c, c.required)}`);
const some = (v: number, one: string, many: string) => (v > 0 ? [`${n(v)} ${v === 1 ? one : many}`] : []);

/** The planting of a laid-out block: what is drawn, what it cost, and each check with where its number comes from. */
export function BlockPlanting({ block }: { block: PlacedBrief }) {
  const favour = useStore((s) => s.doc.planned.find((p) => p.id === block.id)?.parking?.favour), set = useStore((s) => s.setPlannedParking), { land, cost } = block;
  if (!land) return null;
  const share = land.checks.find((c) => c.item === 'share')!, below = land.checks.filter((c) => c.status === 'below');
  const evergreen = land.trees.filter((t) => t.kind === 'evergreen').length;
  const took = cost ? [...some(cost.spaces, 'parking space', 'parking spaces'), ...some(cost.homes, 'dwelling unit', 'dwelling units'), ...some(cost.floor, 'm\u00b2 of commercial floor area', 'm\u00b2 of commercial floor area')] : [];
  return (
    <div data-testid="card-planting">
      <dl className="facts">
        <dt>Trees</dt><dd data-testid="planting-trees">{land.trees.length}</dd>
        {evergreen > 0 && <><dt>Evergreen</dt><dd>{evergreen}</dd></>}
        {land.berms.length > 0 && <><dt>Berms</dt><dd>{land.berms.length} ({n(land.berms.reduce((s, b) => s + b.volume, 0))}{'\u00a0m\u00b3'})</dd></>}
        <dt>Planted</dt><dd>{n(share.provided)}%</dd>
        {took.length > 0 && <><dt>Reduced for landscaping</dt><dd data-testid="planting-cost">{took.join(', ')}</dd></>}
      </dl>
      {below.length > 0 && <p className="small" data-testid="planting-below">{below.map((c) => `${c.label}: ${value(c, c.provided)}, ${rule(c)}.`).join(' ')}</p>}
      <details>
        <summary>Planting checks</summary>
        {(block.shops ?? block.flats ?? block.plan) && (
          <label className="field"><span>Comes first</span>
            <select value={favour ?? ''} data-testid="planting-favour" onChange={(e) => set(block.id, { favour: (e.target.value || undefined) as 'parking' | undefined })}>
              <option value="">Planting</option><option value="parking">Parking</option>
            </select>
          </label>
        )}
        {land.checks.map((c) => <p className="small" key={c.item} title={c.source} data-testid={`planting-check-${c.item}`}>{c.label}: {value(c, c.provided)} <span className="muted">({rule(c)}{c.basis === 'by-law' ? ', by-law' : ''})</span></p>)}
      </details>
    </div>
  );
}
