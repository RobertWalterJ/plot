import { PlanOptions } from './PlanOptions.tsx';
import { useMemo } from 'react';
import { findPattern, HOUSE_STYLES, PATTERN_PRESETS, type SlopeChoice } from '../../principles/presets.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { houseStyleOf, patchPrinciples } from '../pattern.ts';
import { loadCombined, roadClasses } from '../rulesets.ts';
import type { CircleKey } from '../../principles/streetSection.ts';
import { useStore } from '../store.ts';
import { More } from './More.tsx';

const SHORT: Record<string, string> = { conventional: 'Conventional', compact: 'Compact', cluster: 'Cluster', tod: 'TOD', curvilinear: 'Curvilinear', crescent: 'Crescent' };

/** Pattern presets as chips: one click sets the mix, block length, open space and transit settings. */
export function PatternChips() {
  const pattern = useStore((s) => s.doc.principles.pattern);
  const st = useStore.getState;
  const preset = pattern ? findPattern(pattern) : undefined;
  return (
    <div data-testid="pattern-panel">
      <div className="chips" role="group" aria-label="Neighbourhood type">
        {PATTERN_PRESETS.map((p) => (
          <button key={p.id} aria-pressed={pattern === p.id} className={pattern === p.id ? 'on' : ''} onClick={() => st().applyPatternPreset(p.id)} data-testid={`pattern-chip-${p.id}`} title={p.description}>
            {SHORT[p.id] ?? p.label}
          </button>
        ))}
      </div>
      <p className="muted small">{preset ? preset.description : 'Sets the housing mix, block length and open space in one step.'}</p>
    </div>
  );
}

/** Ways of placing houses, as chips: lot width, depth and lanes from measured places. */
export function HouseStyles() {
  const doc = useStore((s) => s.doc), on = houseStyleOf(doc), style = HOUSE_STYLES.find((s) => s.id === on);
  return (
    <section className="panel" data-testid="house-styles">
      <h2>House style</h2>
      <div className="chips" role="group" aria-label="House style">
        {HOUSE_STYLES.map((s) => (
          <button key={s.id} aria-pressed={on === s.id} className={on === s.id ? 'on' : ''} title={s.description} onClick={() => useStore.getState().applyHouseStylePreset(s.id)} data-testid={`house-style-${s.id}`}>{s.label}</button>
        ))}
      </div>
      {style ? (
        <>
          <p className="muted small">{style.description} Propose the streets again so the blocks suit these lots.</p>
          <details><summary>Where the sizes come from</summary><p className="muted small">{style.source}</p></details>
        </>
      ) : <p className="muted small">Sets lot widths, lot depths and lanes from measured places. The by-law still sets the yards.</p>}
    </section>
  );
}

/** How the streets are laid out, for every neighbourhood type: a pattern, the button, and the finer choices behind it (SPEC 6.1). */
export function PatternCurves() {
  const doc = useStore((s) => s.doc);
  const message = useStore((s) => s.message);
  const ground = useStore((s) => !!s.terrain.result);
  const st = useStore.getState;
  const preset = doc.principles.pattern ? findPattern(doc.principles.pattern) : undefined;
  const crescent = preset?.streets.kind === 'crescent', from = preset?.curve ? preset.id : 'curvilinear';
  const { style, slope, lead } = doc.principles.layout;
  return (
    <>
    {!crescent && (
      <div className="chips" role="group" aria-label="Street pattern" data-testid="layout-style">
        {LAYOUT_STYLES.map((x) => (
          <button key={x.id} aria-pressed={style === x.id} className={style === x.id ? 'on' : ''} onClick={() => st().setLayoutStyle(x.id)} data-testid={`layout-style-${x.id}`} title={x.title}>{x.label}</button>
        ))}
      </div>
    )}
    <div data-testid="pattern-curves">
    <div className="row">
      <button disabled={doc.boundary.length < 3} onClick={() => st().proposeCurvedStreets(from, 'replace')} data-testid="curves-propose">{crescent ? 'Add crescents' : 'Propose streets'}</button>
      {!crescent && doc.streets.length > 0 && <button onClick={() => st().proposeCurvedStreets(from, 'add')} data-testid="curves-add">Add around existing streets</button>}
    </div>
    <LayoutNotes text={message} />
    {!crescent && <PlanOptions />}
    </div>
    {!crescent && style !== 'grid' && <TurningCircle />}
    {!crescent && (style === 'hierarchy' || ground) && <More id="layout-streets" label="Street options">
    {style === 'hierarchy' && (
      <div data-testid="lead-choice">
        <p className="muted small">Start the loops from:</p>
        <div className="seg" role="group" aria-label="Start the loops from">
          {LEADS.map((x) => (
            <button key={x.id} aria-pressed={lead === x.id} className={lead === x.id ? 'on' : ''} onClick={() => st().setLayoutStyle(style, undefined, x.id)} data-testid={`lead-${x.id}`} title={x.title}>{x.label}</button>
          ))}
        </div>
      </div>
    )}
    {ground && (
      <div data-testid="slope-choice">
        <p className="muted small">On sloping ground, streets should:</p>
        <div className="seg" role="group" aria-label="On sloping ground">
          {SLOPE_CHOICES.map((x) => (
            <button key={x.id} aria-pressed={slope === x.id} className={slope === x.id ? 'on' : ''} onClick={() => st().setLayoutStyle(style, x.id)} data-testid={`slope-${x.id}`} title={x.title}>{x.label}</button>
          ))}
        </div>
      </div>
    )}
    </More>}
    </>
  );
}

const PROBLEM = /could not|did not fit|cannot|needs a decision|^no /i;
/** What the last proposal has to say: what it could not do, in full, and why it did the rest only when asked. */
export function LayoutNotes({ text }: { text: string }) {
  const notes = text.split('\n').map((x) => x.trim()).filter(Boolean), look = notes.filter((x) => PROBLEM.test(x)), rest = notes.filter((x) => !look.includes(x));
  if (!notes.length) return null;
  return (
    <div data-testid="layout-notes">
      {look.length > 0 && <ul className="review">{look.map((x, i) => <li key={i} data-ok="0">{x}</li>)}</ul>}
      {rest.length === 1 && !look.length ? <p className="muted small">{rest[0]}</p> : rest.length > 0 && <details className="quiet"><summary>Why Plot laid it out this way ({rest.length})</summary>{rest.map((x, i) => <p key={i} className="muted small">{x}</p>)}</details>}
    </div>
  );
}

/** Where loops and courts are laid out from (SPEC 6.22). */
const LEADS: { id: 'best' | 'edges' | 'main'; label: string; title: string }[] = [
  { id: 'best', label: 'Let Plot choose', title: 'Lay the streets out both ways and keep the better one. A note says which, and why.' },
  { id: 'edges', label: 'Site edges', title: 'A street one lot depth in from the edges and from land kept open, with the others two lot depths apart. Streets curve at corners and where an edge bends.' },
  { id: 'main', label: 'Main street', title: 'A main street between the access points first, then loops off it, then courts for what is left.' },
];

/** The street layout styles (SPEC 6.1): one control in the Street pattern section. */
const LAYOUT_STYLES: { id: 'hierarchy' | 'grid' | 'cluster'; label: string; title: string }[] = [
  { id: 'hierarchy', label: 'Loops and courts', title: 'Streets one row of lots in from the edges, or loops and courts off a main street, whichever suits the site better. You can ask for one of them.' },
  { id: 'grid', label: 'Grid', title: 'Streets parallel to each other, two lot depths apart, that curve with the long side of the site where it bends.' },
  { id: 'cluster', label: 'Around greens', title: 'Loops and courts around central greens and a landscape edge: more common open space, every park on a street.' },
];

/** Asks for the size of the turning circle at the end of a cul-de-sac where the municipality's standards give none. Never filled in by Plot. */
function TurningCircle() {
  const doc = useStore((s) => s.doc), own = doc.streetDesign.values;
  if (!doc.engineeringId || loadCombined([doc.engineeringId]).rules.has('road.culdesac.radius.streetline')) return null;
  const line = own['circle.streetline'], curb = own['circle.curb'];
  const field = (k: CircleKey, label: string) => (
    <label className="field"><span>{label} (m)</span>
      <input type="number" min={0} step="any" value={own[k] ?? ''} placeholder="not found" data-testid={k.replace('.', '-')} onChange={(e) => {
        const v = Number(e.target.value), { [k]: _, ...rest } = own; void _;
        useStore.getState().run('Turning circle', { streetDesign: { ...doc.streetDesign, values: v > 0 ? { ...rest, [k]: v } : rest } }, `circle:${k}`);
      }} />
    </label>
  );
  return (
    <div data-testid="turning-circle">
      <p className="muted small">Turning circle at the end of a cul-de-sac. No size was found for this municipality: ask its engineering department.</p>
      <div className="grid2">{field('circle.streetline', 'Radius to street line')}{field('circle.curb', 'Radius to curb')}</div>
      {line && curb && curb >= line ? <p className="note error">The curb is inside the street line, so its radius must be smaller.</p> : null}
    </div>
  );
}

/** The trade between lots and grading (SPEC Phase 16). */
const SLOPE_CHOICES: { id: SlopeChoice; label: string; title: string }[] = [
  { id: 'lots', label: 'Keep the lots', title: 'The most lots. Grading cuts and fills to make the streets work.' },
  { id: 'balanced', label: 'Balanced', title: 'Give up some frontage where it saves a good length of steep street.' },
  { id: 'land', label: 'Follow the land', title: 'Streets run along the contours where they can: less grading, fewer lots.' },
];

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
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('replace', cls)} data-testid="grid-replace">Replace streets with a grid</button>
        <button disabled={doc.boundary.length < 3 || !cls} onClick={() => st().proposeStreetGrid('add', cls)} data-testid="grid-add">Add grid</button>
      </div>
    </div>
  );
}
