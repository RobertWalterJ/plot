import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rect, type Polygon } from '../../src/geometry/index.ts';
import {
  checkSurvey, constraintInputs, ignoredSheetNotes, newSurveyState, setConstraintType, setReleased, setTreatment, treatmentOf, evidenceOf, limitsFor, suggestType, readSurveyEntities, respectedRegions, reviewSurvey, sanitiseSurveyState, setChecklistState, setChoice, setIgnoreAll, statusCounts, transformConstraints,
  type CheckElement, type SurveyReviewState,
} from '../../src/survey/index.ts';
import { root } from '../helpers.ts';

const fixture = readFileSync(root + 'fixtures/survey-constraints-synthetic.dxf', 'utf8');
const ORIGIN = { x: 630400, y: 4834200 };
/** The fixture's constraints in local metres, the way the project keeps them. */
const state = (): SurveyReviewState => {
  const r = reviewSurvey({ entities: readSurveyEntities(fixture).entities });
  return newSurveyState('survey-constraints-synthetic.dxf', 'dxf', transformConstraints(r.constraints, (p) => ({ x: p.x - ORIGIN.x, y: p.y - ORIGIN.y })));
};
const el = (id: string, kind: CheckElement['kind'], poly: Polygon): CheckElement => ({ id, kind, label: id, polygon: poly });
const id = (s: SurveyReviewState, kind: string) => s.constraints.find((c) => c.kind === kind)!.id;

describe('statuses', () => {
  it('start at the default of each constraint and count by effective status', () => {
    const s = state();
    expect(statusCounts(s)).toEqual({ respect: 5, needsDocumentation: 2, ignore: 0 });
  });

  it('stores only changes, and a change back to the default leaves no trace', () => {
    let s = state();
    const e = id(s, 'easement');
    s = setChoice(s, e, 'ignore', '  agreed with the owner  ');
    expect(s.choices[e]).toEqual({ status: 'ignore', reason: 'agreed with the owner' });
    s = setChoice(s, e, 'respect');
    expect(s.choices).toEqual({});
    expect(setChoice(s, 'nope', 'ignore')).toBe(s);
  });

  it('the global switch ignores everything without losing the individual choices', () => {
    let s = setChoice(state(), id(state(), 'easement'), 'needsDocumentation');
    s = setIgnoreAll(s, true);
    expect(statusCounts(s)).toEqual({ respect: 0, needsDocumentation: 0, ignore: 7 });
    s = setIgnoreAll(s, false);
    expect(statusCounts(s).needsDocumentation).toBe(3);
  });

  it('survive a save and load, and a malformed save is cleaned, never trusted', () => {
    let s = setChoice(state(), id(state(), 'reserve'), 'ignore', 'why');
    s = setIgnoreAll(s, true);
    expect(sanitiseSurveyState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(sanitiseSurveyState(null)).toBeNull();
    expect(sanitiseSurveyState('x')).toBeNull();
    expect(sanitiseSurveyState({ constraints: [] })).toBeNull();
    const bad = sanitiseSurveyState({ fileName: 5, constraints: [{ id: 'a', kind: 'nonsense', label: 'x' }, ...s.constraints.slice(0, 1), { id: 'z', kind: 'easement', label: 'z', geometry: { type: 'polygon', polygon: { outer: [{ x: 'a' }], holes: [] } } }], choices: { [s.constraints[0]!.id]: { status: 'bogus' }, ghost: { status: 'ignore' } }, ignoreAll: 'yes' })!;
    expect(bad.constraints.map((c) => c.id)).toEqual([s.constraints[0]!.id, 'z']);
    expect(bad.constraints[1]!.geometry).toBeNull();
    expect(bad.choices).toEqual({});
    expect(bad.ignoreAll).toBe(false);
    expect(bad.fileName).toBe('survey');
  });
});

describe('checks', () => {
  const s = state();
  const east = rect(38, 10, 50, 30); // across the easement strip (x 40 to 46)
  const free = rect(10, 10, 30, 30);

  it('reports a building over a respected easement with every field a violation carries (21.13)', () => {
    const c = checkSurvey(s, [el('b-1', 'building', east), el('b-2', 'building', free)]);
    const v = c.violations.find((x) => x.geometryRef === 'b-1')!;
    expect(v).toMatchObject({ ruleId: 'survey.limit.other.noBuilding', comparator: 'max', unit: 'm2', required: 0, delta: v.provided, elementKind: 'building' });
    expect(v.provided).toBeCloseTo(6 * 20, 6);
    expect(v.citation.document).toBe('Survey survey-constraints-synthetic.dxf, layer EASEMENT');
    expect(v.citation.clause).toContain('instrument TEST-0001');
    expect(v.citation.clause).toContain('plan 66R-00001');
    expect(v.title).toMatch(/^Building on an easement: easement: no building \(no standard loaded; open question\)$/);
    expect(c.violations.some((x) => x.geometryRef === 'b-2')).toBe(false);
  });

  it('a lot over an easement is burdened, not a violation (21.13)', () => {
    const c = checkSurvey(s, [el('lot-1', 'lot', east)]);
    expect(c.violations.filter((x) => x.constraintId === id(s, 'easement'))).toEqual([]);
    expect(c.burdened).toEqual([expect.objectContaining({ elementId: 'lot-1', constraintId: id(s, 'easement') })]);
    expect(c.burdened[0]!.area).toBeCloseTo(120, 6);
  });

  it('a street or parking over an easement is a consent item when it counts in landscaped area, a violation when kept soft', () => {
    const counted = setTreatment(s, id(s, 'easement'), 'count-landscaped');
    const c = checkSurvey(counted, [el('p1', 'parking', east), el('st', 'street', east)]);
    expect(c.violations).toEqual([]);
    expect(c.openItems.filter((i) => i.reason === 'consent').map((i) => i.detail)).toEqual([
      'Parking over the easement: crossing or encroachment agreement needed (holder not known)',
      'Street over the easement: crossing or encroachment agreement needed (holder not known)',
    ]);
    const soft = checkSurvey(s, [el('p1', 'parking', east)]);
    expect(soft.violations.map((v) => v.ruleId)).toEqual(['survey.easement.keep-soft']);
  });

  it('does not count a street meeting a right-of-way or a widening, but does count a lot on one', () => {
    const onRow = rect(10, -15, 30, -5);
    const onWidening = rect(10, 0, 30, 2);
    const c = checkSurvey(s, [el('st', 'street', onRow), el('st2', 'street', onWidening), el('lot', 'lot', onRow), el('lot2', 'lot', onWidening)]);
    expect(c.violations.map((x) => `${x.ruleId}:${x.geometryRef}`).sort()).toEqual(['survey.conveyed.road-widening:lot2', 'survey.right-of-way.keep-road:lot']);
  });

  it('measures a line limit by the length of it inside the element, in metres', () => {
    // Top of bank runs (70,80) to (85,55) to (110,45) to (120,40): the box 90 to 110 by 40 to 60 holds its segment from x 90 to 110.
    const c = checkSurvey(s, [el('lot', 'lot', rect(90, 40, 110, 60))]);
    const v = c.violations.find((x) => x.ruleId === 'survey.limit-line')!;
    expect(v.unit).toBe('m');
    expect(v.provided).toBeCloseTo(Math.hypot(20, 20 * (45 - 55) / (110 - 85)), 5);
  });

  it('lists needsDocumentation constraints as open items, not violations', () => {
    const c = checkSurvey(s, [el('lot', 'lot', rect(0, 0, 120, 80))]);
    expect(c.openItems.map((i) => i.reason)).toEqual(['needs-documentation', 'needs-documentation']);
    expect(c.violations.every((v) => v.ruleId !== 'survey.encroachment' && v.ruleId !== 'survey.possible-unregistered')).toBe(true);
    let t = setChoice(s, id(s, 'encroachment'), 'respect');
    expect(checkSurvey(t, [el('lot', 'lot', rect(0, 0, 120, 100))]).violations.some((v) => v.ruleId === 'survey.encroachment')).toBe(true);
    t = setChoice(t, id(s, 'easement'), 'needsDocumentation');
    expect(checkSurvey(t, [el('lot', 'lot', east)]).openItems.some((i) => i.label.includes('TEST-0001'))).toBe(true);
  });

  it('notes ignored constraints with their reasons and stops checking them', () => {
    const t = setChoice(s, id(s, 'easement'), 'ignore', 'released');
    const c = checkSurvey(t, [el('lot', 'building', east)]);
    expect(c.violations.some((v) => v.constraintId === id(s, 'easement'))).toBe(false);
    expect(c.ignored).toEqual([{ id: id(s, 'easement'), label: expect.stringContaining('TEST-0001'), reason: 'released' }]);
  });

  it('with the global switch on, nothing is a violation or an open item and everything is noted as ignored', () => {
    const c = checkSurvey(setIgnoreAll(s, true), [el('lot', 'lot', rect(0, 0, 120, 80))]);
    expect(c).toMatchObject({ ignoreAll: true, violations: [], openItems: [], checked: 0 });
    expect(c.ignored).toHaveLength(7);
  });

  it('a respected constraint with no geometry is an open item, not silently dropped', () => {
    const t = setChoice(newSurveyState('x.dxf', 'dxf', reviewSurvey({ entities: [{ type: 'text', layer: 'T', text: 'EASEMENT', position: { x: 0, y: 0 } }] }).constraints), 'sc-1', 'respect');
    const c = checkSurvey(t, [el('lot', 'lot', rect(-5, -5, 5, 5))]);
    expect(c.openItems).toEqual([expect.objectContaining({ id: 'sc-1', reason: 'no-geometry' })]);
  });

  it('is empty without a survey', () => {
    expect(checkSurvey(null, [el('lot', 'lot', east)])).toMatchObject({ violations: [], openItems: [], ignored: [], checked: 0 });
  });

  it('ignores overlaps at or under the 1e-6 geometry tolerance', () => {
    const c = checkSurvey(s, [el('b', 'building', rect(46 - 1e-9, 10, 60, 30))]);
    expect(c.violations.some((v) => v.constraintId === id(s, 'easement'))).toBe(false);
  });

  it('exports the respected areas for generators that take exclusions later', () => {
    const regions = respectedRegions(s);
    expect(regions).toHaveLength(4); // easement, right-of-way, reserve, widening; the top of bank line has no width, so no area
    expect(respectedRegions(setIgnoreAll(s, true))).toEqual([]);
    expect(respectedRegions(null)).toEqual([]);
  });

  it('lists open PDF checklist items until they are confirmed or dismissed', () => {
    const base = newSurveyState('x.pdf', 'pdf', [], [{ id: 'pdf-1', kind: 'easement', label: 'Easement', text: 'EASEMENT', page: 1, at: { x: 0.5, y: 0.2 }, where: 'upper centre', state: 'open' }]);
    expect(checkSurvey(base, []).openItems).toEqual([expect.objectContaining({ id: 'pdf-1', reason: 'pdf-trace-or-confirm' })]);
    expect(checkSurvey(setChecklistState(base, 'pdf-1', 'confirmed'), []).openItems).toEqual([]);
  });
});

describe('sheet notes', () => {
  it('list ignored constraints with layer and reason, in capitals, and stay empty when nothing is ignored', () => {
    const s = state();
    expect(ignoredSheetNotes(s)).toEqual([]);
    expect(ignoredSheetNotes(null)).toEqual([]);
    const t = setChoice(s, id(s, 'easement'), 'ignore', 'released by owner');
    expect(ignoredSheetNotes(t)).toEqual([
      '1 SURVEY AND TITLE CONSTRAINT WAS IGNORED IN THIS LAYOUT:',
      'EASEMENT, INSTRUMENT TEST-0001 (LAYER EASEMENT). REASON: RELEASED BY OWNER',
    ]);
    const all = ignoredSheetNotes(setIgnoreAll(s, true));
    expect(all[0]).toBe('ALL 7 SURVEY AND TITLE CONSTRAINTS READ FROM THE SURVEY WERE IGNORED IN THIS LAYOUT, TITLE ITEMS INCLUDED:');
    expect(all).toHaveLength(8);
  });
});

describe('treatments, types and evidence (21.12)', () => {
  const s = state();

  it('keeps check status, treatment and evidence as three separate fields', () => {
    const e = s.constraints.find((c) => c.kind === 'easement')!;
    const t = setTreatment(s, e.id, 'count-landscaped');
    expect(t.choices).toEqual({});
    expect(t.treatments).toEqual({ [e.id]: { treatment: 'count-landscaped' } });
    expect(treatmentOf(t, e).treatment).toBe('count-landscaped');
    expect(evidenceOf(e)).toBe('drawing only');
    expect(setChoice(t, e.id, 'ignore').treatments).toEqual(t.treatments);
  });

  it('offers treatments per kind, with defaults from the survey-constraint ruleset', () => {
    const tr = (kind: string) => treatmentOf(s, s.constraints.find((c) => c.kind === kind)!);
    expect(tr('right-of-way')).toMatchObject({ type: 'access', treatment: 'keep-road', typeConfirmed: true });
    expect(tr('easement')).toMatchObject({ type: 'other', treatment: 'keep-soft', typeConfirmed: false });
    expect(tr('reserve').treatment).toBe('convey');
    expect(tr('road-widening').treatment).toBe('convey');
    expect(tr('limit-line').treatment).toBe('keep-outside');
    expect(tr('encroachment').treatment).toBeNull();
    // A treatment a kind does not offer is refused.
    expect(setTreatment(s, id(s, 'reserve'), 'keep-soft')).toBe(s);
  });

  it('suggests a type from the purpose words; the confirmed type sets the default treatment and limits', () => {
    const r = reviewSurvey({ entities: [
      { type: 'polyline', layer: 'EASEMENT', points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 40 }, { x: 0, y: 40 }], closed: true },
      { type: 'text', layer: 'T', text: '6.0 M WIDE ACCESS EASEMENT', position: { x: 3, y: 20 } },
    ] });
    const c = r.constraints[0]!;
    expect(suggestType(c)).toBe('access');
    let st = newSurveyState('x.dxf', 'dxf', r.constraints);
    expect(treatmentOf(st, c)).toMatchObject({ type: 'access', typeConfirmed: false, treatment: 'count-landscaped' });
    st = setConstraintType(st, c.id, 'servicing');
    expect(treatmentOf(st, c)).toMatchObject({ type: 'servicing', typeConfirmed: true, treatment: 'keep-soft' });
    expect(limitsFor('easement', 'servicing').map((l) => [l.ruleId, l.status])).toEqual([
      ['survey.limit.servicing.noBuilding', 'open-question'], ['survey.limit.servicing.noTreesOverPipe', 'open-question'],
    ]);
    expect(limitsFor('right-of-way', null).map((l) => l.ruleId)).toEqual(['survey.limit.access.passableConnected']);
  });

  it('keeps a released item respected until the release is recorded, then lists it to be released', () => {
    const row = id(s, 'right-of-way');
    let t = setTreatment(s, row, 'release');
    const lot = el('lot', 'lot', rect(10, -15, 30, -5));
    let c = checkSurvey(t, [lot]);
    expect(c.violations.some((v) => v.constraintId === row)).toBe(true);
    expect(c.openItems.some((i) => i.id === row && i.reason === 'release')).toBe(true);
    t = setReleased(t, row, 'AB000009');
    c = checkSurvey(t, [lot]);
    expect(c.violations.some((v) => v.constraintId === row)).toBe(false);
    expect(c.toRelease).toEqual([expect.objectContaining({ id: row, reason: 'AB000009' })]);
    expect(ignoredSheetNotes(t).at(-1)).toMatch(/TO BE RELEASED \(RELEASE AB000009\)$/);
  });

  it('flags a conflict when two labels give lifecycle words that disagree', () => {
    const r = reviewSurvey({ entities: [
      { type: 'polyline', layer: 'EASEMENT', points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 40 }, { x: 0, y: 40 }], closed: true },
      { type: 'text', layer: 'T', text: 'EX. EASEMENT', position: { x: 3, y: 10 } },
      { type: 'text', layer: 'T', text: 'EASEMENT TO BE RELEASED', position: { x: 3, y: 30 } },
    ] });
    expect(evidenceOf(r.constraints[0]!)).toBe('conflict');
  });

  it('saves and cleans treatments', () => {
    const t = setReleased(setTreatment(setConstraintType(s, id(s, 'easement'), 'utility'), id(s, 'right-of-way'), 'release'), id(s, 'right-of-way'), 'AB000009');
    expect(sanitiseSurveyState(JSON.parse(JSON.stringify(t)))).toEqual(t);
    const bad = sanitiseSurveyState({ ...t, treatments: { [id(s, 'reserve')]: { treatment: 'keep-road', type: 'utility' }, ghost: { type: 'access' } } })!;
    expect(bad.treatments).toBeUndefined();
  });
});

describe('generator inputs (21.13)', () => {
  const s = state();
  it('gives holes for conveyed land, building keep-clear for easements, and a fixed street for a right-of-way kept as a road', () => {
    const g = constraintInputs(s);
    expect(g.holes).toHaveLength(2); // reserve and widening; the top of bank line has no width
    expect(g.buildingKeepClear).toHaveLength(2); // easement and right-of-way
    expect(g.noHardSurface).toHaveLength(1); // the easement, kept as open soft landscaping
    expect(g.fixedStreets).toHaveLength(1);
    const st = g.fixedStreets[0]!;
    expect(Math.abs(st.points[0]!.y + 10)).toBeLessThan(1e-6);
    expect(st.width).toBeCloseTo(20, 6);
  });
  it('a through-way is a hole; an ignored or released item gives nothing', () => {
    const row = id(s, 'right-of-way');
    expect(constraintInputs(setTreatment(s, row, 'keep-through-way')).holes).toHaveLength(3);
    expect(constraintInputs(setReleased(setTreatment(s, row, 'release'), row, 'AB000009')).fixedStreets).toEqual([]);
    expect(constraintInputs(setIgnoreAll(s, true))).toEqual({ holes: [], buildingKeepClear: [], noHardSurface: [], fixedStreets: [], noStreets: [] });
  });
  it('a private road kept as a road is a hole, never a public street', () => {
    const row = id(s, 'right-of-way');
    const priv = { ...s, constraints: s.constraints.map((c) => (c.id === row ? { ...c, subKind: 'private-road' } : c)) };
    const g = constraintInputs(priv);
    expect(g.fixedStreets).toEqual([]);
    expect(g.holes).toHaveLength(3);
  });
});
