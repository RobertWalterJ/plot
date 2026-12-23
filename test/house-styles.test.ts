/** House styles (SPEC section 8): each sets lots that take real houses, and back-to-back homes match the measured size. */
import { describe, expect, it } from 'vitest';
import { freshDoc } from '../src/app/docmodel.ts';
import { applyHouseStyle, houseStyleOf } from '../src/app/pattern.ts';
import { housesOf } from '../src/principles/houses.ts';
import { HOUSE_STYLES } from '../src/principles/presets.ts';
import { townhouseParams } from '../src/principles/townhouseBlock.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

describe('house styles', () => {
  it('set widths, depths and lanes, say where they come from, and can be told apart', () => {
    let doc = freshDoc();
    expect(houseStyleOf(doc)).toBeNull();
    for (const s of HOUSE_STYLES) {
      expect(s.source.length).toBeGreaterThan(40);
      const before = doc.lotMix.typologies.map((t) => t.share);
      doc = { ...doc, ...applyHouseStyle(doc, s) };
      expect(houseStyleOf(doc)).toBe(s.id);
      expect(doc.principles.lanes.on).toBe(s.lanes);
      if (!s.mix) expect(doc.lotMix.typologies.map((t) => t.share)).toEqual(before);
    }
    // A change by hand is the person's own, and no longer the style.
    const t = doc.lotMix.typologies;
    expect(houseStyleOf({ ...doc, lotMix: { ...doc.lotMix, typologies: [{ ...t[0]!, targetFrontage: 12 }, ...t.slice(1)] } })).toBeNull();
  });

  it.each(HOUSE_STYLES.map((s) => [s.id]))('%s fills a site with lots that take a house', (id) => {
    const l = MEASUREMENT_SITES.find((s) => s.key === (id === 'lane' ? 'g10' : 'h10'))!.make({ houses: id });
    const plan = housesOf(l.fab.lots), n = l.fab.lots.length;
    expect(n).toBeGreaterThan(100);
    expect(l.fab.validity).toEqual([]);
    expect(plan.houses.length / n).toBeGreaterThan(0.97);
    expect(l.fab.lanes.length > 0).toBe(id === 'lane');
  }, 60_000);

  it('back-to-back homes are the size of the plans measured', () => {
    const p = townhouseParams();
    expect(p['width.backToBackTownhouse']).toBeCloseTo(6.4, 9);
    expect(p['depth.backToBackTownhouse'] / 2).toBeCloseTo(8.8, 9);
  });
});
