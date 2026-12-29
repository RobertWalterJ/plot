import { useMemo, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { undecided, NO_HAND_LOTS } from '../../generators/lots/hand.ts';
import { PENDING } from '../../generators/lots/index.ts';
import type { FabricResult } from '../subdivide.ts';
import { useStore } from '../store.ts';
import { faultsOnPlan } from '../landAccount.ts';
import type { LandFaultKind } from '../../geometry/landCheck.ts';
import { streetFaults, type StreetFault } from '../streetFaults.ts';

interface Item { key: string; title: string; cause: string; lot?: string; piece?: number; area?: number; accepted?: string; look?: boolean }
/** Lots and land that need the person, with the cause of each. */
export function itemsToFix(f: FabricResult): Item[] {
  const out: Item[] = [], seen = new Set<string>();
  for (const l of f.lots) {
    const v = l.violations.filter((x) => !x.unconfirmed), why = v.map((x) => `${x.title}: needs ${Math.round(x.required * 100) / 100}, has ${Math.round(x.provided * 100) / 100}`).join('. ');
    if (l.accepted || l.status === 'action' || (l.hand && v.length)) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: why, lot: l.id, ...(l.accepted ? { accepted: l.accepted } : {}) }); }
    else if (l.review) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: l.review, lot: l.id, look: true }); }
  }
  for (const x of f.validity) if (x.kind !== 'lot-rule' && !x.review && !seen.has(x.ref)) { const l = f.lots.find((y) => y.id === x.ref); if (l) { seen.add(l.id); out.push({ key: l.id, title: `Lot ${l.number}`, cause: x.detail.charAt(0).toUpperCase() + x.detail.slice(1), lot: l.id, look: true }); } }
  f.remnants.forEach((r, i) => { if (undecided(r) && r.reason !== PENDING) { const area = polygonArea(r.polygon); out.push({ key: `p${i}`, title: areaText(area), cause: r.reason, piece: i, area }); } });
  return out;
}
const areaText = (m2: number) => (m2 >= 1000 ? `${(m2 / 10000).toFixed(2)} ha` : `${m2 < 10 ? m2.toFixed(1) : Math.round(m2)} m\u00b2`);

export interface LandGroup { cause: string; area: number; pieces: Item[] }
/** Land with no lot, by what is wrong with it: the cause with the most land first, and its largest pieces first. */
/** A piece under this (m2) shows as 0.0 and cannot be seen on the drawing, so it is not listed. The land account still counts it. */
const SEEN = 0.1;
export function landToSettle(items: readonly Item[]): LandGroup[] {
  const by = new Map<string, LandGroup>();
  for (const i of items) {
    if (i.piece === undefined || i.area! < SEEN) continue;
    const g = by.get(i.cause) ?? { cause: i.cause, area: 0, pieces: [] };
    g.area += i.area!; g.pieces.push(i); by.set(i.cause, g);
  }
  for (const g of by.values()) g.pieces.sort((a, b) => b.area! - a.area!);
  return [...by.values()].sort((a, b) => b.area - a.area);
}

/** How far round a place on a street the drawing shows when it is opened (m). */
const ROUND = 45;
/** Streets that meet badly, each with the way to the place on the drawing. */
export function StreetFaultsPanel() {
  const { streets, zoningId, accessId, engineeringId, streetDesign } = useStore((s) => s.doc);
  const faults = useMemo(() => { try { return streetFaults({ streets, zoningId, accessId, engineeringId, ...(streetDesign ? { streetDesign } : {}) }); } catch { /* No road standards load, so there is no width to check. */ return []; } }, [streets, zoningId, accessId, engineeringId, streetDesign]);
  if (!faults.length) return null;
  const go = (f: StreetFault) => { const s = useStore.getState(); s.frameTo([{ x: f.at.x - ROUND, y: f.at.y - ROUND }, { x: f.at.x + ROUND, y: f.at.y + ROUND }]); s.select({ street: f.ids[0]! }); };
  return (
    <section className="panel" aria-label="Streets to fix" data-testid="street-faults">
      <h2>Streets to fix ({faults.length})</h2>
      <ul className="list ledger">
        {faults.map((f, i) => (
          <li key={i} data-testid="street-fault"><span>{f.title}</span><span className="acts"><button onClick={() => go(f)} data-testid="street-fault-show">Show</button></span><span className="sub muted small">{f.cause}{f.own ? ' You fixed this street, so Plot leaves it.' : ''}</span></li>
        ))}
      </ul>
    </section>
  );
}

/** Land counted twice, left out or put outside the site: the plan does not add up there, whatever its totals say. Named, never mended. */
export function LandFaultsPanel() {
  const doc = useStore((s) => s.doc), roads = useStore((s) => s.sub.roads), f = useStore((s) => s.sub.fabric), busy = useStore((s) => s.sub.fabricStale || s.sub.fabricStatus !== 'done');
  const found = useMemo(() => (roads && f && !busy && doc.boundary.length > 2 ? faultsOnPlan(doc, roads, f) : null), [doc.boundary, doc.zones, roads, f, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!found || (!found.faults.length && !found.thin.count)) return null;
  const m2 = (a: number) => `${a < 10 ? a.toFixed(2) : Math.round(a).toLocaleString('en-CA')} m\u00b2`;
  return (
    <section className="panel" aria-label="Land that does not add up" data-testid="land-faults">
      <h2>Land that does not add up ({found.faults.length + found.thin.count})</h2>
      <p className="note">The areas on this plan and its schedule are wrong by this much. Nothing was changed for you.</p>
      <ul className="list ledger">
        {found.faults.slice(0, SHOWN).map((x, i) => (
          <li key={i} data-testid="land-fault"><span>{x.title}</span><span className="acts">{x.ring.length > 0 && <button onClick={() => useStore.getState().frameTo(x.ring)} data-testid="land-fault-show">Show</button>}</span><span className="sub muted small">{x.kind === 'broken' ? '' : `${m2(x.area)}. `}{FAULT_HELP[x.kind]}</span></li>
        ))}
      </ul>
      {found.faults.length > SHOWN && <p className="note">And {found.faults.length - SHOWN} more.</p>}
      {found.thin.count > 0 && <p className="note" data-testid="land-fault-thin">{found.thin.count} {found.thin.count === 1 ? 'strip is' : 'strips are'} under 1 cm wide, too thin to draw: {m2(found.thin.area)} in all.</p>}
    </section>
  );
}
const FAULT_HELP: Record<LandFaultKind, string> = { overlap: 'This land is counted twice. Move or reshape one of them.', gap: 'No lot, block or street holds it.', outside: 'It is counted, but is not part of the site.', crossed: 'Its area cannot be read. Draw it again.', broken: 'A corner is missing or cannot be read, so it holds no land. Draw it again, or take it out.' };

/** Lots listed at once, and pieces of land listed under one cause until the person asks for all of them. */
const SHOWN = 40, FEW = 3;
export function ToFixPanel() {
  const [all, setAll] = useState<string | null>(null);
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
  const land = landToSettle(items), total = land.reduce((s, g) => s + g.area, 0);
  const open = items.filter((i) => !i.accepted && !i.look && i.piece === undefined), look = items.filter((i) => i.look), done = items.filter((i) => i.accepted), lots = hand.cells.filter((c) => c.typology).length;
  return (
    <section className="panel" aria-label="Lots and land to settle" data-testid="to-fix">
      {open.length > 0 && <><h2>Lots to fix ({open.length})</h2>{list(open, 'fix-open-list')}{open.length > SHOWN && <p className="muted small">{open.length - SHOWN} more.</p>}</>}
      {land.length > 0 && <><h2>Unresolved land ({areaText(total)})</h2>
        <ul className="list ledger" data-testid="land-open-list">
          {land.map((g) => (
            <li key={g.cause} data-testid="land-group">
              <span>{g.pieces.length === 1 ? '1 piece' : `${g.pieces.length} pieces`}, {areaText(g.area)}</span>
              {g.pieces.length > FEW && <span className="acts"><button aria-expanded={all === g.cause} onClick={() => setAll(all === g.cause ? null : g.cause)} data-testid="land-all">{all === g.cause ? 'Show fewer' : 'Show all'}</button></span>}
              <span className="sub muted small">{g.cause}</span>
              <span className="sub picks">{(all === g.cause ? g.pieces : g.pieces.slice(0, FEW)).map((i) => <button key={i.key} className="link small" onClick={() => go(i)} data-testid="land-open">{i.title}</button>)}</span>
            </li>
          ))}
        </ul></>}
      {look.length > 0 && <><h3 title="These meet the lot rules, but their shape is outside Plot's own guides.">Unusual shapes ({look.length})</h3>{list(look, 'fix-look-list')}</>}
      {done.length > 0 && <><h3>Accepted as they are ({done.length})</h3>{list(done, 'fix-accepted-list')}</>}
      {hand.cells.length > 0 && <div className="row"><button onClick={() => useStore.getState().run('Remove hand edits', { handLots: NO_HAND_LOTS })} data-testid="clear-hand">Remove all hand edits</button><span className="muted small">{lots} {lots === 1 ? 'lot' : 'lots'} shaped by hand.</span></div>}
    </section>
  );
}
