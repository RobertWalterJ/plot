import { useMemo, useState } from 'react';
import type { Lot } from '../../generators/lots/index.ts';
import { depthOf, planRow, rowOf, type RowPlan } from '../lotRows.ts';
import type { LotEdit } from '../lotEdits.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

/** The row a lot stands in, edited as one: how many lots, of what type, and how deep (SPEC 24.5). */
export function RowActions({ lot }: { lot: Lot }) {
  const doc = useStore((s) => s.doc), sub = useStore((s) => s.sub), f = sub.fabric, [open, setOpen] = useState(false), [take, setTake] = useState(false), [whole, setWhole] = useState(false);
  const row = useMemo(() => (open && f ? rowOf(f, lot.id) : null), [open, f, lot.id]);
  const lots = row ? (whole ? row.inner : row.alike) : [], types = doc.lotMix.typologies, same = lots.length && lots.every((l) => l.typology === lots[0]!.typology) ? lots[0]!.typology : '', mixed = !!row && row.alike.length < row.inner.length;
  const [type, setType] = useState<string | null>(null), [count, setCount] = useState<number | null>(null), [depth, setDepth] = useState<number | null>(null);
  const of = useMemo(() => (row ? [...(whole ? row.inner : row.alike).map((l) => ({ lot: l.id })), ...(take && (whole || !mixed) ? row.beside.map((piece) => ({ piece })) : [])] : []), [row, take, whole, mixed]);
  const now = type ?? same, plan: RowPlan | null = useMemo(() => (of.length && now ? planRow(doc, sub, of, now, count ?? (now === same && !take ? of.length : undefined)) : null), [doc, sub, of, now, same, count, take]);
  const label = (id: string) => types.find((t) => t.id === id)?.label ?? id, reset = () => { setType(null); setCount(null); setDepth(null); };
  const apply = (e: LotEdit) => { reset(); useUi.setState({ places: [] }); useStore.getState().editLot(e); };
  const all = row?.lots ?? [], deep = Math.round(depthOf(all) * 10) / 10, held = (row?.lots.length ?? 0) - (row?.inner.length ?? 0);
  return (
    <details className="quiet" open={open} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="row-actions">
      <summary>Edit the whole row{row ? ` (${all.length} ${all.length === 1 ? 'lot' : 'lots'})` : ''}</summary>
      {row && (
        <>
          {row.inner.length > 0 && (
            <>
              {mixed && <label className="field"><span>Which lots</span><select value={whole ? 'all' : 'alike'} onChange={(e) => { setWhole(e.target.value === 'all'); setType(null); setCount(null); }} data-testid="row-which"><option value="alike">{`The ${row.alike.length} of one type here`}</option><option value="all">{`All ${row.inner.length}, corner to corner`}</option></select></label>}
              <label className="field"><span>Building type</span><select value={now} onChange={(e) => { setType(e.target.value); setCount(null); }} data-testid="row-type">{!now && <option value="">Several types</option>}{types.map((t) => <option key={t.id} value={t.id}>{t.label ?? t.id}</option>)}</select></label>
              <label className="field"><span>Lots</span><input type="number" min={1} step={1} value={count ?? plan?.count ?? lots.length} disabled={!now} onChange={(e) => setCount(Math.max(1, Math.round(Number(e.target.value) || 1)))} data-testid="row-count" /></label>
              {row.beside.length > 0 && (whole || !mixed) && <label className="check"><input type="checkbox" checked={take} onChange={(e) => { setTake(e.target.checked); setCount(null); }} data-testid="row-take" /> Take in the leftover land beside it</label>}
              {plan && <p className="small" data-testid="row-plan">{plan.count} {plan.count === 1 ? 'lot' : 'lots'} of {label(now).toLowerCase()}, {plan.width.toFixed(1)} m wide. {plan.short ? `${plan.short} would not meet every rule.` : 'All meet their rules.'}</p>}
              {now && !plan && <p className="note small">No division of this row works for that type.</p>}
              <button className="primary" disabled={!plan} onClick={() => plan && apply(plan.edit)} data-testid="row-apply">Divide the row</button>
              {held > 0 && <p className="muted small">Lots at a corner keep their land and type.</p>}
            </>
          )}
          <label className="field"><span>Depth (m)</span><input type="number" min={1} step={0.5} value={depth ?? deep} onChange={(e) => setDepth(Number(e.target.value) || null)} data-testid="row-depth" /></label>
          <button onClick={() => apply({ kind: 'row-depth', of: all.map((l) => ({ lot: l.id })), depth: depth ?? deep })} title="The land comes from, or goes to, the lots behind" data-testid="row-depth-apply">Give the row one depth</button>
        </>
      )}
    </details>
  );
}
