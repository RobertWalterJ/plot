import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rect, type Polygon } from '../../src/geometry/index.ts';
import {
  checkSurvey, ignoredSheetNotes, newSurveyState, readSurveyEntities, respectedRegions, reviewSurvey, sanitiseSurveyState, setChecklistState, setChoice, setIgnoreAll, statusCounts, transformConstraints,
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

  it('reports a lot over a respected easement with every field a violation carries', () => {
    const c = checkSurvey(s, [el('lot-1', 'lot', east), el('lot-2', 'lot', free)]);
    const v = c.violations.find((x) => x.ruleId === 'survey.easement')!;
    expect(v).toMatchObject({ geometryRef: 'lot-1', comparator: 'max', unit: 'm2', required: 0, delta: v.provided, elementKind: 'lot' });
    expect(v.provided).toBeCloseTo(6 * 20, 6);
    expect(v.citation.document).toBe('Survey survey-constraints-synthetic.dxf, layer EASEMENT');
    expect(v.citation.clause).toContain('instrument TEST-0001');
    expect(v.citation.clause).toContain('plan 66R-00001');
    expect(v.title).toBe('Lot overlaps easement on the survey');
    expect(c.violations.some((x) => x.geometryRef === 'lot-2')).toBe(false);
  });

  it('checks buildings and parking the same way', () => {
    const c = checkSurvey(s, [el('b1', 'building', east), el('p1', 'parking', east)]);
    expect(c.violations.filter((x) => x.ruleId === 'survey.easement').map((x) => x.elementKind).sort()).toEqual(['building', 'parking']);
  });

  it('does not count a street meeting a right-of-way or a widening, but does count a lot on one', () => {
    const onRow = rect(10, -15, 30, -5);
    const onWidening = rect(10, 0, 30, 2);
    const c = checkSurvey(s, [el('st', 'street', onRow), el('st2', 'street', onWidening), el('lot', 'lot', onRow), el('lot2', 'lot', onWidening)]);
    expect(c.violations.map((x) => `${x.ruleId}:${x.geometryRef}`).sort()).toEqual(['survey.right-of-way:lot', 'survey.road-widening:lot2']);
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
    const c = checkSurvey(t, [el('lot', 'lot', east)]);
    expect(c.violations.some((v) => v.ruleId === 'survey.easement')).toBe(false);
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
    const c = checkSurvey(s, [el('lot', 'lot', rect(46 - 1e-9, 10, 60, 30))]);
    expect(c.violations.some((v) => v.ruleId === 'survey.easement')).toBe(false);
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
    expect(all[0]).toBe('ALL 7 SURVEY AND TITLE CONSTRAINTS READ FROM THE SURVEY WERE IGNORED IN THIS LAYOUT:');
    expect(all).toHaveLength(8);
  });
});
