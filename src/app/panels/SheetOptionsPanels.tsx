import { LRO_DIVISIONS } from '../../drafting/registeredPlanSheet.ts';
import { siteBlocks } from '../blockSitePlan.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { useFormalSheet } from '../useSheet.ts';
import { useEffect, useRef } from 'react';
import { drawDrawing } from '../drawDrawing.ts';
import type { Drawing } from '../../drafting/drawing.ts';
import { More } from './More.tsx';
import type { SheetOptions } from '../sheetOptions.ts';

/** The line under the options: the sheet size and scale, or why there is no sheet. */
function SheetLine() {
  const sheet = useFormalSheet();
  if (!sheet) return <p className="muted small" data-testid="sheet-line">Load a site and wait for a layout to draft this sheet.</p>;
  if (sheet.error !== undefined) return <p className="note error" data-testid="sheet-line">{sheet.error}</p>;
  return (
    <>
      <p className="muted small" data-testid="sheet-line">{sheet.summary}</p>
      <More id="plan-legend" label="Legend"><Key drawing={sheet.key} /></More>
      {sheet.facts.map((f) => (
        <More key={f.id} id={`plan-${f.id}`} label={f.title}>
          <table className="facts-table" data-testid={`plan-facts-${f.id}`}>
            {f.head && <thead><tr>{f.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>}
            <tbody>{f.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
          </table>
        </More>
      ))}
    </>
  );
}

/** The plan's own legend, drawn small with the same symbols. */
function Key({ drawing }: { drawing: Drawing }) {
  const ref = useRef<HTMLCanvasElement>(null), theme = useUi((s) => s.theme);
  const w = 280, e = drawing.extents, scale = w / (e.max.x - e.min.x), h = Math.ceil((e.max.y - e.min.y) * scale);
  useEffect(() => {
    const el = ref.current, g = el?.getContext('2d');
    if (!el || !g) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = w * dpr; el.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    drawDrawing(g, drawing, { scale, ox: -e.min.x * scale, oy: e.max.y * scale });
  }, [drawing, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} style={{ width: w, height: h }} role="img" aria-label="Legend of the plan" data-testid="plan-legend" />;
}

/** The plan alone, or the whole sheet with its frame, title block and tables. */
function FullSheet({ what }: { what: string }) {
  const on = useUi((s) => s.sheetOptions.fullSheet), set = useUi((s) => s.setSheetOptions);
  return <label className="check"><input type="checkbox" checked={on} onChange={(e) => set({ fullSheet: e.target.checked })} data-testid="opt-full-sheet" /> Full sheet, with {what}</label>;
}

export function BlockPlanOptions() {
  const on = useUi((s) => s.sheetOptions.colourByUse), set = useUi((s) => s.setSheetOptions), phases = useStore((s) => s.doc.phases.length);
  return (
    <div>
      <FullSheet what="title block and tables" />
      {phases > 0 && <label className="check"><input type="checkbox" checked={on} onChange={(e) => set({ colourByUse: e.target.checked })} data-testid="opt-colour-use" /> Colour by land use instead of phase</label>}
      <SheetLine />
    </div>
  );
}

export function DraftPlanOptions() {
  const o = useUi((s) => s.sheetOptions);
  const set = useUi((s) => s.setSheetOptions);
  return (
    <div>
      <FullSheet what="title block and tables" />
      {o.fullSheet && <label className="check"><input type="checkbox" checked={o.lotTable} onChange={(e) => set({ lotTable: e.target.checked })} data-testid="opt-lot-table" /> Lot and block table</label>}
      <SheetLine />
    </div>
  );
}

export function RegisteredPlanOptions() {
  const o = useUi((s) => s.sheetOptions);
  const set = useUi((s) => s.setSheetOptions);
  return (
    <div>
      <FullSheet what="registration space and certificates" />
      {o.fullSheet && <label className="field"><span>Land registry division</span>
        <select value={o.lroDivision} onChange={(e) => set({ lroDivision: e.target.value })} data-testid="opt-lro">
          <option value="">Leave blank</option>
          {Object.entries(LRO_DIVISIONS).map(([n, name]) => <option key={n} value={n}>{n}: {name}</option>)}
        </select></label>}
      <label className="check"><input type="checkbox" checked={o.purposeLabels} onChange={(e) => set({ purposeLabels: e.target.checked })} data-testid="opt-purpose" /> Reviewer copy: block uses, lot and block areas</label>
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
  const mode = useStore((s) => s.doc.mode), fabric = useStore((s) => s.sub.fabric), blocks = mode === 'subdivision' && fabric ? siteBlocks(fabric) : [];
  return (
    <div>
      {blocks.length > 0 && <label className="field"><span>Block</span>
        <select value={blocks.some((b) => b.id === o.siteBlock) ? o.siteBlock : blocks[0]!.id} onChange={(e) => set({ siteBlock: e.target.value })} data-testid="opt-site-block">
          {blocks.map((b, i) => <option key={b.id} value={b.id}>{b.label}{blocks.filter((q) => q.label === b.label).length > 1 ? ` ${blocks.slice(0, i + 1).filter((q) => q.label === b.label).length}` : ''}</option>)}
        </select></label>}
      <FullSheet what="title block and statistics" />
      {o.fullSheet && <><label className="field"><span>Statistics table</span>
        <select value={o.statsPreset} onChange={(e) => set({ statsPreset: e.target.value as SheetOptions['statsPreset'], hamiltonNotes: e.target.value === 'hamilton' })} data-testid="opt-stats-preset">
          {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select></label>
      <label className="check"><input type="checkbox" checked={o.hamiltonNotes} onChange={(e) => set({ hamiltonNotes: e.target.checked })} data-testid="opt-hamilton-notes" /> Hamilton site plan notes</label></>}
      <SheetLine />
    </div>
  );
}
