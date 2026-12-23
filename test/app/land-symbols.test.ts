import { describe, expect, it } from 'vitest';
import { LAND_LABELS, landFill } from '../../src/app/drawSub.ts';
import { colours } from '../../src/app/theme.ts';
import type { LandUse } from '../../src/generators/lots/index.ts';
import { LAND_USE_COLOURS } from '../../src/geo/symbology.ts';

describe('land use symbols', () => {
  const C = colours(), uses = Object.keys(LAND_LABELS) as LandUse[];
  it('gives a map export the same name and colour for a use as the plan', () => {
    expect(Object.keys(LAND_USE_COLOURS).sort()).toEqual([...uses].sort());
    for (const u of uses) expect([u, LAND_USE_COLOURS[u]!.label, LAND_USE_COLOURS[u]!.fill]).toEqual([u, LAND_LABELS[u], landFill(C, u)]);
  });
  it('follows land use plans: shops rose not blue, natural land apart from parks, each townhouse form its own shade', () => {
    const channels = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
    const [r, , b] = channels(landFill(C, 'commercial')), [r2, , b2] = channels(landFill(C, 'school'));
    expect(r).toBeGreaterThan(b);
    expect(b2).toBeGreaterThan(r2);
    const apart = ['park', 'conservation', 'commercial', 'mixed_use', 'apartment', 'stacked_townhouse', 'back_to_back_townhouse', 'condo_townhouse', 'school', 'stormwater'] as LandUse[];
    expect(new Set(apart.map((u) => landFill(C, u))).size).toBe(apart.length);
  });
});
