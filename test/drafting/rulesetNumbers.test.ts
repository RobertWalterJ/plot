import { describe, expect, it } from 'vitest';
import { loadRuleset } from '../../src/rules/index.ts';
import { hamiltonNotePack } from '../../src/drafting/sitePlanNotes.ts';
import { parkGuidelinesFromRules } from '../../src/drafting/parkAdvisories.ts';
import { readJson } from '../helpers.ts';

describe('numbers that municipal documents give come from rulesets', () => {
  it('prints the Hamilton note values read from the ruleset, with their citations', () => {
    const notes = hamiltonNotePack({ a: 5, b: 5 });
    expect(notes[2]).toContain('PLUS OR MINUS 7.5 m');
    expect(notes[3]).toContain('WITHIN 5% MAXIMUM FOR THE FIRST 7.5 m');
    expect(notes[3]).toContain('WITHIN 10% MAXIMUM THEREAFTER');
    expect(notes[6]).toContain('NOT TO EXCEED A HEIGHT OF 0.60 METRES');
    const rs = loadRuleset(readJson('rulesets/hamilton-site-plan/submission-notes.json'));
    for (const { rule } of rs.rules.values()) {
      expect(rule.citation.document).toBe('Site Plan Application Submission Requirements and Information (City of Hamilton, Planning and Economic Development Department)');
      expect(rule.citation.url).toMatch(/^https:\/\/www\.hamilton\.ca\//);
    }
  });

  it('builds the park guideline table from the Ottawa ruleset, in hectares and shares', () => {
    const g = parkGuidelinesFromRules(loadRuleset(readJson('rulesets/ottawa-park-development-manual/park-blocks.json')));
    expect(g.map((x) => x.type)).toEqual(['district', 'community', 'neighbourhood', 'parkette', 'urban-parkette', 'urban-plaza', 'woodland']);
    const parkette = g.find((x) => x.type === 'parkette')!;
    expect(parkette).toMatchObject({ label: 'Parkette', minHa: 0.4, maxHa: 1.2, minFrontageShare: 0.5 });
    expect(parkette.citation).toContain('Park Development Manual');
    expect(g.find((x) => x.type === 'district')).toMatchObject({ minHa: 10, minFrontageShare: 0.75 });
    expect(g.find((x) => x.type === 'district')!.maxHa).toBeUndefined();
    expect(g.find((x) => x.type === 'woodland')!.minFrontageShare).toBe(0.25);
  });
});
