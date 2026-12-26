import { useMemo } from 'react';
import { polygon } from '../../geometry/index.ts';
import { placeholderStreetName } from '../../drafting/subdivisionPlan.ts';
import { phaseTable } from '../../drafting/blockPlanSheet.ts';
import { phaseNotes } from '../../principles/blockPlan.ts';
import { blockPlanOf, phasingOf } from '../blockPlanOf.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** The phases a subdivision is built in: drawn areas in order, with what each one holds. */
export function PhasesPanel() {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), fabric = useStore((s) => s.sub.fabric), stale = useStore((s) => !!s.sub.fabricStale), drawing = useStore((s) => !!s.blockDraft?.phase), st = useStore.getState;
  const phasing = useMemo(() => phasingOf(doc), [doc]);
  const plan = useMemo(() => (doc.phases.length && roads && fabric && !stale ? blockPlanOf(polygon(doc.boundary), roads, fabric, phasing.phases, phasing.future, phasing.circle) : null), [phasing.key, roads, fabric, stale]); // eslint-disable-line react-hooks/exhaustive-deps
  if (doc.boundary.length < 3) return null;
  const rows = plan ? phaseTable(plan) : [], notes = plan && roads ? phaseNotes(plan, (id) => placeholderStreetName(roads.roads.findIndex((r) => r.id === id)).replace('STREET', 'Street')) : [];
  return (
    <section className="panel" aria-label="Phases" data-testid="phases-panel">
      <h2>Phases</h2>
      <p className="muted small">Draw an area for each phase, in the order they are built. Whole lots and blocks go to the phase with most of their land. Land outside every area is the last phase.</p>
      {doc.phases.map((p, i) => (
        <div key={p.id} className="row" data-testid="phase-item">
          <input type="text" aria-label={`Name of phase ${i + 1}`} maxLength={40} value={p.name} onChange={(e) => st().updatePhase(p.id, { name: e.target.value })} data-testid="phase-name" />
          <button className="link" disabled={i === 0} onClick={() => st().movePhase(p.id, -1)} aria-label={`Build ${p.name} earlier`}>Earlier</button>
          <button className="link" onClick={() => st().removePhase(p.id)} aria-label={`Remove ${p.name}`}>Remove</button>
        </div>
      ))}
      <button aria-pressed={drawing} onClick={() => st().startPhase()} data-testid="phase-draw">{drawing ? 'Click each corner...' : 'Draw a phase'}</button>
      {rows.length > 0 && (
        <table className="facts-table" data-testid="phase-totals">
          <thead><tr>{[0, 1, 3, 5].map((k) => <th key={k}>{rows[0]![k]}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, i) => <tr key={i}>{[0, 1, 3, 5].map((k) => <td key={k}>{r[k]}</td>)}</tr>)}</tbody>
        </table>
      )}
      {notes.length > 0 && <ul className="review" data-testid="phase-notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {doc.phases.length > 0 && <button className="link" onClick={() => { useUi.getState().setStep(6); useUi.getState().setView('block-plan'); }} data-testid="phase-plan">Show the block plan</button>}
    </section>
  );
}
