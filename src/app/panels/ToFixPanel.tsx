import { useMemo } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { editable, NO_HAND_LOTS } from '../../generators/lots/hand.ts';
import { PENDING } from '../../generators/lots/index.ts';
import type { FabricResult } from '../subdivide.ts';
import { useStore } from '../store.ts';

interface Item { key: string; title: string; cause: string; lot?: string; piece?: number; accepted?: string; look?: boolean }
/** Lots and land that need the person, with the cause of each. */
export function itemsToFix(f: FabricResult): Item[] {
  const out: Item[] = [], seen = new Set<string>();
  for (const l of f.lots) {
    const v = l.violations.filter((x) => !x.unconfirmed), why = v.map((x) => `${x.title}: needs ${Math.round(x.required * 100) / 100}, has ${Math.round(x.provided * 100) / 100}`).join('. ');
    if (l.accepted || l.status === 'action' || (l.hand && v.length)) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: why, lot: l.id, ...(l.accepted ? { accepted: l.accepted } : {}) }); }
    else if (l.review) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: l.review, lot: l.id, look: true }); }
  }
  for (const x of f.validity) if (x.kind !== 'lot-rule' && !x.review && !seen.has(x.ref)) { const l = f.lots.find((y) => y.id === x.ref); if (l) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: x.detail.charAt(0).toUpperCase() + x.detail.slice(1), lot: l.id, look: true }); } }
  f.remnants.forEach((r, i) => { if (editable(r) && r.reason !== PENDING) out.push({ key: `p${i}`, title: `Land with no lot, ${Math.round(polygonArea(r.polygon))} m\u00b2`, cause: r.reason, piece: i }); });
  return out;
}

const SHOWN = 40;
export function ToFixPanel() {
  const f = useStore((s) => s.sub.fabric), hand = useStore((s) => s.doc.handLots), items = useMemo(() => (f ? itemsToFix(f) : []), [f]);
  if (!f || (!items.length && !hand.cells.length)) return null;
  const go = (i: Item) => {
    const s = useStore.getState(), ring = i.lot ? f.lots.find((l) => l.id === i.lot)?.polygon.outer : f.remnants[i.piece!]?.polygon.outer;
    if (!ring) return;
    s.frameTo(ring);
    s.select(i.lot ? { lot: i.lot } : { remnant: i.piece! });
  };
  const list = (rows: Item[], id: string) => (
    <ul className="list ledger" data-testid={id}>
      {rows.slice(0, SHOWN).map((i) => (
        <li key={i.key} data-testid="fix-item"><span>{i.title}</span><span className="acts"><button onClick={() => go(i)} data-testid="fix-open">Open</button></span><span className="sub muted small">{i.accepted ? `Accepted ${i.accepted}. ` : ''}{i.cause}</span></li>
      ))}
    </ul>
  );
  const open = items.filter((i) => !i.accepted && !i.look), look = items.filter((i) => i.look), done = items.filter((i) => i.accepted), lots = hand.cells.filter((c) => c.typology).length;
  return (
    <section className="panel" aria-label="Lots to fix" data-testid="to-fix">
      <h2>Lots to fix ({open.length})</h2>
      {open.length > 0 && <p className="muted small">Open one to split, combine, delete or change it, or to accept it as it is.</p>}
      {list(open, 'fix-open-list')}
      {open.length > SHOWN && <p className="muted small">{open.length - SHOWN} more.</p>}
      {look.length > 0 && <><h3>Worth a look ({look.length})</h3><p className="muted small">These meet the lot rules, but their shape is outside Plot's own guides.</p>{list(look, 'fix-look-list')}</>}
      {done.length > 0 && <><h3>Accepted as they are ({done.length})</h3>{list(done, 'fix-accepted-list')}</>}
      {hand.cells.length > 0 && <div className="row"><button onClick={() => useStore.getState().run('Remove hand edits', { handLots: NO_HAND_LOTS })} data-testid="clear-hand">Remove all hand edits</button><span className="muted small">{lots} {lots === 1 ? 'lot' : 'lots'} shaped by hand.</span></div>}
    </section>
  );
}
