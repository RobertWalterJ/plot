import { describe, expect, it } from 'vitest';
import { loadRuleset, RulesetError } from '../../src/rules/index.ts';
import { readJson, toronto } from '../helpers.ts';

const citation = { document: 'Test by-law', clause: '1(1)', text: 'Test.' };
const base = { id: 'test/x', name: 'Test', jurisdiction: 'Nowhere', document: 'Test by-law', sourceVersion: 'v1' };

describe('ruleset loading', () => {
  it('loads the Toronto Chapter 200 ruleset', () => {
    const t = toronto();
    expect(t.rules.size).toBeGreaterThan(10);
    for (const { rule } of t.rules.values()) expect(rule.citation.text.length).toBeGreaterThan(0);
  });

  it('loads the template', () => {
    expect(() => loadRuleset(readJson('rulesets/template/template.json'))).not.toThrow();
  });

  it('rejects a rule without a citation', () => {
    const bad = { ...base, rules: [{ id: 'a', title: 'A', unit: 'm', comparator: 'min', status: 'transcribed', value: 1 }] };
    expect(() => loadRuleset(bad)).toThrow(RulesetError);
  });

  it('rejects a rule with both a value and cases', () => {
    const bad = { ...base, rules: [{ id: 'a', title: 'A', unit: 'm', comparator: 'min', status: 'transcribed', citation, value: 1, cases: [{ when: 'true', value: 2 }] }] };
    expect(() => loadRuleset(bad)).toThrow(/schema/);
  });

  it('rejects duplicate ids, bad expressions and undeclared inputs together', () => {
    const rule = (id: string, extra: object) => ({ id, title: id, unit: 'm', comparator: 'min', status: 'transcribed', citation, ...extra });
    const bad = {
      ...base,
      rules: [
        rule('a', { value: 1 }),
        rule('a', { value: 2 }),
        rule('b', { expr: '1 +' }),
        rule('c', { inputs: [{ name: 'x', type: 'number' }], cases: [{ when: 'y > 1', value: 1 }] }),
      ],
    };
    try {
      loadRuleset(bad);
      expect.unreachable();
    } catch (err) {
      const problems = (err as RulesetError).problems.join('\n');
      expect(problems).toMatch(/a: duplicate rule id/);
      expect(problems).toMatch(/b expr/);
      expect(problems).toMatch(/'y' is not a declared input/);
    }
  });
});
