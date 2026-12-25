import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolve } from '../../src/rules/index.ts';
import { SHOP_KIND_RULES, SHOP_KINDS, shopKinds } from '../../src/yield/index.ts';

const FT2 = 0.09290304, of = (r: ReturnType<typeof shopKinds>, id: string) => r.rows.find((x) => x.kind.id === id)!;

describe('shops by kind of business', () => {
  it('repeats the Meaford study\'s own supermarket example, before existing stores', () => {
    // 32,450 people x 3.5 sq ft x 65% / 80% = 92,280 sq ft; the study rounds to 92,300. The highest rate Plot holds is 3.6.
    const r = of(shopKinds({ people: 32_450, share: 0.65, trade: 0.2 }), 'supermarket');
    expect(Math.round(((r.floor![1] / FT2) * (3.5 / 3.6)) / 100) * 100).toBe(92_300);
  });
  it('holds each study\'s rates as they add up in the study', () => {
    const total = (study: string) => [...SHOP_KIND_RULES.rules].filter(([id]) => id.endsWith(`.rate.${study}`)).reduce((s, [id]) => s + resolve(SHOP_KIND_RULES, id).value, 0);
    expect(total('arnprior')).toBeCloseTo(38.5, 6);
    expect(total('meaford')).toBeCloseTo(35.4, 6);
    expect(total('mississauga')).toBeCloseTo(17, 6);
  });
  it('takes the lowest and highest planning rate, and the middle share', () => {
    const food = SHOP_KINDS.find((k) => k.id === 'convenience')!;
    expect(food.each.map((v) => v / FT2).map((v) => Math.round(v * 10) / 10)).toEqual([0.8, 2]);
    // Shares 30, 55, 65, 65, 75, 75, 80, 80, 80%; from outside 10, 15, 15, 15, 20, 25, 40, 50, 55%.
    expect([food.share, food.trade]).toEqual([0.75, 0.2]);
  });
  it('keeps floor measured in towns apart: shown, never used to size', () => {
    const food = SHOP_KINDS.find((k) => k.id === 'supermarket')!;
    expect(food.rates).toEqual({ low: 3, middle: 3.5, high: 3.6, places: 11 });
    expect(food.measured).toEqual({ low: 3.3, middle: 4.1, high: 5.1, places: 9 });
    expect(food.each[1] / FT2).toBeCloseTo(3.6);
  });
  it('calls no rate a rule, and leaves out the two station areas that draw a whole region', () => {
    const rows = [...SHOP_KIND_RULES.rules].filter(([id]) => /\.(rate|measured)\./.test(id));
    expect(rows.length).toBeGreaterThan(300);
    expect(rows.every(([, r]) => /^Example/.test(r.rule.notes ?? ''))).toBe(true);
    const out = readFileSync('docs/data/shop-floor-per-person.csv', 'utf8').split('\n').filter((l) => /Fairway|Sportsworld|^(Collingwood|Peterborough),measured/.test(l));
    expect([out.length, out.every((l) => /,"?no: /.test(l))]).toEqual([36, true]);
  });
  it('agrees with the general table in docs/data', () => {
    const lines = readFileSync('docs/data/shop-floor-per-person.csv', 'utf8').trim().split('\n').filter((l) => l.endsWith(',yes'));
    // The place is whatever stands before the basis; the rate is the first number after the kind.
    const said = lines.map((l) => { const m = /^(?:"([^"]*)"|([^,]*)),(planning rate|measured),\d+,(?:"[^"]*"|[^,]*),([\d.]+)/.exec(l)!; return `${m[1] ?? m[2]} ${m[3]} ${Number(m[4])}`; });
    const held = [...SHOP_KIND_RULES.rules].filter(([id]) => /\.(rate|measured)\./.test(id)).map(([id, r]) => `${/\(sq ft\), (.*)$/.exec(r.rule.title)![1]} ${id.includes('.rate.') ? 'planning rate' : 'measured'} ${resolve(SHOP_KIND_RULES, id).value}`);
    expect(said.sort()).toEqual(held.sort());
  });
  it('counts every kind at the share the person enters', () => {
    expect(of(shopKinds({ people: 1000, share: 0.5 }), 'car').floor![0]).toBeCloseTo(1000 * 0.5 * FT2 * 0.5);
  });
  it('counts no trade from outside until the person enters it', () => {
    const a = of(shopKinds({ people: 1000, share: 0.5 }), 'restaurant').floor!, b = of(shopKinds({ people: 1000, share: 0.5, trade: 0.5 }), 'restaurant').floor!;
    expect(a[0]).toBeCloseTo(1000 * 3 * FT2 * 0.5);
    expect(b[0]).toBeCloseTo(2 * a[0]);
  });
  it('says supported only where the low estimate holds a typical store', () => {
    const at = (people: number) => of(shopKinds({ people, share: 0.5 }), 'personal');
    // 1.5 sq ft x 50% = 0.75 sq ft a person: 1,434 people for a salon of 1,075 sq ft. The high rate, 2.5, holds one from 860 people.
    expect(at(1440).level).toBe('supported');
    expect(at(1440).shops).toEqual([1, 1]);
    expect(at(1430).level).toBe('possible');
    expect(at(500).level).toBe('few');
    expect(at(500).shops).toBeNull();
  });
  it('gives floor and no judgement where no typical store size was found', () => {
    const r = of(shopKinds({ people: 5000, spaces: [900] }), 'general');
    expect([r.level, r.shops, r.fits]).toEqual(['size-not-found', null, null]);
    expect(r.floor![0]).toBeGreaterThan(0);
  });
  it('sizes everyday shops from Ontario stores only', () => {
    expect(SHOP_KINDS.filter((k) => k.everyday && !k.store)).toEqual([]);
    expect([...SHOP_KIND_RULES.rules.values()].filter((r) => /United States|Virginia/.test(r.rule.citation.document))).toEqual([]);
  });
  it('checks the largest single shop space, not the total', () => {
    // The smaller sort of food shop is 1,500 sq ft, 139 m2.
    const small = Array.from({ length: 10 }, () => 120), at = (spaces: number[]) => of(shopKinds({ people: 5000, spaces }), 'convenience').fits;
    expect(at(small)).toBe(false);
    expect(at([...small, 250])).toBe(true);
    expect(at([])).toBeNull();
  });
});
