import { useMemo } from 'react';
import { PRESETS, loadCombined } from '../rulesets.ts';
import { useStore } from '../store.ts';

export function BylawPanel() {
  const doc = useStore((s) => s.doc);
  const run = useStore((s) => s.run);
  const zoning = PRESETS.filter((p) => p.kind === 'zoning');
  const access = PRESETS.filter((p) => p.kind === 'accessibility');

  const combined = useMemo(() => {
    try {
      return { rules: loadCombined([doc.zoningId, doc.accessId]), error: '' };
    } catch (e) {
      return { rules: null, error: e instanceof Error ? e.message : 'These by-laws cannot be combined.' };
    }
  }, [doc.zoningId, doc.accessId]);

  return (
    <section className="panel" aria-label="By-law">
      <h2>By-law</h2>
      <label className="field">
        <span>Zoning</span>
        <select value={doc.zoningId} onChange={(e) => run('Zoning', { zoningId: e.target.value, settings: {} }, 'zoning')} data-testid="zoning-select">
          {zoning.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      <label className="field">
        <span>Accessibility</span>
        <select value={doc.accessId} onChange={(e) => run('Accessibility', { accessId: e.target.value, settings: {} }, 'access')} data-testid="access-select">
          {access.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {combined.error && <p className="note error">{combined.error}</p>}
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
    </section>
  );
}
