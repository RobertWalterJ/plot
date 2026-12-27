/** The settings shown behind a plan's numbers. */
import { expect, it } from 'vitest';
import { planSettings } from '../../src/app/planSettings.ts';
import type { Doc } from '../../src/app/docmodel.ts';
import { rect } from '../../src/geometry/index.ts';
import { layoutStreets } from '../fabricChecks.ts';

it('names the rules, mix, layout and what the person fixed', () => {
  const doc = layoutStreets(rect(0, 0, 200, 200).outer, [], 'curvilinear', 'grid').doc as unknown as Doc, say = (d: Doc) => Object.fromEntries(planSettings(d).map((s) => [s.label, s.value]));
  const a = say(doc);
  expect(a['Rules']).toMatch(/\(\d+ rules?\)/);
  expect(a['Housing mix']).toMatch(/%.*shares of/);
  expect(a['Street layout']).toBe('Grid');
  const b = say({ ...doc, edges: [{ at: 0, use: 'face' }] as unknown as NonNullable<Doc['edges']>, streets: [{ ...(doc.streets[0] ?? { id: 's', points: [], roadClass: 'minor-local' }), keep: true }] as Doc['streets'] });
  expect(b['Sides of the site']).toMatch(/face it/);
  expect(b['Fixed by you']).toMatch(/^1 streets?, 0 blocks/);
});
