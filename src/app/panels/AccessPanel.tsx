import { useMemo } from 'react';
import { MOVEMENT_LABEL, singleAccess, suggestAccess, type AccessMovement } from '../access.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { roadClasses } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { More } from './More.tsx';

/** Access points (SPEC 4.4), on Step 1 under a collapsed section. Suggestions are shown, never used until confirmed. */
export function AccessPanel() {
  const doc = useStore((s) => s.doc);
  const placing = useStore((s) => s.placingAccess);
  const open = useUi((s) => !!s.more.access);
  const st = useStore.getState;
  const classes = useMemo(() => roadClasses(defaultPresetIds(doc)), [doc]);
  const suggestions = useMemo(() => (open ? suggestAccess(doc.boundary, doc.reference, doc.survey, doc.accessPoints) : []), [open, doc.boundary, doc.reference, doc.survey, doc.accessPoints]);
  const n = doc.accessPoints.length;
  const label = n ? `Access points (${n})` : 'Access points';

  return (
    <More id="access" label={label}>
      <p className="muted small">Where traffic enters the site. Proposed streets meet the boundary only here. A future connection is a road stub to neighbouring land.</p>
      {n > 0 && (
        <ol className="list" data-testid="access-list">
          {doc.accessPoints.map((a, i) => (
            <li key={a.id} data-testid="access-point">
              <span>{i + 1}</span>
              <select value={a.externalClass} aria-label={`Access ${i + 1} street class`} onChange={(e) => st().updateAccessPoint(a.id, { externalClass: e.target.value })}>
                {[...new Set([a.externalClass, ...classes])].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={a.movement} aria-label={`Access ${i + 1} movement`} data-testid="access-movement" onChange={(e) => st().updateAccessPoint(a.id, { movement: e.target.value as AccessMovement })}>
                {(Object.keys(MOVEMENT_LABEL) as AccessMovement[]).map((m) => <option key={m} value={m}>{MOVEMENT_LABEL[m]}</option>)}
              </select>
              <button className="link" onClick={() => st().removeAccessPoint(a.id)} aria-label={`Remove access ${i + 1}`}>Remove</button>
            </li>
          ))}
        </ol>
      )}
      {singleAccess(doc.accessPoints) && <p className="note small" data-testid="single-access">Single access. Shown on the Check step.</p>}
      {suggestions.length > 0 && (
        <ul className="list" data-testid="access-suggestions">
          {suggestions.map((s) => (
            <li key={s.key}>
              <span className="muted">Suggested, where {s.from} meets the boundary</span>
              <button onClick={() => st().placeAccess(s.at)} data-testid="access-use">Use</button>
            </li>
          ))}
        </ul>
      )}
      <button onClick={() => (placing ? useStore.setState({ placingAccess: false }) : st().startPlacingAccess())} aria-pressed={placing} data-testid="access-add">
        {placing ? 'Click the boundary' : 'Add access point'}
      </button>
    </More>
  );
}
