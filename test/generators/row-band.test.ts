/** The housing mix of a row is read half way along it, where its lots are, from whichever end the row is drawn (SPEC 26.15). */
import { describe, expect, it } from 'vitest';
import { polygon, pt, type Pt } from '../../src/geometry/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { readJson } from '../helpers.ts';

const rules = combineRulesets(loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')), loadRuleset(readJson('rulesets/example/road-classes.json')));
const mix: Typology[] = [{ id: 'detached', kind: 'detached', zone: 'RD', share: 50 }, { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 50 }];
const box = (x0: number, y0: number, x1: number, y1: number, to: (p: Pt) => Pt) => { const r = [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)].map(to), flip = to(pt(1, 0)).x < 0; return polygon(flip ? r.reverse() : r); };
/** One row of lots 120 m long and 32 m deep on a street, with `at` in the ground's own numbers as it is mirrored. */
const row = (mirror: boolean, detachedAt: (p: Pt) => boolean) => {
  const to = (p: Pt) => (mirror ? pt(-p.x, p.y) : p);
  const r = generateLots({ blocks: [box(0, 0, 120, 32, to)], row: [box(-20, -20, 140, 0, to)], typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 40, regular: true,
    bands: { of: (p) => (detachedAt(to(p)) ? 0 : 1), mixes: [{ detached: 100, semi: 0 }, { detached: 0, semi: 100 }] } });
  expect(r.lots.length).toBeGreaterThan(5);
  return r.lots.map((l) => l.kind);
};

describe('the mix a row takes', () => {
  for (const mirror of [false, true]) {
    it(`is that of the land half way along it, not of its far end${mirror ? ', mirrored' : ''}`, () => expect(new Set(row(mirror, (p) => p.x < 100))).toEqual(new Set(['detached'])));
    it(`is that of the land its lots stand on, not of the street line in front${mirror ? ', mirrored' : ''}`, () => expect(new Set(row(mirror, (p) => p.y > 5))).toEqual(new Set(['detached'])));
  }
});
