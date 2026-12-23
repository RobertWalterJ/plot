import { useState } from 'react';
import { isMixUse, MIX_USES, type BlockMixBasis, type MixReport } from '../../principles/blockParts.ts';
import type { LandUse } from '../../generators/lots/index.ts';
import type { BlockUse } from '../../principles/blocks.ts';
import { BLOCK_LABELS } from '../brief.ts';
import { blockMixOf } from '../docmodel.ts';
import { useStore } from '../store.ts';

const BASES: readonly [BlockMixBasis, string][] = [['homes', 'Share of homes'], ['frontage', 'Share of frontage'], ['count', 'Number of homes']];
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The mix of one block: the kinds of building in a placed block, or the kinds of lot in a lot block. Blank, a placed block is all of its use and a lot block takes its share of the site's mix. */
export function BlockMix({ id, use, report }: { id: string; use?: LandUse; report?: MixReport }) {
  const doc = useStore((s) => s.doc), set = useStore((s) => s.setBlockMix);
  const zone = use ? undefined : doc.zones.children.find((c) => c.id === id), own = use ? doc.planned.find((p) => p.id === id)?.mix : zone && blockMixOf(zone);
  const [open, setOpen] = useState(!!own), [basis, setBasis] = useState<BlockMixBasis>(own?.basis ?? 'homes');
  if (use && !isMixUse(use)) return null;
  const kinds: readonly { id: string; label: string }[] = use ? MIX_USES.map((u) => ({ id: u, label: BLOCK_LABELS[u as BlockUse] })) : doc.lotMix.typologies.map((t) => ({ id: t.id, label: t.label ?? t.id }));
  const main = use ?? [...doc.lotMix.typologies].sort((a, b) => b.share - a.share)[0]?.id, label = (k: string) => kinds.find((x) => x.id === k)?.label ?? k;
  const at = own?.basis ?? basis, asked = (v: number | null) => (v === null ? 'the rest' : at === 'count' ? n0(v) : `${n0(v)}%`);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid="card-mix">
      <summary>{use ? 'Building mix' : 'Lot mix'}{own ? '' : use ? ': one kind' : ': as the site'}</summary>
      <label className="field"><span>Set by</span>
        <select value={at} data-testid="mix-by" onChange={(e) => { const next = e.target.value as BlockMixBasis; setBasis(next); if (own) set(id, next === 'count' || at === 'count' ? null : { ...own, basis: next }); }}>
          {BASES.map(([k, text]) => <option key={k} value={k}>{text}</option>)}
        </select>
      </label>
      {kinds.map((k) => (
        <label className="field" key={k.id}><span>{k.label}{at === 'count' ? '' : ' (%)'}</span>
          {at === 'count' && k.id === main ? <span className="muted small">takes the rest</span>
            : <input type="number" min={0} step={at === 'count' ? 1 : 5} value={own?.parts[k.id] ?? ''} placeholder={own && k.id === main ? 'the rest' : ''} data-testid={`mix-part-${k.id}`}
              onChange={(e) => { const { [k.id]: _, ...rest } = own?.parts ?? {}; set(id, { basis: at, parts: e.target.value === '' ? rest : { ...rest, [k.id]: Number(e.target.value) } }); }} />}
        </label>
      ))}
      {own && report && (
        <table className="req" data-testid="mix-report">
          <thead><tr><th>Drawn</th><th>Asked</th><th>Got</th><th>Homes</th></tr></thead>
          <tbody>{report.lines.map((l) => <tr key={l.id} data-kind={l.id}><td>{label(l.id)}</td><td className="num">{asked(l.asked)}</td><td className="num">{report.basis === 'count' ? n0(l.homes) : `${n0(l.share)}%`}</td><td className="num">{n0(l.homes)}</td></tr>)}</tbody>
        </table>
      )}
      {own && report?.short.map((t) => <p className="small" key={t} data-testid="mix-short">{t}</p>)}
      {own && <div className="row"><button onClick={() => set(id, null)} data-testid="mix-reset">{use ? 'Back to one kind' : "Use the site's mix"}</button></div>}
    </details>
  );
}
