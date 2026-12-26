import { useMemo } from 'react';
import type { BlockUse } from '../../principles/blocks.ts';
import { BLOCK_LABELS } from '../brief.ts';
import { POINT_USES, pointLabel, pointResults } from '../planPoints.ts';
import { useStore } from '../store.ts';

/** Starred points: about where the person wants parks, a school, the mixed-use centre and other uses to go. */
export function PointsPanel() {
  const doc = useStore((s) => s.doc), placing = useStore((s) => s.placingBlock), laying = useStore((s) => s.laying), st = useStore.getState;
  const at = useMemo(() => pointResults(doc.points, doc.planned), [doc.points, doc.planned]);
  if (doc.boundary.length < 3) return null;
  return (
    <section className="panel" aria-label="Preferred locations" data-testid="points-panel">
      <h2>Preferred locations</h2>
      <p className="muted small">Put a star about where a use should go. Plot places a block of that use on suitable land near it. Drag a star to move it.</p>
      {doc.points.map((p) => (
        <div key={p.id} className="brief-item" data-testid="point-item">
          <div className="row">
            <select aria-label="Use" value={p.use} onChange={(e) => st().updatePoint(p.id, { use: e.target.value as BlockUse })} data-testid="point-use">
              {POINT_USES.map((u) => <option key={u} value={u}>{pointLabel({ use: u })}</option>)}
            </select>
            <button className="link" onClick={() => st().removePoint(p.id)} aria-label={`Remove ${pointLabel(p)}`}>Remove</button>
          </div>
          <input type="text" aria-label="Label" maxLength={60} value={p.name ?? ''} placeholder={`Label: ${pointLabel({ use: p.use })}`} onChange={(e) => st().updatePoint(p.id, { name: e.target.value || undefined })} data-testid="point-name" />
          {doc.streets.length > 0 && !laying && <p className="muted small" data-testid="point-status">{status(at.get(p.id) ?? null, p.use)}</p>}
        </div>
      ))}
      <select aria-label="Add a star" value="" onChange={(e) => { if (e.target.value) st().startPlacingBlock({ star: e.target.value as BlockUse }); }} data-testid="point-add">
        <option value="">{placing && 'star' in placing ? 'Click the plan...' : 'Add a star...'}</option>
        {POINT_USES.map((u) => <option key={u} value={u}>{pointLabel({ use: u })}</option>)}
      </select>
    </section>
  );
}

const status = (d: number | null, use: BlockUse) => (d === null ? `No ${BLOCK_LABELS[use].toLowerCase()} block fits here yet.` : d === 0 ? 'The block is at the star.' : `The middle of the block is ${Math.round(d)} m from the star.`);
