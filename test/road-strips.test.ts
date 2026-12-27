/** Land beside a street that is too small for a block is reported, not dropped. */
import { expect, it } from 'vitest';
import { polygon, polygonArea, rect, totalArea } from '../src/geometry/index.ts';
import { bindingFor, freshDoc, makeRoot } from '../src/app/docmodel.ts';
import { DEFAULTS } from '../src/app/defaults.ts';
import { computeRoads } from '../src/app/subdivide.ts';

const site = rect(0, 0, 60, 200).outer;
const roadsAt = (y: number) => {
  const doc = { ...freshDoc(), boundary: site, engineeringId: 'toronto-dips/local-streets', zones: makeRoot(site, 'subdivision') };
  return computeRoads({ site: polygon(site), streets: [{ id: 's', roadClass: 'minor-local', points: [{ x: 0, y }, { x: 60, y }] }], binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
};

it('says how much land beside the streets is in no block', () => {
  // The right-of-way is 16.5 m, so a street 9.25 m from the edge leaves a strip 1 m wide and 60 m long.
  const r = roadsAt(9.25), left = r.remnants.filter((p) => polygonArea(p) > 1);
  expect(totalArea(left)).toBeCloseTo(60, 0);
  expect(r.notes.join(' ')).toMatch(/1 narrow piece of land beside the streets, 60 m² together, is too small/);
});
it('says nothing where the street meets the edge', () => expect(roadsAt(8.25).notes.join(' ')).not.toMatch(/narrow piece/));
