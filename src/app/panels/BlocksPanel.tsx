import { BLOCK_USES, type BlockUse } from '../../principles/blocks.ts';
import { useMemo } from 'react';
import { polygon, polygonArea } from '../../geometry/index.ts';
import { PONDS, type PondEstimate } from '../../stormwater/pondSize.ts';
import { BLOCK_LABELS, CARE_USES, HOME_USES, SHOP_FLOOR_USES, SHOP_USES, SUITE_USES, guestSuites, briefReport, careBeds, defaultBlockArea, homesFromSize, pondFor, shopDemand, uncounted, type BriefItem } from '../brief.ts';
import { mixedUseCheck } from '../mixedUse.ts';
import { LayoutNotes } from './PatternPanel.tsx';
import { useStore } from '../store.ts';
import { densityOf, pupils, type HomesByDensity } from '../../yield/pupils.ts';
import { plansNeighbourhood } from '../neighbourhood.ts';
import { PondPlaces } from './PondPlaces.tsx';
import { ShopKinds } from './ShopKinds.tsx';
import { useLayoutYield } from './YieldPanels.tsx';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The blocks the person needs (SPEC 24 step 5): uses and counts, what each holds, where they go, and what was placed. */
export function BlocksPanel() {
  const doc = useStore((s) => s.doc);
  const fabric = useStore((s) => s.sub.fabric);
  const placing = useStore((s) => s.placingBlock);
  const message = useStore((s) => s.message);
  const st = useStore.getState;
  const y = useLayoutYield(), check = useMemo(() => (fabric ? mixedUseCheck(doc, fabric, y) : null), [doc, fabric, y]);
  if (doc.boundary.length < 3) return null;
  const siteArea = polygonArea(polygon([...doc.boundary]));
  const blocks = fabric?.placed ?? [], lines = briefReport(doc.brief, doc.planned, blocks, siteArea);
  const floor = blocks.reduce((s, b) => s + b.floor, 0);
  const homes = y?.byKey['units.total']?.value ?? 0, people = y?.byKey['population.total']?.value ?? 0;
  const shops = shopDemand(floor, homes, homes > 0 ? people / homes : 0, doc.nearbyHomes);
  const blank = uncounted(doc.brief), sized = doc.brief.some((b) => SHOP_USES.includes(b.use) && !b.floor && doc.planned.some((p) => p.item === b.id));
  const guessed = blocks.filter((b) => homesFromSize(b.use) && b.estimated).reduce((s, b) => s + b.homes, 0);
  const tight = blocks.filter((b) => b.homesAsked), sum = (k: 'homes' | 'homesAsked') => tight.reduce((s, b) => s + (b[k] ?? 0), 0);
  return (
    <section className="panel" aria-label="Blocks you need" data-testid="blocks-panel">
      <h2>Blocks you need</h2>
      {lines.map(({ item, placed, areas, want, short }) => (
        <div key={item.id} className="brief-item" data-testid="brief-item">
          <div className="row">
            <select aria-label="Use" value={item.use} onChange={(e) => st().updateBrief(item.id, { use: e.target.value as BlockUse, area: null, least: undefined, most: undefined })} data-testid="brief-use">
              {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
            </select>
            <input type="number" aria-label="How many" min={1} max={50} value={item.count} onChange={(e) => st().updateBrief(item.id, { count: Math.max(1, Math.min(50, Math.round(Number(e.target.value)) || 1)) })} data-testid="brief-count" />
            <button className="link" onClick={() => st().removeBrief(item.id)} aria-label={`Remove ${BLOCK_LABELS[item.use]}`}>Remove</button>
          </div>
          <p className="muted small" data-testid="brief-status">
            {item.starred ? 'Added for a preferred location. ' : item.auto ? 'Sized by Plot for this site. Change it to make it yours. ' : ''}{placed > 0 ? `${placed} placed, ${areas.map(n0).join(' and ')} m\u00b2${want && areas.some((a) => Math.abs(a / want - 1) > 0.02) ? `, for ${n0(want)} m\u00b2 asked` : ''}.` : ''} {short ?? ''}
          </p>
          {item.use === 'stormwater' && item.area === null && pond(item) && <PondNote p={pond(item)!} />}
          {item.use === 'stormwater' && item === doc.brief.find((b) => b.use === 'stormwater') && <PondPlaces />}
          <details className="quiet">
            <summary>Size, contents and location</summary>
            <div className="grid2">
              <Num label={'Size of each (m\u00b2)'} value={item.area} hint={item.use === 'commercial' ? areas[0] && Math.round(areas[0]) : pondHint(item)} onChange={(v) => st().updateBrief(item.id, { area: v ?? null })} testid="brief-area" />
              <Num label={'No smaller than (m\u00b2)'} value={item.least} onChange={(v) => st().updateBrief(item.id, { least: v })} testid="brief-least" />
              <Num label={'No larger than (m\u00b2)'} value={item.most} onChange={(v) => st().updateBrief(item.id, { most: v })} testid="brief-most" />
              {HOME_USES.includes(item.use) && !item.homesOpen && <Num label="Homes in each" value={item.homes} hint={blockHint(item, 'homes')} onChange={(v) => st().updateBrief(item.id, { homes: v })} testid="brief-homes" none />}
              {CARE_USES.includes(item.use) && <Num label="Care beds in each, if any" value={item.beds} onChange={(v) => st().updateBrief(item.id, { beds: v })} testid="brief-beds" />}
              {SUITE_USES.includes(item.use) && <Num label="Guest suites in each, if any" value={item.suites} onChange={(v) => st().updateBrief(item.id, { suites: v })} testid="brief-suites" />}
              {SHOP_FLOOR_USES.includes(item.use) && <Num label={'Shop floor in each (m\u00b2)'} value={item.floor} hint={blockHint(item, 'floor')} onChange={(v) => st().updateBrief(item.id, { floor: v })} testid="brief-floor" />}
              {item.use === 'stormwater' && item.area === null && <>
                <Num label="Land draining to each (ha)" value={item.drainage} hint={pond(item) && Number(pond(item)!.drainage.toFixed(1))} onChange={(v) => st().updateBrief(item.id, { drainage: v })} testid="brief-drainage" />
                <Num label="Roofs and paving (% of land)" value={item.hard} hint={PONDS.hardSurface} onChange={(v) => st().updateBrief(item.id, { hard: v && Math.min(100, v) })} testid="brief-hard" />
                <Num label={'Flood storage in each (m\u00b3)'} value={item.flood} onChange={(v) => st().updateBrief(item.id, { flood: v })} testid="brief-flood" />
              </>}
              {item.use === 'school' && <label className="field"><span>School level</span><select value={item.level ?? 'elementary'} onChange={(e) => st().updateBrief(item.id, { level: e.target.value === 'secondary' ? 'secondary' : undefined })} data-testid="brief-level"><option value="elementary">Elementary</option><option value="secondary">Secondary</option></select></label>}
              {HOME_USES.includes(item.use) && <label className="check"><input type="checkbox" checked={!!item.homesOpen} onChange={(e) => st().updateBrief(item.id, { homesOpen: e.target.checked ? true : undefined })} data-testid="brief-homes-open" /> Number of homes not decided</label>}
              {item.use === 'school' && <Num label="Students" value={item.students} onChange={(v) => st().updateBrief(item.id, { students: v })} testid="brief-students" />}
            </div>
            <div className="row">
              <button aria-pressed={!!placing && 'item' in placing && placing.item === item.id} onClick={() => st().startPlacingBlock({ item: item.id })} data-testid="brief-at">{item.at ? 'Change location' : 'Choose location'}</button>
              {item.at && <button className="link" onClick={() => st().updateBrief(item.id, { at: undefined })}>Let Plot choose</button>}
            </div>
          </details>
        </div>
      ))}
      <div className="grid2">
      <select aria-label="Add a block" value="" onChange={(e) => { if (e.target.value) st().addBrief(e.target.value as BlockUse); }} data-testid="brief-add">
        <option value="">Add a block...</option>
        {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
      </select>
      <select aria-label="Draw a block" value="" onChange={(e) => { if (e.target.value) st().startBlock(e.target.value as BlockUse); }} data-testid="block-draw">
        <option value="">Draw a block...</option>
        {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
      </select>
      </div>
      {doc.brief.length > 0 && (
        <div className="row brief-go">
          <button onClick={() => st().setLayoutStyle(doc.principles.layout.style)} title="Lay the streets out again with room for the blocks" data-testid="brief-propose">Redraw streets and blocks</button>
          {doc.streets.length > 0 && <button onClick={() => st().placeBrief()} title="Keep the streets as they are" data-testid="brief-place">Fit on these streets</button>}
        </div>
      )}
      {doc.brief.length > 0 && message && <div data-testid="brief-message"><LayoutNotes text={message} /></div>}
      {shops && (
        <div data-testid="shop-demand" data-level={shops.level}>
          <p className={shops.level === 'outside' ? 'small notice' : 'small'}>{shops.text}</p>
          {sized && <p className="muted small" data-testid="shops-sized">Plot sized the shops to local demand; the rest of the ground floor is homes. To plan for more, enter a shop floor under Size, contents and location.</p>}
        </div>
      )}
      {check && (
        <details className="quiet" data-testid="mixed-use" data-pass={check.pass} data-size={check.size}>
          <summary>Does mixed use suit this site? {check.pass ? 'Yes' : 'Not shown yet'}</summary>
          <div className="grid2">
            <Num label="Homes nearby, outside the site" value={doc.nearbyHomes || undefined} hint={0} onChange={(v) => st().setNearbyHomes(v ?? 0)} testid="nearby-homes" />
            <label className="field"><span>Everyday shops nearby, built or planned (m{'\u00b2'})</span>
              <input type="number" min={0} step="any" value={doc.nearbyShops ?? ''} placeholder="not known" onChange={(e) => st().setNearbyShops(e.target.value === '' ? null : Number(e.target.value))} data-testid="nearby-shops" />
            </label>
          </div>
          <ul className="list" data-testid="mixed-use-tests">
            {check.tests.map((t) => <li key={t.test} data-testid={`gate-${t.test}`} data-pass={t.pass}><span><strong>{t.label}: {t.pass ? 'passes' : 'does not pass'}.</strong> {t.text}</span></li>)}
          </ul>
          <p className="small" data-testid="mixed-use-advice">{check.pass || check.size === 'corner' ? 'Suggested: ' : ''}{check.advice}{check.asked && !check.pass ? ' You asked for shops, so they stay in the plan.' : ''}</p>
          <p className="muted small">The new homes support {n0(check.capacity.base.localOwn)} m{'\u00b2'} of the {n0(check.capacity.base.local)} m{'\u00b2'} of everyday shops; homes nearby support the rest. The rates come from one Ontario study with older spending figures.</p>
          {check.pass && !check.asked && <button onClick={() => st().addBrief('mixed_use')} data-testid="mixed-use-add">Add a mixed use block</button>}
        </details>
      )}
      {homes > 0 && <ShopKinds people={people * (1 + doc.nearbyHomes / homes)} blocks={blocks} floor={floor} />}
      {tight.length > 0 && <p className="small" data-testid="homes-short">{tight.length === 1 ? 'One block holds' : `${tight.length} blocks hold`} {n0(sum('homes'))} homes, fewer than the {n0(sum('homesAsked'))} asked for. The totals count the homes that fit.</p>}
      {guessed > 0 && <p className="muted small" data-testid="homes-guessed">Apartment and townhouse blocks left blank are counted as about {n0(guessed)} homes, from the rows drawn or the size of each block. Enter your own number under Size, contents and location.</p>}
      {careBeds(doc.brief) > 0 && <p className="small" data-testid="care-beds">{n0(careBeds(doc.brief))} care beds, counted apart from homes. Plot holds no rates for care beds, so traffic, parking and parkland do not include them.</p>}
      {guestSuites(doc.brief) > 0 && <p className="small" data-testid="guest-suites">{n0(guestSuites(doc.brief))} guest suites, counted apart from homes and beds. Plot holds no rates for them, so traffic and parking do not include them.</p>}
      {homes > 0 && fabric && (doc.brief.some((b) => b.use === 'school') || plansNeighbourhood(doc)) && <Pupils homes={byDensity()} asked={doc.brief.some((b) => b.use === 'school')} />}
      {blank.length > 0 && <p className="muted small">Traffic does not count the school until you enter its students.</p>}
    </section>
  );

  function byDensity(): HomesByDensity {
    const out = { low: 0, medium: 0, high: 0 };
    for (const l of fabric!.lots) out[densityOf(l.kind)] += l.units;
    for (const b of blocks) out[densityOf(b.use)] += b.homes;
    return out;
  }
  /** What the first block of an item is estimated to hold, shown where the person has given nothing. */
  function pond(item: BriefItem) { return pondFor(item, doc.brief, siteArea); }
  function pondHint(item: BriefItem) { const p = pond(item); return p ? Math.round(p.area) : defaultBlockArea(item.use); }
  function blockHint(item: BriefItem, key: 'homes' | 'floor'): number | undefined {
    const id = doc.planned.find((p) => p.item === item.id)?.id, b = blocks.find((x) => x.id === id);
    return b?.estimated ? Math.round(b[key]) : undefined;
  }
}

/** Pupils the plan's homes would send, so the person can ask the board about a site. A school is only placed when asked for. */
function Pupils({ homes, asked }: { homes: HomesByDensity; asked: boolean }) {
  const e = pupils(homes, 'elementary'), s = pupils(homes, 'secondary');
  return (
    <details className="quiet" data-testid="pupils">
      <summary>Would these homes need a school? About {n0(e.usual)} elementary pupils</summary>
      <p className="small">The public board could expect about {n0(e.usual)} elementary pupils ({n0(e.least)} to {n0(e.most)}) and {n0(s.usual)} secondary pupils ({n0(s.least)} to {n0(s.most)}). The Catholic board's pupils are extra.</p>
      <p className="muted small">From pupils per new home published by the York Region (2022) and Halton (2023) boards, which vary by area. Your board decides whether it needs a site, how large and where, so ask it early.</p>
      {!asked && <button onClick={() => useStore.getState().addBrief('school')} data-testid="school-add">Reserve a school site</button>}
    </details>
  );
}

/** How a pond's size was worked out, and what it leaves out. */
function PondNote({ p }: { p: PondEstimate }) {
  return (
    <p className="muted small" data-testid="pond-estimate">
      {p.flood > 0 ? '' : 'Size for water quality only. '}Estimated at about {n0(Math.round(p.area / 50) * 50)} {'m\u00b2'} each: {p.drainage.toFixed(1)} ha at {n0(p.rate)} {'m\u00b3'} a hectare to clean the runoff{p.flood > 0 ? `, and ${n0(p.flood)} m\u00b3 of flood storage` : ''}, with banks and a buffer (Ontario stormwater manual, 2003).
      {p.flood > 0 ? '' : ' Flood storage is not sized, so more land may be needed for it here or elsewhere.'}
      {p.small ? ` Under ${PONDS.leastDrainage} ha is too little land to keep a pond wet; underground or on-lot storage usually suits better.` : ''} An engineer sets the final size.
    </p>
  );
}

function Num({ label, value, hint, onChange, testid, none }: { label: string; value: number | null | undefined; hint?: number | null; onChange: (v: number | undefined) => void; testid: string; /** None is an answer here, not a blank. */ none?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step="any" value={value ?? ''} placeholder={hint === null || hint === undefined ? '' : String(hint)} onChange={(e) => { const v = Number(e.target.value); onChange(v > 0 || (none && e.target.value !== '' && v === 0) ? v : undefined); }} data-testid={testid} />
    </label>
  );
}
