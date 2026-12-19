import { useMemo } from 'react';
import { findPattern, PATTERN_PRESETS } from '../../principles/presets.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { patchPrinciples } from '../pattern.ts';
import { roadClasses } from '../rulesets.ts';
import { useStore } from '../store.ts';

const SHORT: Record<string, string> = { conventional: 'Conventional', compact: 'Compact', cluster: 'Cluster', tod: 'TOD', curvilinear: 'Curvilinear', crescent: 'Crescent' };

/** Pattern presets as chips: one click sets the mix, block length, open space and transit settings. */
export function PatternChips() {
  const pattern = useStore((s) => s.doc.principles.pattern);
  const st = useStore.getState;
  const preset = pattern ? findPattern(pattern) : undefined;
  return (
    <div data-testid="pattern-panel">
      <div className="chips" role="group" aria-label="Pattern preset">
        {PATTERN_PRESETS.map((p) => (
          <button key={p.id} aria-pressed={pattern === p.id} className={pattern === p.id ? 'on' : ''} onClick={() => st().applyPatternPreset(p.id)} data-testid={`pattern-chip-${p.id}`} title={p.description}>
            {SHORT[p.id] ?? p.label}
          </button>
        ))}
      </div>
      {preset ? <p className="muted small">{preset.description} Values are design defaults, all editable.</p> : <p className="muted small">Pick a pattern to set the mix, block length and principles in one step.</p>}
    </div>
  );
}

/** Curved patterns propose a collector with crescents and courts, or crescent loops off a street. */
export function PatternCurves() {
  const doc = useStore((s) => s.doc);
  const message = useStore((s) => s.message);
  const st = useStore.getState;
  const preset = doc.principles.pattern ? findPattern(doc.principles.pattern) : undefined;
  if (!preset?.curve) return null;
  const crescent = preset.streets.kind === 'crescent';
  return (
    <div className="row" data-testid="pattern-curves">
      <button disabled={doc.boundary.length < 3} onClick={() => st().proposeCurvedStreets(preset.id, 'replace')} data-testid="curves-propose">{crescent ? 'Add crescents' : 'Propose streets'}</button>
      {!crescent && doc.streets.length > 0 && <button onClick={() => st().proposeCurvedStreets(preset.id, 'add')} data-testid="curves-add">Add to streets</button>}
      {message && <span className="muted small">{message}</span>}
    </div>
  );
}

/** Propose a street grid from the preset spacing, editable. */
export function PatternGrid() {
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
    <div>
      <div className="grid2">
        {num('Spacing across (m)', pr.grid.spacingX, (v) => setGrid({ spacingX: v }), 'grid-x')}
        {num('Spacing along (m)', pr.grid.spacingY, (v) => setGrid({ spacingY: v }), 'grid-y')}
        {num('Angle (degrees)', pr.grid.angle, (v) => setGrid({ angle: v }), 'grid-angle')}
      </div>
      <p className="muted small">0 means no streets that way.</p>
      <div className="row">
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('replace', cls)} data-testid="grid-replace">Propose grid (replace)</button>
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('add', cls)} data-testid="grid-add">Add grid</button>
      </div>
    </div>
  );
}
