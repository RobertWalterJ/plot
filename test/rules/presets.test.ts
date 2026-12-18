import { describe, expect, it } from 'vitest';
import { combineRulesets, loadRuleset, resolve, startCustomRuleset, type Ruleset } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

type Index = { presets: { id: string; files: string[]; kind: string; default?: boolean }[]; template: string };
const index = readJson('rulesets/index.json') as Index;

describe('preset registry (the by-law picker)', () => {
  it.each(index.presets.map((p) => [p.id, p]))('%s loads, and its files combine without clashes', (_id, p) => {
    const parts = p.files.map((f) => loadRuleset(readJson(`rulesets/${f}`)));
    p.files.forEach((f, i) => expect(parts[i]!.rulesets[0]!.id).toBe(f.replace(/\.json$/, '')));
    expect(() => combineRulesets(...parts)).not.toThrow();
  });

  it('has one default per kind', () => {
    for (const kind of new Set(index.presets.map((p) => p.kind))) {
      expect(index.presets.filter((p) => p.kind === kind && p.default)).toHaveLength(1);
    }
  });
});

describe('custom rulesets', () => {
  const toronto = readJson('rulesets/toronto-569-2013/chapter-200-parking.json') as Ruleset;
  const meta = { id: 'custom/my-town', name: 'My Town parking', jurisdiction: 'My Town', document: 'My Town Zoning By-law' };

  it('start from a preset, keep its structure, and reset review status', () => {
    const custom = startCustomRuleset(meta, toronto);
    expect(custom.custom).toBe(true);
    expect(custom.rules.map((r) => r.id)).toEqual(toronto.rules.map((r) => r.id));
    expect(custom.rules.every((r) => r.status === 'transcribed')).toBe(true);
    expect(toronto.rules.find((r) => r.id === 'parking.accessible.width')!.status).toBe('under-appeal'); // original untouched
  });

  it('take the user\'s own values and still load', () => {
    const custom = startCustomRuleset(meta, toronto);
    const aisle = custom.rules.find((r) => r.id === 'parking.driveAisle.width')!;
    aisle.cases = [{ when: 'stallAngle >= 0 && stallAngle <= 90', value: 6.7 }];
    aisle.citation = { document: 'My Town Zoning By-law', clause: '4.2.1', text: 'Drive aisles shall be at least 6.7 m wide.' };
    const loaded = loadRuleset(custom);
    const req = resolve(loaded, 'parking.driveAisle.width', { stallAngle: 45 });
    expect(req.value).toBe(6.7);
    expect(req.citation.clause).toBe('4.2.1');
  });

  it('can start blank', () => {
    expect(() => loadRuleset(startCustomRuleset(meta))).not.toThrow();
  });
});
