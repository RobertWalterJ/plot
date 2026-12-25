import { useMemo } from 'react';
import { SHOP_KINDS, SHOP_KIND_RULES, shopKinds, type KindDemand, type Spread } from '../../yield/index.ts';
import { shopSpaces } from '../shopSpaces.ts';
import { useStore } from '../store.ts';
import type { PlacedBrief } from '../subdivide.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
/** Rounded to 10 m2, as close as the studies allow. */
const about = (v: number) => (v < 10 ? 'under 10' : n0(Math.round(v / 10) * 10));
const span = ([a, b]: readonly [number, number]) => (about(a) === about(b) ? about(a) : `${about(a)} to ${about(b)}`);

function verdict({ kind, level, shops, fits }: KindDemand): string {
  if (level === null) return 'Local share not found. Enter one above.';
  if (level === 'size-not-found') return 'Typical shop size not found';
  const [small, large] = kind.store!.map(n0) as [string, string], least = `${small} m\u00b2`;
  if (level === 'few') return `Too few people for one ${kind.one} of ${least}`;
  const room = fits === false ? ` No shop space drawn is that large.` : fits ? ' Fits a shop space drawn.' : '';
  if (level === 'possible') return `Possible: the high estimate with trade from outside reaches one ${kind.one} of ${least}.${room}`;
  const [a, b] = shops!;
  return `Supported: ${a === b ? a : `${a} to ${b}`} ${kind.one}${b === 1 ? '' : 's'} of ${small === large ? small : `${small} to ${large}`} m\u00b2.${room}`;
}

const f1 = (v: number) => v.toLocaleString('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const spread = (s: Spread | null) => (s ? <>{f1(s.low)} to {f1(s.high)}<br /><span className="muted">middle {f1(s.middle)}, {s.places} places</span></> : 'not found');

/** What the people on the site and nearby support, by kind of business, and whether the shop spaces drawn can hold it (docs/METHODS.md, section 12). */
export function ShopKinds({ people, blocks, floor }: { people: number; blocks: readonly PlacedBrief[]; floor: number }) {
  const share = useStore((s) => s.doc.shopShare), trade = useStore((s) => s.doc.shopTrade), set = useStore((s) => s.setShopRates);
  const spaces = useMemo(() => shopSpaces(blocks), [blocks]);
  const r = useMemo(() => shopKinds({ people, share: share === null ? null : share / 100, trade: trade === null ? null : trade / 100, spaces }), [people, share, trade, spaces]);
  const field = (label: string, key: 'shopShare' | 'shopTrade', value: number | null, hint: string, most: number) => (
    <label className="field"><span>{label}</span>
      <input type="number" min={0} max={most} step="any" value={value ?? ''} placeholder={hint} data-testid={key} onChange={(e) => set({ [key]: e.target.value === '' ? null : Math.max(0, Math.min(most, Number(e.target.value))) })} />
    </label>
  );
  const sources = [...new Map([...SHOP_KIND_RULES.rules.values()].map(({ rule: x }) => [x.citation.document, { ...x.citation, open: x.status === 'open-question' }])).values()];
  return (
    <details className="quiet" data-testid="shop-kinds">
      <summary>What kinds of shops could it support?</summary>
      <p className="small">About {n0(people)} people, on the site and nearby, support {span(r.everyday)} m{'\u00b2'} of everyday shops and services.{floor > r.everyday[1] ? ` The plan has ${n0(floor)} m\u00b2. Live-work units, services or homes suit the rest unless trade comes from outside.` : ''}</p>
      <div className="grid2">
        {field('Shopping done here (%)', 'shopShare', share, 'by kind', 100)}
        {field('Sales from outside (%)', 'shopTrade', trade, 'none counted', 90)}
      </div>
      <table className="small">
        <thead><tr><th style={{ textAlign: 'left' }}>Kind of business</th><th className="num">Supported (m{'\u00b2'})</th></tr></thead>
        <tbody>
          {r.rows.filter((x) => x.kind.everyday).map((x) => (
            <tr key={x.kind.id} data-testid={`shop-kind-${x.kind.id}`} data-level={x.level ?? 'none'}><td><strong>{x.kind.label}</strong><br /><span className="muted">{verdict(x)}</span></td><td className="num">{x.floor ? span(x.floor) : ''}</td></tr>
          ))}
          <tr data-testid="shop-kind-rest"><td><strong>All other kinds</strong><br /><span className="muted">Usually in larger centres</span></td><td className="num">{span(r.other)}</td></tr>
        </tbody>
      </table>
      <p className="muted small">Shops already nearby are not taken off. The ranges come from consultants’ planning rates, which are judgement and not rules. Left blank, the local share is the middle of theirs. Shop sizes are the middle ones in Peterborough (2007) and Strathroy-Caradoc (2021). A real site needs a market study.</p>
      <details className="quiet" data-testid="shop-rates"><summary>Floor for each person, by kind</summary>
        <p className="small">Square feet a person, as the studies print them. Plot uses the planning rates. Measured is what stood in a place, and is higher where people come from outside.</p>
        <table className="small">
          <thead><tr><th style={{ textAlign: 'left' }}>Kind of business</th><th className="num">Planning rate</th><th className="num">Measured</th></tr></thead>
          <tbody>{SHOP_KINDS.map((k) => <tr key={k.id}><td>{k.label}</td><td className="num">{spread(k.rates)}</td><td className="num">{spread(k.measured)}</td></tr>)}</tbody>
        </table>
      </details>
      <details className="quiet"><summary>Sources</summary>
        <ul className="list">{sources.map((c) => <li key={c.document}><span>{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.document}</a> : c.document}, {c.clause}.{c.open ? ' To be confirmed.' : ''}</span></li>)}</ul>
      </details>
    </details>
  );
}
