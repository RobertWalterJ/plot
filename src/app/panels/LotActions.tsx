import { useStore } from '../store.ts';
import { RowActions } from './RowActions.tsx';
import type { PieceRef } from '../lotEdits.ts';
import type { Lot } from '../../generators/lots/index.ts';

/** What the person can do to a lot, or to land with no lot on it, by hand (SPEC Phase 13). */
export function LotActions({ of, lot }: { of: PieceRef; lot?: Lot }) {
  const types = useStore((s) => s.doc.lotMix.typologies), tool = useStore((s) => s.lotTool), st = useStore.getState;
  const failing = lot?.violations.some((v) => !v.unconfirmed);
  return (
    <div data-testid="lot-actions">
      <label className="field"><span>{lot ? 'Building type' : 'Make it a lot'}</span>
        <select value={lot && types.some((t) => t.id === lot.typology) ? lot.typology : ''} data-testid="lot-type" onChange={(e) => e.target.value && st().editLot({ kind: 'retype', of, typology: e.target.value })}>
          {(!lot || !types.some((t) => t.id === lot.typology)) && <option value="">Choose a type...</option>}
          {types.map((t) => <option key={t.id} value={t.id}>{t.label ?? t.id}</option>)}
        </select>
      </label>
      <div className="row">
        {lot && <button onClick={() => st().editLot({ kind: 'split-square', of })} data-testid="lot-split">Split in two</button>}
        <button onClick={() => st().startLotTool({ kind: 'cut', of })} aria-pressed={tool?.kind === 'cut'} data-testid="lot-cut">Cut along a line</button>
        <button onClick={() => st().startLotTool({ kind: 'join', of })} aria-pressed={tool?.kind === 'join'} data-testid="lot-join">Combine with...</button>
        {lot && <button onClick={() => st().editLot({ kind: 'remove', of })} title="Its land goes to the lots beside it" data-testid="lot-delete">Delete lot</button>}
        {lot && <button onClick={() => st().startLotTool({ kind: 'give', of })} aria-pressed={tool?.kind === 'give'} data-testid="lot-give">Give its land to...</button>}
      </div>
      <p className="muted small" title="Double-click a corner to remove it. Hold Alt to place freely, without snapping.">Drag a corner or a line to reshape it. Small dots add a corner.</p>
      {lot && <RowActions key={lot.id} lot={lot} />}
      {lot?.hand && <p className="muted small" data-testid="lot-by-hand">Shaped by hand. It stays when the plan is laid out again.</p>}
      {lot && failing && (
        <div className="row">
          <button onClick={() => st().acceptLot(lot.id, !lot.accepted)} data-testid="lot-accept">{lot.accepted ? 'Undo acceptance' : 'Accept as it is'}</button>
          <span className="muted small" data-testid="lot-accepted">{lot.accepted ? `Accepted ${lot.accepted}. It still needs relief from the municipality.` : 'Records the shortfall. The lot still needs relief from the municipality.'}</span>
        </div>
      )}
    </div>
  );
}
