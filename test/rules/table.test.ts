import { describe, expect, it } from 'vitest';
import { loadRuleset, resolve, type Ruleset } from '../../src/rules/index.ts';
import { parseCsv, rulesetFromTable, rulesetToTable } from '../../src/rules/table.ts';
import { readJson } from '../helpers.ts';

const meta = { id: 'test/table', name: 'Table import test', jurisdiction: 'Example', document: 'Example By-law' };

describe('ruleset tables', () => {
  it('parses quoted CSV cells with commas, quotes and newlines', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi""\nthen left"\r\n\n1,2')).toEqual([['a', 'b'], ['x, y', 'he said "hi"\nthen left'], ['1', '2']]);
  });

  it('builds plain and conditional rules that load and resolve', () => {
    const csv = [
      'rule_id,title,unit,comparator,inputs,when,value,expr,clause,text',
      'lot.frontage.min,Minimum lot frontage,m,min,zone:string=R1|R2; corner:boolean,zone == \'R1\',15,,4.1(1),"In the R1 zone, 15.0 metres."',
      'lot.frontage.min,,,,,zone == \'R2\' && corner,,9 + 3,4.1(2),"In the R2 zone, 12.0 metres for a corner lot."',
      'lot.frontage.min,,,,,zone == \'R2\',9,,4.1(3),"In the R2 zone, 9.0 metres."',
      'lot.setback.front.min,Minimum front yard setback,m,min,,,6,,4.2,"The front yard setback is 6.0 metres."',
    ].join('\n');
    const { ruleset, problems } = rulesetFromTable(csv, meta);
    expect(problems).toEqual([]);
    const rs = loadRuleset(ruleset);
    expect(resolve(rs, 'lot.frontage.min', { zone: 'R2', corner: true })).toMatchObject({ value: 12, citation: { clause: '4.1(2)', document: 'Example By-law' } });
    expect(resolve(rs, 'lot.frontage.min', { zone: 'R2', corner: false }).value).toBe(9);
    expect(resolve(rs, 'lot.setback.front.min').value).toBe(6);
    expect(ruleset.custom).toBe(true);
  });

  it('reports bad rows instead of guessing', () => {
    const csv = [
      'rule_id,title,unit,comparator,inputs,when,value,expr,clause,text',
      'a.b,A,m,min,x:decimal,,1,,1,t',
      'c.d,C,m,min,,,,,2,t',
      'e.f,E,m,min,,x > 1,1,,3,t',
      'e.f,,,,,,2,,3,t',
      ',orphan,m,min,,,1,,4,t',
    ].join('\n');
    const { problems } = rulesetFromTable(csv, meta);
    expect(problems.join('\n')).toMatch(/line 2: input 'x:decimal'/);
    expect(problems.join('\n')).toMatch(/line 3: no value or expr/);
    expect(problems.join('\n')).toMatch(/line 5: e.f has several rows/);
    expect(problems.join('\n')).toMatch(/line 6: no rule_id/);
    expect(rulesetFromTable('rule_id,title\n', meta).problems.join(' ')).toMatch(/missing column 'unit'/);
  });

  it('round-trips the Toronto residential and RA rulesets', () => {
    for (const file of ['rulesets/toronto-569-2013/residential-zones.json', 'rulesets/toronto-569-2013/apartment-zones.json']) {
      const src = readJson(file) as Ruleset;
      const { ruleset, problems } = rulesetFromTable(rulesetToTable(src), { ...meta, document: src.document });
      expect(problems).toEqual([]);
      // Options are not carried by tables, so supply the source's for rules that read them.
      const back = loadRuleset({ ...ruleset, options: src.options });
      for (const r of src.rules) {
        const b = back.rules.get(r.id)!.rule;
        expect(b.unit).toBe(r.unit);
        expect(b.comparator).toBe(r.comparator);
        expect((b.inputs ?? []).map((i) => [i.name, i.type, i.unit, i.enum])).toEqual((r.inputs ?? []).map((i) => [i.name, i.type, i.unit, i.enum]));
        expect(b.value).toBe(r.value);
        expect(b.expr).toBe(r.expr);
        expect((b.cases ?? []).map((c) => [c.when, c.value, c.expr, c.citation?.clause, c.citation?.text]))
          .toEqual((r.cases ?? []).map((c) => [c.when, c.value, c.expr, (c.citation ?? r.citation).clause, (c.citation ?? r.citation).text]));
      }
    }
  });
});
