import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolve } from '../../src/rules/index.ts';
import { SHOP_KIND_RULES, SHOP_KINDS, shopKinds } from '../../src/yield/index.ts';

const FT2 = 0.09290304, of = (r: ReturnType<typeof shopKinds>, id: string) => r.rows.find((x) => x.kind.id === id)!;

describe('shops by kind of business', () => {
  it('repeats the Meaford study\'s own supermarket example, before existing stores', () => {
    // 32,450 people x 3.5 sq ft x 65% / 80% = 92,280 sq ft; the study rounds to 92,300.
    const r = of(shopKinds({ people: 32_450, share: 0.65, trade: 0.2 }), 'supermarket');
    expect(Math.round(r.floor![1] / FT2 / 100) * 100).toBe(92_300);
  });
  it('holds each study\'s rates as they add up in the study', () => {
    const total = (study: string) => [...SHOP_KIND_RULES.rules].filter(([id]) => id.endsWith(`.rate.${study}`)).reduce((s, [id]) => s + resolve(SHOP_KIND_RULES, id).value, 0);
    expect(total('arnprior')).toBeCloseTo(38.5, 6);
    expect(total('meaford')).toBeCloseTo(35.4, 6);
    expect(total('mississauga')).toBeCloseTo(17, 6);
  });
  it('takes the lowest and highest rate, and the middle share', () => {
    const food = SHOP_KINDS.find((k) => k.id === 'convenience')!;
    expect(food.each.map((v) => v / FT2).map((v) => Math.round(v * 10) / 10)).toEqual([0.8, 1.5]);
    // Local shares 65, 65, 75 and 55%; sales from outside 40, 15, 55 and 15%.
    expect([food.share, food.trade]).toEqual([0.65, 0.275]);
  });
  it('agrees with the general table in docs/data', () => {
    const lines = readFileSync('docs/data/shop-floor-per-person.csv', 'utf8').trim().split('\n').filter((l) => l.includes(',planning rate,'));
    const held = [...SHOP_KIND_RULES.rules].filter(([id]) => id.includes('.rate.')).map(([id, r]) => `${r.rule.citation.url} ${resolve(SHOP_KIND_RULES, id).value}`).sort();
    // The rate is the first number after the kind; the link is the only address on the line.
    expect(lines.map((l) => `${/https:[^,]*/.exec(l)![0]} ${Number(/,planning rate,\d+,(?:"[^"]*"|[^,]*),([\d.]+)/.exec(l)![1])}`).sort()).toEqual(held);
  });
  it('leaves a kind blank where no share was found, and counts it at the share the person enters', () => {
    expect(of(shopKinds({ people: 1000 }), 'car').floor).toBeNull();
    expect(of(shopKinds({ people: 1000, share: 0.5 }), 'car').floor![0]).toBeCloseTo(1000 * 0.6 * FT2 * 0.5);
  });
  it('counts no trade from outside until the person enters it', () => {
    const a = of(shopKinds({ people: 1000, share: 0.5 }), 'restaurant').floor!, b = of(shopKinds({ people: 1000, share: 0.5, trade: 0.5 }), 'restaurant').floor!;
    expect(a[0]).toBeCloseTo(1000 * 3 * FT2 * 0.5);
    expect(b[0]).toBeCloseTo(2 * a[0]);
  });
  it('says supported only where the low estimate holds a typical store', () => {
    const at = (people: number) => of(shopKinds({ people, share: 0.5 }), 'personal');
    // 1.5 sq ft x 50% = 0.75 sq ft a person: 2,667 people for the smaller store of 2,000 sq ft.
    expect(at(2670).level).toBe('supported');
    expect(at(2670).shops).toEqual([1, 1]);
    expect(at(2660).level).toBe('possible');
    expect(at(500).level).toBe('few');
    expect(at(500).shops).toBeNull();
  });
  it('gives floor and no judgement where no typical store size was found', () => {
    const r = of(shopKinds({ people: 5000, spaces: [900] }), 'health');
    expect([r.level, r.shops, r.fits]).toEqual(['size-not-found', null, null]);
    expect(r.floor![0]).toBeGreaterThan(0);
  });
  it('marks store sizes from the United States', () => expect(SHOP_KINDS.filter((k) => k.us).map((k) => k.id)).toEqual(['restaurant', 'personal', 'pharmacy']));
  it('checks the largest single shop space, not the total', () => {
    const small = Array.from({ length: 10 }, () => 150), at = (spaces: number[]) => of(shopKinds({ people: 5000, spaces }), 'convenience').fits;
    expect(at(small)).toBe(false);
    expect(at([...small, 250])).toBe(true);
    expect(at([])).toBeNull();
  });
});
