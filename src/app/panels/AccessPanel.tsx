import { useEffect, useMemo, useState } from 'react';
import { EXTERNAL_LABEL, MOVEMENT_LABEL, singleAccess, suggestAccess, keptLand, openingsOf, APPROVAL_LABEL, type AccessMovement, type Approval, type SiteAccess } from '../access.ts';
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
  const bare = useMemo(() => (open ? openingsOf(doc.boundary, doc.streets, doc.accessPoints).filter((o) => !o.access) : []), [open, doc.boundary, doc.streets, doc.accessPoints]);
  const n = doc.accessPoints.length;
  const label = n ? `Access points (${n})` : 'Access points';

  return (
    <More id="access" label={label}>
      <p className="muted small">Where traffic enters the site. Proposed streets meet the boundary only here. A filled mark has the road authority’s permission, an outline is not confirmed yet, and a struck-through one is refused. Set the class of the road outside each one: the main street favours the busier roads. A future connection is a road stub to neighbouring land. A pedestrian point gets a walkway in, not a street.</p>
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
              <Permission a={a} n={i + 1} />
            </li>
          ))}
        </ol>
      )}
      {bare.length > 0 && (
        <>
          <p className="muted small" data-testid="access-bare">{bare.length === 1 ? 'A street meets' : `${bare.length} streets meet`} the site edge with no access point. Add one to record what the road authority says.</p>
          <ul className="list">{bare.map((o) => <li key={`${o.street}${o.at.x}`}><span>{o.label}, {o.end}</span><button onClick={() => st().placeAccess(o.at)} data-testid="access-bare-add">Add access point</button></li>)}</ul>
        </>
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

/** What the road authority has said, apart from how the person wants to use the point. */
function Permission({ a, n }: { a: SiteAccess; n: number }) {
  const [from, setFrom] = useState(a.approvalFrom ?? ''), set = useStore.getState().setApproval;
  useEffect(() => setFrom(a.approvalFrom ?? ''), [a.approvalFrom]);
  return (
    <div className="permission">
      <select value={a.approval ?? 'none'} aria-label={`Access ${n} road authority permission`} onChange={(e) => set(a.id, e.target.value === 'none' ? null : e.target.value as Approval)} data-testid="access-approval">
        {(Object.keys(APPROVAL_LABEL) as (Approval | 'none')[]).map((k) => <option key={k} value={k}>{APPROVAL_LABEL[k]}</option>)}
      </select>
      {a.approval && <input type="text" maxLength={200} value={from} aria-label={`Access ${n} source of the answer`} placeholder="Letter, drawing or meeting, with its date" onChange={(e) => setFrom(e.target.value)} onBlur={() => { if (from.trim() !== (a.approvalFrom ?? '')) set(a.id, a.approval!, from); }} data-testid="access-approval-from" />}
      {a.approval === 'refused' && <p className="muted small">Plot brings no street or walkway here when it next draws the streets.</p>}
    </div>
  );
}
