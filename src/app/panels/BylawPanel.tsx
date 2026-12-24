import { ServiceDefaults } from './ServiceDefaults.tsx';
import { useMemo } from 'react';
import { allPresets, findPreset, loadCombined, TOWNS, townOf } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { More } from './More.tsx';
import { QuickZoningPanel } from './YieldPanels.tsx';

/** The by-law as one line (default Toronto) with Change; the rest sits under More. */
export function BylawPanel() {
  const doc = useStore((s) => s.doc);
  const run = useStore((s) => s.run);
  const rev = useStore((s) => s.rulesetRev);
  const customs = useStore((s) => s.customs);
  const roads = useStore((s) => s.sub.roads);
  const setEditor = useStore((s) => s.setRulesetEditor);
  const changing = useUi((s) => !!s.more.bylaw);
  const setMore = useUi((s) => s.setMore);
  const presets = useMemo(() => allPresets(), [rev, customs]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoning = presets.filter((p) => p.kind === 'zoning');
  const access = presets.filter((p) => p.kind === 'accessibility');
  const engineering = presets.filter((p) => p.kind === 'engineering');
  const example = roads?.roads.some((r) => r.requirement.status !== 'verified');

  const combined = useMemo(() => {
    try {
      return { rules: loadCombined([doc.zoningId, doc.accessId, doc.engineeringId].filter(Boolean)), error: '' };
    } catch (e) {
      return { rules: null, error: e instanceof Error ? e.message : 'These by-laws cannot be combined.' };
    }
  }, [doc.zoningId, doc.accessId, doc.engineeringId, rev]);

  return (
    <section className="panel" aria-label="By-law">
      <h2>By-law</h2>
      <div className="row between">
        <span data-testid="bylaw-line">{findPreset(doc.zoningId)?.label ?? doc.zoningId}</span>
        <button onClick={() => setMore('bylaw', !changing)} data-testid="bylaw-change" aria-expanded={changing}>Change</button>
      </div>
      {changing && (
        <label className="field">
          <span>Zoning</span>
          <select value={doc.zoningId} onChange={(e) => run('Zoning', { zoningId: e.target.value, settings: {} }, 'zoning')} data-testid="zoning-select">
            {zoning.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
      )}
      {combined.error && <p className="note error">{combined.error}</p>}
      <More id="rules" label="Advanced">
        <label className="field">
          <span>Accessibility</span>
          <select value={doc.accessId} onChange={(e) => run('Accessibility', { accessId: e.target.value, settings: {} }, 'access')} data-testid="access-select">
            {access.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Road standards</span>
          <select value={doc.engineeringId} onChange={(e) => run('Road standards', { engineeringId: e.target.value }, 'eng')} data-testid="engineering-select">
            {engineering.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field" title="The municipality whose planting, waste collection, loading and site service rules the shops, apartment and townhouse blocks keep. Plot's defaults apply where none was found.">
          <span>Municipal standards for development blocks</span>
          <select value={townOf(doc.principles.planting)?.id ?? ''} onChange={(e) => run('Municipal standards for blocks', { principles: { ...doc.principles, planting: e.target.value || null } }, 'planting')} data-testid="planting-select">
            <option value="">Plot defaults</option>
            {TOWNS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <ServiceDefaults />
        {example && <p className="note" data-testid="example-note">Right-of-way widths are example values. Replace them with your municipality{'\u2019'}s standards before relying on the layout.</p>}
        {combined.rules && [...combined.rules.options.values()].map((o) => (
          <label className="field" key={o.id}>
            <span>{o.title}</span>
            <select
              value={doc.settings[o.id] ?? o.default}
              title={o.description}
              onChange={(e) => run(o.title, { settings: { ...doc.settings, [o.id]: e.target.value } }, `opt:${o.id}`)}
            >
              {o.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        ))}
        <div className="row" style={{ marginTop: 10 }}><button onClick={() => setEditor(true)} data-testid="edit-rulesets">Edit rulesets</button></div>
        <section className="panel" aria-label="Quick zoning"><QuickZoningPanel /></section>
      </More>
    </section>
  );
}
