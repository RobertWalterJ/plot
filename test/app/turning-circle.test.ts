/** A municipality with no turning circle in its standards: Plot asks for the size, and says what the municipality's plan thinks of cul-de-sacs. The site is synthetic. */
import { describe, expect, it } from 'vitest';
import { defaultPresetIds, freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { findPattern } from '../../src/principles/presets.ts';

const TOWN = { zoningId: 'grand-valley-2009-10', accessId: '', engineeringId: 'street-standards/grand-valley' };
const sized = (line?: number, curb?: number) => ({ ...TOWN, streetDesign: { values: { ...(line ? { 'circle.streetline': line } : {}), ...(curb ? { 'circle.curb': curb } : {}) } } });
const circle = (ids: string[]) => loadCombined(ids).rules.get('road.culdesac.radius.streetline')?.rule;

describe('a turning circle the municipality does not give', () => {
  it('is blank until both sizes are entered, and is marked as the person\u2019s own', () => {
    expect(circle(defaultPresetIds(sized()))).toBeUndefined();
    expect(circle(defaultPresetIds(sized(18)))).toBeUndefined();
    expect(circle(defaultPresetIds(sized(12, 13)))).toBeUndefined();
    const own = circle(defaultPresetIds(sized(18, 13)))!;
    expect([own.value, own.status, own.citation.document]).toEqual([18, 'open-question', 'Entered by the user']);
    expect(loadCombined(defaultPresetIds(sized(18, 13))).rules.get('road.culdesac.boulevard.width')!.rule.value).toBe(5);
  });
  it('never replaces the municipality\u2019s own', () => {
    const ids = defaultPresetIds({ ...sized(99, 98), engineeringId: 'street-standards/kitchener' });
    expect(circle(ids)!.value).toBe(20);
  });
  it('is kept in a saved project', () => {
    expect(migrateDoc({ ...freshDoc(), streetDesign: { values: { 'circle.curb': 13, 'circle.streetline': 'x' }, flip: {}, paths: true } } as never).streetDesign.values).toEqual({ 'circle.curb': 13 });
  });
  it('says so, and quotes the policy on cul-de-sacs, where a layout has them', () => {
    const doc = { ...freshDoc(), ...TOWN, boundary: [{ x: 0, y: 0 }, { x: 420, y: 0 }, { x: 420, y: 330 }, { x: 0, y: 330 }], accessPoints: [{ id: 'a', at: { x: 0, y: 165 }, externalClass: 'collector', movement: 'full' }] } as never;
    const ids = defaultPresetIds(TOWN), r = curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)), notes = r.notes.join(' ');
    expect(r.streets.some((s) => s.culDeSac)).toBe(true);
    expect(notes).toContain('No turning circle size was found for this municipality');
    expect(notes).toContain('The use of cul-de-sacs shall be discouraged');
    expect(notes).toContain('s. 8.8 a) ix');
  }, 60000);
});
