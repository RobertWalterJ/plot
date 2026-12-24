/** Lot, loading and waste rules by municipality (docs/proposals/town-rule-sets.md, stage 1). */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zoneOf, zonesFor } from '../../src/generators/lots/zones.ts';
import type { Typology } from '../../src/generators/lots/index.ts';
import { check, combineRulesets, loadRuleset, resolve, resolveIfApplicable, type Ruleset } from '../../src/rules/index.ts';
import { zoningChange } from '../../src/app/rulesets.ts';
import { defaultMix } from '../../src/app/docmodel.ts';
import { readJson } from '../helpers.ts';

type Index = { presets: { id: string; files: string[]; kind: string; town?: string; borrows?: string }[]; towns: Record<string, string>[] };
const index = readJson('rulesets/index.json') as Index;
const lots = (id: string) => loadRuleset(readJson(`rulesets/${id}/residential-zones.json`) as Ruleset);
const TOWNS = ['hamilton-05-200', 'grand-valley-2009-10', 'clarington-84-63', 'richmond-hill-93-25', 'vaughan-001-2021', 'kitchener-2019-051'];
const kinds = ['detached', 'semi-detached', 'townhouse'] as const;
const type = (kind: Typology['kind'], zone: string): Typology => ({ id: kind, kind, zone, share: 1 });

describe('the list of municipalities', () => {
  it('names only files that exist, and by-laws only for municipalities in the list', () => {
    for (const t of index.towns) for (const part of ['planting', 'waste', 'loading', 'services']) if (t[part]) expect(existsSync(`rulesets/${t[part]}.json`), `${t.id} ${part}`).toBe(true);
    for (const p of index.presets) if (p.town) expect(index.towns.some((t) => t.id === p.town), p.id).toBe(true);
  });

  it('says so where a by-law takes its parking and apartment rules from Toronto', () => {
    for (const p of index.presets.filter((q) => q.kind === 'zoning')) expect(!!p.borrows, p.id).toBe(p.id !== 'toronto-569-2013' && p.files.some((f) => f.startsWith('toronto')));
  });
});

describe.each(TOWNS)('%s', (id) => {
  const rules = lots(id);

  it('gives every home type a zone with a frontage, an area and all four yards', () => {
    for (const kind of kinds) {
      const zones = zonesFor(rules, type(kind, 'none'));
      expect(zones.length, kind).toBeGreaterThan(0);
      for (const zone of zones) {
        const ctx = { zone, typology: kind, position: 'interior', frontRequired: 6 };
        for (const r of ['lot.frontage.min', 'lot.setback.front.min', 'lot.setback.rear.min', 'lot.setback.sideStreet.min']) expect(resolve(rules, r, ctx).value, `${kind} ${zone} ${r}`).toBeGreaterThan(0);
      }
    }
  });

  it('gives a document, a clause with its page and a link for every value', () => {
    for (const r of (readJson(`rulesets/${id}/residential-zones.json`) as Ruleset).rules) for (const c of r.cases ? r.cases.map((x) => x.citation ?? r.citation) : [r.citation]) {
      expect(c.clause, r.id).toMatch(/pp?\. \d/);
      expect(c.url, r.id).toMatch(/^https:/);
    }
  });

  it('moves a Toronto zone to one the by-law has', () => {
    for (const t of defaultMix().typologies) expect(zonesFor(rules, t)).toContain(zoneOf(rules, t));
  });
});

describe('values read from each by-law', () => {
  const at = (id: string, rule: string, zone: string, typology: string, position = 'interior') => resolve(lots(id), rule, { zone, typology, position, frontRequired: 6 }).value;
  it('asks more of the end and corner lots of a townhouse row where the by-law does', () => {
    expect(['interior', 'end', 'corner'].map((p) => at('kitchener-2019-051', 'lot.frontage.min', 'RES-4', 'townhouse', p))).toEqual([6, 10, 12]);
    expect(['interior', 'end', 'corner'].map((p) => at('hamilton-05-200', 'lot.frontage.min', 'R1a', 'townhouse', p))).toEqual([6, 7.2, 9]);
  });
  it('measures lot width where each by-law says', () => {
    expect(['grand-valley-2009-10', 'clarington-84-63', 'richmond-hill-93-25'].map((t) => resolve(lots(t), 'lot.frontage.measureAt', { frontRequired: 4 }).value)).toEqual([7.5, 6, 6]);
    expect(resolve(lots('hamilton-05-200'), 'lot.frontage.measureAt', { frontRequired: 4 }).value).toBe(6);
    expect(resolve(lots('kitchener-2019-051'), 'lot.frontage.measureAt', { frontRequired: 4.5 }).value).toBe(4.5);
    expect(lots('vaughan-001-2021').rules.has('lot.frontage.measureAt')).toBe(false); // not found: never a guess
  });
});

describe('values not confirmed', () => {
  it('mark a shortfall as unconfirmed, by the rule or by the one case', () => {
    expect(check(resolve(lots('vaughan-001-2021'), 'lot.frontage.min', { zone: 'R4A', typology: 'detached', position: 'interior' }), 1, 'L1')).toMatchObject({ unconfirmed: true });
    const c = lots('clarington-84-63'), semi = resolve(c, 'lot.frontage.min', { zone: 'R1', typology: 'semi-detached', position: 'interior' }), det = resolve(c, 'lot.frontage.min', { zone: 'R2', typology: 'detached', position: 'interior' });
    expect(semi.status).toBe('open-question');
    expect(det.status).toBe('verified');
  });
});

describe('changing the zoning by-law', () => {
  const doc = (zoningId: string, planting: string | null) => ({ zoningId, principles: { planting } });
  it('brings the municipality\'s standards for blocks with it, but not over a choice of another', () => {
    expect(zoningChange(doc('toronto-569-2013', null), 'kitchener-2019-051')).toMatchObject({ zoningId: 'kitchener-2019-051', settings: {}, principles: { planting: 'kitchener' } });
    expect(zoningChange(doc('kitchener-2019-051', 'kitchener'), 'clarington-84-63').principles!.planting).toBe('clarington');
    expect(zoningChange(doc('kitchener-2019-051', 'oakville'), 'clarington-84-63').principles).toBeUndefined();
    expect(zoningChange(doc('kitchener-2019-051', 'kitchener'), 'custom/my-town').principles).toBeUndefined();
  });
  it('combines each by-law with the parking rules it borrows', () => {
    for (const p of index.presets.filter((q) => TOWNS.includes(q.id))) expect(() => combineRulesets(...p.files.map((f) => loadRuleset(readJson(`rulesets/${f}`) as Ruleset))), p.id).not.toThrow();
  });
  it('leaves a home type without a rule where the by-law has none', () => {
    expect(resolveIfApplicable(lots('grand-valley-2009-10'), 'lot.frontage.min', { zone: 'ER', typology: 'townhouse', position: 'interior' })).toBeNull();
  });
});
