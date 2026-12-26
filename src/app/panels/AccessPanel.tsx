import { useMemo } from 'react';
import { EXTERNAL_LABEL, MOVEMENT_LABEL, singleAccess, suggestAccess, keptLand, type AccessMovement } from '../access.ts';
import { EXTERNAL_CLASSES, externalClassOf } from '../../principles/mainStreets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { More } from './More.tsx';

/** Access points (SPEC 4.4), on Step 1 under a collapsed section. Suggestions are shown, never used until confirmed. */
export function AccessPanel() {
  const doc = useStore((s) => s.doc);
  const placing = useStore((s) => s.placingAccess);
  const open = useUi((s) => !!s.more.access);
  const st = useStore.getState;
  const suggestions = useMemo(() => (open ? suggestAccess(doc.boundary, doc.reference, doc.survey, doc.accessPoints, doc.surroundings, keptLand(doc.openSpace)) : []), [open, doc.boundary, doc.reference, doc.survey, doc.accessPoints, doc.surroundings, doc.openSpace]);
  const n = doc.accessPoints.length;
  const label = n ? `Access points (${n})` : 'Access points';

  return (
    <More id="access" label={label}>
      <p className="muted small">Where traffic enters the site. Proposed streets meet the boundary only here. Set the class of the road outside each one: the main street favours the busier roads. A future connection is a road stub to neighbouring land. A pedestrian point gets a walkway in, not a street.</p>
      {n > 0 && (
        <ol className="list" data-testid="access-list">
          {doc.accessPoints.map((a, i) => (
            <li key={a.id} data-testid="access-point">
              <span>{i + 1}</span>
              {a.movement !== 'pedestrian' && <select value={externalClassOf(a.externalClass)} aria-label={`Access ${i + 1} outside road class`} onChange={(e) => st().updateAccessPoint(a.id, { externalClass: e.target.value })}>
                {EXTERNAL_CLASSES.map((c) => <option key={c} value={c}>{EXTERNAL_LABEL[c]}</option>)}
              </select>}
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
              <span className="muted">Suggested, {s.from}</span>
              <button onClick={() => st().placeAccess(s.at, s.externalClass)} data-testid="access-use">Use</button>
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
