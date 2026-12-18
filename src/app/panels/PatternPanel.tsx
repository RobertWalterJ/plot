import { useMemo } from 'react';
import { findPattern, PATTERN_PRESETS } from '../../principles/presets.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { patchPrinciples } from '../pattern.ts';
import { roadClasses } from '../rulesets.ts';
import { useStore } from '../store.ts';

export function PatternPanel() {
  const doc = useStore((s) => s.doc);
  const st = useStore.getState;
  const pr = doc.principles;
  const classes = useMemo(() => roadClasses(defaultPresetIds(doc)), [doc]);
  const preset = pr.pattern ? findPattern(pr.pattern) : undefined;
  const cls = preset && classes.includes(preset.streets.roadClass) ? preset.streets.roadClass : classes[0] ?? '';
  const setGrid = (patch: Partial<typeof pr.grid>) => st().setPrinciples('Grid settings', patchPrinciples(pr, 'grid', patch), `grid:${Object.keys(patch)[0]}`);
  const num = (label: string, value: number, onChange: (v: number) => void, testid: string) => (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step="any" value={value} data-testid={testid} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );

  return (
    <section className="panel" aria-label="Pattern" data-testid="pattern-panel">
      <h2>Pattern</h2>
      <label className="field">
        <span>Pattern preset</span>
        <select value={pr.pattern ?? ''} onChange={(e) => st().setPrinciples('Pattern choice', { ...pr, pattern: e.target.value || null }, 'patternpick')} data-testid="pattern-select">
          <option value="">Choose...</option>
          {PATTERN_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {preset && <p className="muted small">{preset.description}</p>}
      <div className="row">
        <button disabled={!preset} onClick={() => st().applyPatternPreset(pr.pattern!)} data-testid="pattern-apply">Apply preset</button>
      </div>
      <p className="muted small">Applying sets the mix, frontage choice, block length, walkway width, open space and transit settings in one step. Every value stays editable. Preset values are design defaults, not standards.</p>
      <h3>Street grid</h3>
      <div className="grid2">
        {num('Spacing across (m, 0 for none)', pr.grid.spacingX, (v) => setGrid({ spacingX: v }), 'grid-x')}
        {num('Spacing along (m, 0 for none)', pr.grid.spacingY, (v) => setGrid({ spacingY: v }), 'grid-y')}
        {num('Angle (degrees)', pr.grid.angle, (v) => setGrid({ angle: v }), 'grid-angle')}
      </div>
      <div className="row">
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('replace', cls)} data-testid="grid-replace">Propose grid (replace streets)</button>
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('add', cls)} data-testid="grid-add">Add grid to streets</button>
      </div>
    </section>
  );
}
