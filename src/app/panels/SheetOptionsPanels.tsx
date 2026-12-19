import { LRO_DIVISIONS } from '../../drafting/registeredPlanSheet.ts';
import { useUi } from '../uiStore.ts';
import { useFormalSheet } from '../useSheet.ts';
import type { SheetOptions } from '../sheetOptions.ts';

/** The line under the options: the sheet size and scale, or why there is no sheet. */
function SheetLine() {
  const sheet = useFormalSheet();
  if (!sheet) return <p className="muted small" data-testid="sheet-line">Load a site and wait for a layout to draft this sheet.</p>;
  if (sheet.error !== undefined) return <p className="note error" data-testid="sheet-line">{sheet.error}</p>;
  return <p className="muted small" data-testid="sheet-line">{sheet.summary}</p>;
}

export function DraftPlanOptions() {
  const o = useUi((s) => s.sheetOptions);
  const set = useUi((s) => s.setSheetOptions);
  return (
    <div>
      <label className="check"><input type="checkbox" checked={o.lotTable} onChange={(e) => set({ lotTable: e.target.checked })} data-testid="opt-lot-table" /> Lot and block table</label>
      <SheetLine />
    </div>
  );
}

export function RegisteredPlanOptions() {
  const o = useUi((s) => s.sheetOptions);
  const set = useUi((s) => s.setSheetOptions);
  return (
    <div>
      <label className="field"><span>Land registry division</span>
        <select value={o.lroDivision} onChange={(e) => set({ lroDivision: e.target.value })} data-testid="opt-lro">
          <option value="">Leave blank</option>
          {Object.entries(LRO_DIVISIONS).map(([n, name]) => <option key={n} value={n}>{n}: {name}</option>)}
        </select></label>
      <label className="check"><input type="checkbox" checked={o.purposeLabels} onChange={(e) => set({ purposeLabels: e.target.checked })} data-testid="opt-purpose" /> Block purposes and areas</label>
      <SheetLine />
    </div>
  );
}

const PRESETS: { id: SheetOptions['statsPreset']; label: string }[] = [
  { id: 'default', label: 'Required and provided' }, { id: 'ottawa', label: 'Ottawa' }, { id: 'hamilton', label: 'Hamilton' }, { id: 'brampton', label: 'Brampton' },
];

export function SitePlanOptions() {
  const o = useUi((s) => s.sheetOptions);
  const set = useUi((s) => s.setSheetOptions);
  return (
    <div>
      <label className="field"><span>Statistics table</span>
        <select value={o.statsPreset} onChange={(e) => set({ statsPreset: e.target.value as SheetOptions['statsPreset'], hamiltonNotes: e.target.value === 'hamilton' })} data-testid="opt-stats-preset">
          {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select></label>
      <label className="check"><input type="checkbox" checked={o.hamiltonNotes} onChange={(e) => set({ hamiltonNotes: e.target.checked })} data-testid="opt-hamilton-notes" /> Hamilton site plan notes</label>
      <SheetLine />
    </div>
  );
}
