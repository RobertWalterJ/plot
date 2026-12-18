import { describe, expect, it } from 'vitest';
import { loadRuleset, resolve, rulesetFromTable, type Ruleset } from '../../src/rules/index.ts';
import {
  addCustom, addImported, discardDraft, editCustom, loadCustoms, mergeRulesets, persistCustoms, problemsOf, removeCustom, type CustomEntry,
} from '../../src/app/customRulesets.ts';
import { addCase, addInput, addRule, blankRule, enumText, modeOf, moveCase, parseEnum, patchCase, patchInput, patchRule, removeCase, removeInput, setMode } from '../../src/app/ruleEdit.ts';
import { allPresets, findPreset, loadCombined, presetJson, setCustomEntries } from '../../src/app/rulesets.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { downloadText, rulesetFileName, slug } from '../../src/app/download.ts';
import { readJson } from '../helpers.ts';

const template = readJson('rulesets/template/template.json') as Ruleset;
const toronto = () => mergeRulesets(presetJson('toronto-569-2013') as Ruleset[]);
const meta = { id: 'custom/town', name: 'Town', jurisdiction: 'Town', document: 'Town Zoning By-law' };
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('custom ruleset store', () => {
  it('starts from the template or a merged preset, and checks the id', () => {
    const a = addCustom([], ['toronto-569-2013'], meta, 'zoning', template);
    expect(a.problems).toEqual([]);
    expect(a.entry!.ruleset.custom).toBe(true);
    expect(a.entry!.ruleset.rules.every((r) => r.status === 'transcribed')).toBe(true);
    expect(addCustom(a.list, [], meta, 'zoning', template).problems[0]).toContain('already used');
    expect(addCustom([], ['custom/town'], meta, 'zoning').problems[0]).toContain('already used');
    expect(addCustom([], [], { ...meta, id: ' ' }, 'zoning').problems[0]).toContain('empty');
    const b = addCustom([], [], { ...meta, sourceUrl: ' https://example.org ' }, 'zoning', toronto());
    expect(b.entry!.ruleset.rules.length).toBe(toronto().rules.length);
    expect(b.entry!.ruleset.sourceUrl).toBe('https://example.org');
    expect(b.entry!.ruleset.options?.length).toBeGreaterThan(0); // the frontage measurement option travels with the copy
    expect(() => loadRuleset(b.entry!.ruleset)).not.toThrow();
  });

  it('a valid edit becomes active; an invalid one is kept as a draft and never activated', () => {
    const { list } = addCustom([], [], meta, 'zoning', toronto());
    const id = meta.id;
    const ok = editCustom(list, id, (r) => ({ ...r, name: 'Renamed' }));
    expect(ok.problems).toEqual([]);
    expect(ok.list[0]!.ruleset.name).toBe('Renamed');
    expect(ok.list[0]!.rev).toBeGreaterThan(list[0]!.rev);

    const bad = editCustom(ok.list, id, (r) => patchRule(r, 0, (x) => ({ ...x, expr: 'nope +', cases: undefined, value: undefined })));
    expect(bad.problems.length).toBeGreaterThan(0);
    expect(bad.list[0]!.draft).toBeDefined();
    expect(bad.list[0]!.ruleset).toEqual(ok.list[0]!.ruleset); // active ruleset untouched
    expect(bad.list[0]!.rev).toBe(ok.list[0]!.rev);

    // The next edit builds on the draft, and fixing it makes it active again.
    const fixed = editCustom(bad.list, id, (r) => patchRule(r, 0, (x) => setMode({ ...x, expr: undefined }, 'value')));
    expect(fixed.problems).toEqual([]);
    expect(fixed.list[0]!.draft).toBeUndefined();
    expect(fixed.list[0]!.ruleset.rules[0]!.value).toBe(0);
    expect(discardDraft(bad.list, id)[0]!.draft).toBeUndefined();
  });

  it('keeps the id fixed, and lists a rule id clash as a problem', () => {
    const { list } = addCustom([], [], meta, 'zoning', template);
    const e = editCustom(list, meta.id, (r) => ({ ...r, id: 'something/else' }));
    expect(e.list[0]!.ruleset.id).toBe(meta.id);
    const clash = editCustom(list, meta.id, (r) => addRule(patchRule(addRule(r), 1, (x) => ({ ...x, id: r.rules[0]!.id }))));
    expect(clash.problems.join(' ')).toMatch(/duplicate/i);
  });

  it('round-trips through a plot: key and ignores junk', () => {
    const s = mem();
    const { list } = addCustom([], [], meta, 'engineering', template);
    persistCustoms(list, s);
    expect([...s.m.keys()]).toEqual(['plot:rulesets']);
    expect(loadCustoms(s)).toHaveLength(1);
    expect(loadCustoms(s)[0]!.kind).toBe('engineering');
    s.setItem('plot:rulesets', '{bad');
    expect(loadCustoms(s)).toEqual([]);
    s.setItem('plot:rulesets', JSON.stringify({ rulesets: [{ id: 'x', kind: 'nonsense', ruleset: { rules: [] } }] }));
    expect(loadCustoms(s)).toEqual([]);
  });

  it('removes entries', () => {
    const { list } = addCustom([], [], meta, 'zoning', template);
    expect(removeCustom(list, meta.id)).toEqual([]);
  });
});

describe('imports', () => {
  it('imports a valid ruleset and renames a clashing id', () => {
    const a = addImported([], ['template/example'], template, 'zoning');
    expect(a.entry!.id).toBe('template/example-2');
    expect(a.entry!.ruleset.custom).toBe(true);
    expect(addImported([], [], { ...template, rules: [{ ...template.rules[0]!, comparator: 'sideways' as never }] }, 'zoning').problems.length).toBeGreaterThan(0);
    expect(problemsOf({})).not.toEqual([]);
  });
  it('reads the CSV template with no problems', () => {
    const text = require_('rulesets/template/template-table.csv');
    const t = rulesetFromTable(text, meta);
    expect(t.problems).toEqual([]);
    expect(addImported([], [], t.ruleset, 'zoning').problems).toEqual([]);
  });
  it('reports table problems with line numbers', () => {
    const t = rulesetFromTable('rule_id,title,unit,comparator,clause,text,value\nr.a,A,m,min,1,text,x\n,B,m,min,1,text,2\n', meta);
    expect(t.problems.some((p) => p.startsWith('line 2:'))).toBe(true);
    expect(t.problems.some((p) => p.startsWith('line 3:'))).toBe(true);
  });
});

import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
function require_(p: string) { return readFileSync(resolvePath(__dirname, '../..', p), 'utf8'); }

describe('registry: custom rulesets sit beside the presets', () => {
  it('shows them in the picker list, loads them, and refreshes when one changes', () => {
    const { list } = addCustom([], [], { ...meta, id: 'custom/reg' }, 'zoning', toronto());
    setCustomEntries(list);
    const p = allPresets().find((x) => x.id === 'custom/reg')!;
    expect(p.custom).toBe(true);
    expect(p.kind).toBe('zoning');
    expect(findPreset('custom/reg')).toBeDefined();
    const ctx = { zone: 'RD', typology: 'detached', labelFrontage: 0, labelArea: 0, individualDriveway: true, overlayCoverage: 0 };
    const before = resolve(loadCombined(['custom/reg']), 'lot.frontage.min', ctx);
    expect(before.value).toBe(12);

    const edited = editCustom(list, 'custom/reg', (r) => patchRule(r, r.rules.findIndex((x) => x.id === 'lot.frontage.min'), (rule) => patchCase(rule, 1, { value: 10 })));
    expect(edited.problems).toEqual([]);
    setCustomEntries(edited.list);
    expect(resolve(loadCombined(['custom/reg']), 'lot.frontage.min', ctx).value).toBe(10);
    // The preset itself is unchanged.
    expect(resolve(loadCombined(['toronto-569-2013']), 'lot.frontage.min', ctx).value).toBe(12);
    setCustomEntries([]);
    expect(allPresets().some((x) => x.id === 'custom/reg')).toBe(false);
  });

  it('a saved project that names a missing custom ruleset falls back to the default', () => {
    setCustomEntries([]);
    const d = migrateDoc({ zoningId: 'custom/gone', engineeringId: 'custom/gone' } as never);
    expect(d.zoningId).toBe(freshDoc().zoningId);
    expect(d.engineeringId).toBe(freshDoc().engineeringId);
    const { list } = addCustom([], [], { ...meta, id: 'custom/here' }, 'zoning', toronto());
    setCustomEntries(list);
    expect(migrateDoc({ zoningId: 'custom/here' } as never).zoningId).toBe('custom/here');
    expect(migrateDoc({ engineeringId: 'custom/here' } as never).engineeringId).toBe(freshDoc().engineeringId); // wrong kind
    setCustomEntries([]);
  });
});

describe('rule edits', () => {
  const rule = () => ({ ...blankRule({ document: 'D', rules: [] }) });
  it('switches between value, expression and cases', () => {
    let r = rule();
    expect(modeOf(r)).toBe('value');
    r = setMode({ ...r, value: 7 }, 'expr');
    expect(r).toMatchObject({ expr: '7' });
    expect(r.value).toBeUndefined();
    r = setMode(r, 'cases');
    expect(r.cases).toEqual([{ when: 'true', expr: '7' }]);
    expect(setMode(r, 'value').value).toBe(0);
    expect(modeOf(r)).toBe('cases');
  });
  it('adds, edits, reorders and removes cases', () => {
    let r = setMode(rule(), 'cases');
    r = addCase(r);
    r = patchCase(r, 1, { when: "zone == 'RD'", value: 4 });
    r = patchCase(r, 0, { kind: 'expr', expr: '1 + 1' });
    expect(r.cases![0]).toMatchObject({ expr: '1 + 1' });
    expect(r.cases![0]!.value).toBeUndefined();
    r = moveCase(r, 1, -1);
    expect(r.cases![0]!.when).toBe("zone == 'RD'");
    expect(moveCase(r, 0, -1)).toBe(r);
    r = patchCase(r, 0, { ownCitation: true });
    expect(r.cases![0]!.citation).toEqual(r.citation);
    r = patchCase(r, 0, { ownCitation: false });
    expect(r.cases![0]!.citation).toBeUndefined();
    expect(removeCase(r, 0).cases).toHaveLength(1);
  });
  it('edits inputs and their allowed values', () => {
    let r = addInput(rule());
    r = patchInput(r, 0, { name: 'zone', type: 'string', enum: parseEnum('RD, RS | RT', 'string') });
    expect(r.inputs![0]!.enum).toEqual(['RD', 'RS', 'RT']);
    expect(enumText(r.inputs![0]!)).toBe('RD, RS, RT');
    r = patchInput(r, 0, { type: 'number', enum: parseEnum('1, 2', 'number') });
    expect(r.inputs![0]!.enum).toEqual([1, 2]);
    r = patchInput(r, 0, { enum: parseEnum('', 'number') });
    expect(r.inputs![0]!.enum).toBeUndefined();
    expect(removeInput(r, 0).inputs).toBeUndefined();
  });
  it('a blank rule is valid straight away', () => {
    const { list } = addCustom([], [], meta, 'zoning', template);
    const e = editCustom(list, meta.id, (r) => addRule(r));
    expect(e.problems).toEqual([]);
    expect(e.list[0]!.ruleset.rules.length).toBe(template.rules.length + 1);
  });
});

describe('downloads', () => {
  it('names files after the ruleset id', () => {
    expect(slug('custom/My Town!')).toBe('custom-my-town');
    expect(rulesetFileName('custom/town', 'csv')).toBe('plot-ruleset-custom-town.csv');
    expect(rulesetFileName('///', 'json')).toBe('plot-ruleset-ruleset.json');
    expect(typeof downloadText).toBe('function');
  });
});
