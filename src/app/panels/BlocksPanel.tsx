import { BLOCK_USES, type BlockUse } from '../../principles/blocks.ts';
import { BLOCK_LABELS, HOME_USES, SHOP_USES, briefReport, defaultBlockArea, shopDemand, uncounted, type BriefItem } from '../brief.ts';
import { yieldFromLayout } from '../yieldRun.ts';
import { useStore } from '../store.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The blocks the person needs (SPEC 24 step 5): uses and counts, what each holds, where they go, and what was placed. */
export function BlocksPanel() {
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const roads = useStore((s) => s.sub.roads);
  const placing = useStore((s) => s.placingBlock);
  const message = useStore((s) => s.message);
  const st = useStore.getState;
  if (doc.boundary.length < 3) return null;
  const blocks = fabric?.placed ?? [], lines = briefReport(doc.brief, doc.planned, blocks);
  const floor = blocks.reduce((s, b) => s + b.floor, 0), y = fabric && roads && floor > 0 ? yieldFromLayout(doc, roads, fabric) : null;
  const homes = y?.byKey['units.total']?.value ?? 0, people = y?.byKey['population.total']?.value ?? 0;
  const shops = shopDemand(floor, homes, homes > 0 ? people / homes : 0, doc.nearbyHomes);
  const blank = uncounted(doc.brief), sized = doc.brief.some((b) => SHOP_USES.includes(b.use) && !b.floor && doc.planned.some((p) => p.item === b.id));
  const guessed = blocks.filter((b) => b.use === 'apartment' && b.estimated).reduce((s, b) => s + b.homes, 0);
  return (
    <section className="panel" aria-label="Blocks you need" data-testid="blocks-panel">
      <h2>Blocks you need</h2>
      {lines.map(({ item, placed, areas, short }) => (
        <div key={item.id} className="brief-item" data-testid="brief-item">
          <div className="row">
            <select aria-label="Use" value={item.use} onChange={(e) => st().updateBrief(item.id, { use: e.target.value as BlockUse, area: null })} data-testid="brief-use">
              {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
            </select>
            <input type="number" aria-label="How many" min={1} max={50} value={item.count} onChange={(e) => st().updateBrief(item.id, { count: Math.max(1, Math.min(50, Math.round(Number(e.target.value)) || 1)) })} data-testid="brief-count" />
            <button className="link" onClick={() => st().removeBrief(item.id)} aria-label={`Remove ${BLOCK_LABELS[item.use]}`}>Remove</button>
          </div>
          <p className="muted small" data-testid="brief-status">
            {placed > 0 ? `${placed} placed, ${areas.map(n0).join(' and ')} m\u00b2.` : ''} {short ?? ''}
          </p>
          <details className="quiet">
            <summary>Size, contents and location</summary>
            <div className="grid2">
              <Num label={'Size of each (m\u00b2)'} value={item.area} hint={item.use === 'commercial' ? areas[0] && Math.round(areas[0]) : defaultBlockArea(item.use)} onChange={(v) => st().updateBrief(item.id, { area: v ?? null })} testid="brief-area" />
              {HOME_USES.includes(item.use) && <Num label="Homes in each" value={item.homes} hint={blockHint(item, 'homes')} onChange={(v) => st().updateBrief(item.id, { homes: v })} testid="brief-homes" />}
              {SHOP_USES.includes(item.use) && <Num label={'Shop floor in each (m\u00b2)'} value={item.floor} hint={blockHint(item, 'floor')} onChange={(v) => st().updateBrief(item.id, { floor: v })} testid="brief-floor" />}
              {item.use === 'school' && <Num label="Students" value={item.students} onChange={(v) => st().updateBrief(item.id, { students: v })} testid="brief-students" />}
            </div>
            <div className="row">
              <button aria-pressed={!!placing && 'item' in placing && placing.item === item.id} onClick={() => st().startPlacingBlock({ item: item.id })} data-testid="brief-at">{item.at ? 'Change location' : 'Choose location'}</button>
              {item.at && <button className="link" onClick={() => st().updateBrief(item.id, { at: undefined })}>Let Plot choose</button>}
            </div>
          </details>
        </div>
      ))}
      <select aria-label="Add a block" value="" onChange={(e) => { if (e.target.value) st().addBrief(e.target.value as BlockUse); }} data-testid="brief-add">
        <option value="">Add a block...</option>
        {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
      </select>
      {doc.brief.length > 0 && (
        <div className="row brief-go">
          <button onClick={() => st().setLayoutStyle(doc.principles.layout.style)} title="Lay the streets out again with room for the blocks" data-testid="brief-propose">Redraw streets and blocks</button>
          {doc.streets.length > 0 && <button onClick={() => st().placeBrief()} title="Keep the streets as they are" data-testid="brief-place">Fit on these streets</button>}
        </div>
      )}
      {doc.brief.length > 0 && message && <p className="muted small" data-testid="brief-message">{message}</p>}
      {shops && (
        <div data-testid="shop-demand" data-level={shops.level}>
          <p className={shops.level === 'outside' ? 'small notice' : 'small'}>{shops.text}</p>
          {sized && <p className="muted small" data-testid="shops-sized">Plot sized the shops to local demand; the rest of the ground floor is homes. To plan for more, enter a shop floor under Size, contents and location.</p>}
          <Num label="Homes nearby, outside the site" value={doc.nearbyHomes || undefined} hint={0} onChange={(v) => st().setNearbyHomes(v ?? 0)} testid="nearby-homes" />
        </div>
      )}
      {guessed > 0 && <p className="muted small" data-testid="homes-guessed">Apartments are counted as about {n0(guessed)} homes, from the size of the block. Enter your own number under Size, contents and location.</p>}
      {blank.length > 0 && <p className="muted small">Homes, shop demand and traffic do not count {blank.map((b) => BLOCK_LABELS[b.use].toLowerCase()).join(', ')} until you say what each block holds.</p>}
    </section>
  );

  /** What the first block of an item is estimated to hold, shown where the person has given nothing. */
  function blockHint(item: BriefItem, key: 'homes' | 'floor'): number | undefined {
    const id = doc.planned.find((p) => p.item === item.id)?.id, b = blocks.find((x) => x.id === id);
    return b?.estimated ? Math.round(b[key]) : undefined;
  }
}

function Num({ label, value, hint, onChange, testid }: { label: string; value: number | null | undefined; hint?: number | null; onChange: (v: number | undefined) => void; testid: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step="any" value={value ?? ''} placeholder={hint === null || hint === undefined ? '' : String(hint)} onChange={(e) => { const v = Number(e.target.value); onChange(v > 0 ? v : undefined); }} data-testid={testid} />
    </label>
  );
}
