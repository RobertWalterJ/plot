/** Regular rows (SPEC 7.3): one kind of home along a block face, at one standard width, with the odd width in the end lots. */
import { describe, expect, it } from 'vitest';
import { difference, polygon, polygonArea, pt, totalArea, intersection } from '../../src/geometry/index.ts';
import { defaultMix, migrateDoc } from '../../src/app/docmodel.ts';
import { designDefault } from '../../src/generators/lots/designDefaults.ts';
import { runLayout } from '../fabricChecks.ts';

/** An invented rectangle with two streets across it. */
const SITE = [pt(0, 0), pt(300, 0), pt(300, 260), pt(0, 260)];
const STREETS = [{ id: 'a', roadClass: 'minor-local', points: [pt(0, 40), pt(300, 40)], corner: 0 }, { id: 'b', roadClass: 'minor-local', points: [pt(0, 122), pt(300, 122)], corner: 0 }, { id: 'c', roadClass: 'minor-local', points: [pt(0, 204), pt(300, 204)], corner: 0 }];
const lay = (regular: boolean) => runLayout(SITE, STREETS as never, 'curvilinear', undefined, [], { regular, plan: 'off', walkways: false });

describe('regular rows', () => {
  const now = lay(true), before = lay(false), widths = (r: typeof now) => new Set(r.fab.lots.map((l) => l.frontage.toFixed(1))).size;

  it('gives most lots a standard width: the width of the kind plus whole steps', () => {
    const step = designDefault('design.lot.widthStep');
    // The widths the default kinds come to under the default lot rules (m).
    const own: Record<string, number> = { detached: 12, semi: 7.5, town: 6 };
    const standard = (r: typeof now) => r.fab.lots.filter((l) => { const k = (l.frontage - own[l.typology]!) / step; return Math.abs(k - Math.round(k)) * step < 0.02; }).length / r.fab.lots.length;
    expect(widths(now)).toBeLessThan(widths(before));
    expect(standard(now)).toBeGreaterThan(0.7);
    expect(standard(now)).toBeGreaterThan(standard(before) + 0.1);
  });

  it('keeps every lot legal and tiles the site', () => {
    expect(now.fab.metrics.relief).toBe(0);
    const parts = [...now.roads.row, ...now.fab.lots.map((l) => l.polygon), ...now.fab.remnants.map((r) => r.polygon)], site = polygon(SITE);
    expect(Math.abs(totalArea(parts) - polygonArea(site))).toBeLessThan(1e-2);
    expect(totalArea(difference([site], parts))).toBeLessThan(1e-2);
    expect(totalArea(intersection(now.roads.row, now.fab.lots.map((l) => l.polygon)))).toBeLessThan(1e-2);
  });

  it('is on for a new project and off for one saved without it', () => {
    expect(defaultMix().regular).toBe(true);
    const { regular: _r, ...old } = defaultMix();
    expect(migrateDoc({ lotMix: old } as never).lotMix.regular).toBeUndefined();
    expect(migrateDoc({ lotMix: { ...old, regular: true } } as never).lotMix.regular).toBe(true);
  });
});
