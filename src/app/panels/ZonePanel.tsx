import { useMemo, useState } from 'react';
import { polygonArea } from '../../geometry/index.ts';
import { effectiveBinding, find, type ProgramKind, type ZoneNode } from '../../core/zones.ts';
import type { ComplianceMode } from '../../rules/index.ts';
import { defaultPresetIds, overrideSource } from '../docmodel.ts';
import { loadCombined } from '../rulesets.ts';
import { patchPrinciples } from '../pattern.ts';
import { useStore } from '../store.ts';

export const PROGRAM_LABELS: Record<string, string> = {
  lot_fabric: 'Lot fabric',
  surface_parking: 'Surface parking',
  open_space: 'Open space',
  swm_facility: 'Stormwater facility',
  manual: 'Manual',
  road_network: 'Road network',
};
const BLOCK_PROGRAMS: ProgramKind[] = ['lot_fabric', 'surface_parking', 'open_space', 'swm_facility', 'manual'];
const MODES: { value: ComplianceMode; label: string }[] = [
  { value: 'as-of-right', label: 'As of right' },
  { value: 'flex', label: 'Flex within zoning' },
  { value: 'relief', label: 'Relief / variance' },
];
const ha = (m2: number) => (m2 >= 1000 ? `${(m2 / 10000).toFixed(2)} ha` : `${Math.round(m2).toLocaleString('en-CA')} m\u00b2`);

export function ZonePanel() {
  const doc = useStore((s) => s.doc);
  const selectedId = useStore((s) => s.selection.zone) ?? doc.zones.id;
  const select = useStore((s) => s.select);
  const rev = useStore((s) => s.rulesetRev);
  const st = useStore.getState;

  const node = find(doc.zones, selectedId)?.node ?? doc.zones;
  const lanes = doc.principles.lanes;
  const isSite = node.id === doc.zones.id;
  const rows: { node: ZoneNode; depth: number }[] = [];
  const visit = (n: ZoneNode, depth: number) => { rows.push({ node: n, depth }); n.children.forEach((c) => visit(c, depth + 1)); };
  visit(doc.zones, 0);

  const binding = useMemo(() => effectiveBinding(doc.zones, node.id, { presetIds: defaultPresetIds(doc), mode: 'as-of-right' }), [doc, node.id]);
  const ruleList = useMemo(() => {
    try {
      return [...loadCombined(binding.presetIds).rules.values()].map((r) => ({ id: r.rule.id, title: r.rule.title })).sort((a, b) => a.id.localeCompare(b.id));
    } catch { return []; }
  }, [binding.presetIds, rev]);
  const [ruleId, setRuleId] = useState('');
  const [value, setValue] = useState('');

  const inheritedMode = effectiveBinding(doc.zones, doc.zones.id, { presetIds: [], mode: 'as-of-right' }).mode;
  const ruleIds = [...new Set(binding.overrides.flatMap((l) => Object.keys(l.values)))].sort();

  return (
    <section className="panel" aria-label="Zones">
      <h2>Zones</h2>
      <ul className="list zones" data-testid="zone-tree">
        {rows.map(({ node: n, depth }) => (
          <li key={n.id} className={n.id === node.id ? 'sel' : ''} style={{ paddingLeft: depth * 12 }}>
            <button className="link" data-testid="zone-row" onClick={() => select({ zone: n.id })}>{n.name}</button>
            <span className="muted small">{ha(polygonArea(n.geometry))}{n.program ? `, ${PROGRAM_LABELS[n.program.kind] ?? n.program.kind}` : n.kind === 'block' ? ', unassigned' : ''}</span>
          </li>
        ))}
      </ul>
      {doc.zones.children.length === 0 && <p className="muted">Draw streets to cut the site into blocks.</p>}
      {doc.zones.children.some((c) => c.kind === 'block') && (
        <label className="field">
          <span>Set the program of every block</span>
          <select value="" onChange={(e) => { if (e.target.value) st().assignAllBlocks(e.target.value === 'none' ? null : (e.target.value as ProgramKind)); }} data-testid="assign-all">
            <option value="">Choose...</option>
            {BLOCK_PROGRAMS.map((p) => <option key={p} value={p}>{PROGRAM_LABELS[p]}</option>)}
            <option value="none">Unassigned</option>
          </select>
        </label>
      )}

      <h3>{node.name}</h3>
      <dl className="facts">
        <dt>Area</dt><dd data-testid="zone-area">{ha(polygonArea(node.geometry))}</dd>
        <dt>Program</dt><dd>{node.program ? PROGRAM_LABELS[node.program.kind] ?? node.program.kind : 'Unassigned'}</dd>
      </dl>
      {node.kind === 'block' && (
        <label className="field">
          <span>Program</span>
          <select value={node.program?.kind ?? 'none'} onChange={(e) => st().assignProgram(node.id, e.target.value === 'none' ? null : (e.target.value as ProgramKind))} data-testid="program-select">
            <option value="none">Unassigned</option>
            {BLOCK_PROGRAMS.map((p) => <option key={p} value={p}>{PROGRAM_LABELS[p]}</option>)}
          </select>
        </label>
      )}
      {node.kind === 'block' && node.program?.kind === 'lot_fabric' && (
        <label className="check"><input type="checkbox" checked={lanes.blocks[node.id] ?? lanes.on} data-testid="block-lane"
          onChange={(e) => st().setPrinciples('Rear lane', patchPrinciples(doc.principles, 'lanes', { blocks: { ...lanes.blocks, [node.id]: e.target.checked } }), `lane:${node.id}`)} /> Rear lane</label>
      )}
      {node.kind === 'block' && node.program?.kind === 'lot_fabric' && lanes.rows && (lanes.blocks[node.id] ?? lanes.on) && (
        <label className="check"><input type="checkbox" checked={lanes.rowBlocks[node.id] ?? true} data-testid="block-row"
          onChange={(e) => st().setPrinciples('Main street rows', patchPrinciples(doc.principles, 'lanes', { rowBlocks: { ...lanes.rowBlocks, [node.id]: e.target.checked } }), `row:${node.id}`)} /> Row along the main street, where it has one</label>
      )}
      <label className="field">
        <span>Compliance mode{isSite ? '' : ` (inherits ${MODES.find((m) => m.value === inheritedMode)?.label ?? inheritedMode} from the site)`}</span>
        <select value={node.rules?.mode ?? (isSite ? 'as-of-right' : '')} onChange={(e) => st().assignZoneMode(node.id, (e.target.value || undefined) as ComplianceMode | undefined)} data-testid="mode-select">
          {!isSite && <option value="">Inherit</option>}
          {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </label>
      <p className="muted small">Running with: {binding.mode}{node.rules?.mode ? '' : isSite ? '' : ' (inherited)'}.</p>

      <h3>Rule overrides</h3>
      {ruleIds.length === 0 && <p className="muted small">None. This zone runs the by-law values.</p>}
      <ul className="list" data-testid="override-list">
        {ruleIds.map((id) => {
          const src = overrideSource(binding.overrides, id)!;
          const own = node.rules?.overrides?.[id] !== undefined;
          return (
            <li key={id}>
              <span><code>{id}</code> = {src.value}<div className="muted small">set by {src.name}</div></span>
              {own && <button onClick={() => st().setZoneOverride(node.id, id, null)} aria-label={`Remove override ${id}`}>Remove</button>}
            </li>
          );
        })}
      </ul>
      <div className="row">
        <select value={ruleId} onChange={(e) => setRuleId(e.target.value)} aria-label="Rule" data-testid="override-rule" style={{ maxWidth: 160 }}>
          <option value="">Rule...</option>
          {ruleList.map((r) => <option key={r.id} value={r.id} title={r.title}>{r.id}</option>)}
        </select>
        <input type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Override value" data-testid="override-value" style={{ width: 70 }} />
        <button disabled={!ruleId || value === '' || !Number.isFinite(Number(value))} data-testid="override-add"
          onClick={() => { st().setZoneOverride(node.id, ruleId, Number(value)); setValue(''); }}>Add</button>
      </div>
    </section>
  );
}
