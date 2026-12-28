import { useMemo } from 'react';
import { bindingFor } from '../docmodel.ts';
import { groupViolations, lotVerdict, verdictText } from '../ledger.ts';
import { jumpTo } from '../jump.ts';
import { useStore } from '../store.ts';
import { withStreetNames } from '../streetFaults.ts';
import { useUi } from '../uiStore.ts';

/** A clause without the pointers to Plot's own notes. */
export const clauseText = (c: string): string => c.replace(/[;,]?\s*(see )?OPEN_QUESTIONS\s+[A-Z]*\d+/g, '').trim();

/** The quiet compliance ledger: one verdict line, then violations grouped by rule. Nothing here is red. */
export function LedgerPanel() {
  const doc = useStore((s) => s.doc);
  const roads = useStore((s) => s.sub.roads);
  const fabric = useStore((s) => s.sub.fabric);
  const layout = useStore((s) => s.gen.result?.options[s.optionIndex]);
  const setWhy = useUi((s) => s.setWhy);
  const sub = doc.mode === 'subdivision';

  const violations = useMemo(() => (sub ? [...(roads?.violations ?? []), ...(fabric?.violations ?? [])] : layout?.violations ?? []), [sub, roads, fabric, layout]);
  const groups = useMemo(() => groupViolations(violations), [violations]);
  const flexIds = useMemo(() => {
    if (!sub || !fabric) return new Set<string>();
    const flexBlocks = new Set(doc.zones.children.filter((b) => bindingFor(doc, b.id).mode === 'flex').map((b) => b.id));
    return new Set(fabric.lots.filter((l) => flexBlocks.has(l.blockId)).map((l) => l.id));
  }, [sub, fabric, doc]);

  const verdict = sub
    ? (fabric ? verdictText(lotVerdict(fabric.lots, flexIds)) : 'NO RESULT YET')
    : (layout ? `${layout.metrics.stalls - violations.length} PASS \u00B7 0 FLEX \u00B7 ${violations.length} RELIEF` : 'NO RESULT YET');

  return (
    <section className="panel ledger" aria-label="Rule checks" data-testid="ledger">
      <h2>Check</h2>
      <p className="verdict" data-testid="verdict" title="A preliminary check against the rules as transcribed. Plain fill passes, one hatch is inside a flex band, a cross-hatch needs relief.">{verdict}</p>
      {groups.length === 0 && (fabric || layout) && <p className="muted small" data-testid="ledger-empty">No rule is broken in this layout.</p>}
      <ul className="list ledger">
        {groups.map((g) => (
          <li key={g.ruleId} data-testid="ledger-row" data-rule={g.ruleId}>
            <span>{withStreetNames(g.title, doc.streets)}</span>
            <span className="acts">
              <button onClick={() => jumpTo(g.refs)} data-testid="ledger-show">Show</button>
              <button onClick={() => setWhy({ kind: 'violation', violation: g.worst })} data-testid="ledger-why">Why</button>
            </span>
            <span className="sub muted small">{g.count} {g.count === 1 ? 'place' : 'places'}, {clauseText(g.clause)}, worst {g.worst.delta > 0 ? '+' : ''}{Math.round(g.worst.delta * 100) / 100} {g.worst.unit}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
