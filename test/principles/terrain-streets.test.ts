/** SPEC Phase 16 acceptance: the ground read before the streets. All ground here is synthetic. */
import { describe, expect, it } from 'vitest';
import { layoutStreets, type Layout } from '../fabricChecks.ts';
import { bounds, pt, type Pt } from '../../src/geometry/index.ts';
import { cellX, cellY, makeGrid } from '../../src/terrain/index.ts';
import { siteRead, streetGround, streetsOnGround } from '../../src/app/siteGround.ts';
import { gradingRules } from '../../src/app/gradeRun.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import { curvedStreets, blocksOnStreets } from '../../src/app/pattern.ts';
import { findPattern, type SlopeChoice } from '../../src/principles/presets.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE } from '../../src/app/sample.ts';

const SITE: Pt[] = [pt(0, 0), pt(380, 0), pt(380, 300), pt(0, 300)];
const ACCESS = [{ id: 'a1', at: pt(0, 150), externalClass: 'collector', movement: 'full' }, { id: 'a2', at: pt(190, 0), externalClass: 'collector', movement: 'full' }] as never;
const CLASSES = ['major-local', 'minor-local'];
/** Limits from a real standard, City of Waterloo Table V4-1: 5%. */
const RULES = gradingRules(['waterloo-engineering/road-grades']);
const ground = (site: Pt[], f: (x: number, y: number) => number) => {
  const b = bounds(site), g = makeGrid({ minX: b.minX - 20, minY: b.minY - 20, maxX: b.maxX + 20, maxY: b.maxY + 20 }, 2);
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) g.z[j * g.nx + i] = f(cellX(g, i), cellY(g, j));
  return { grid: g };
};
/** A rise of 8 m on the east side of gently falling land. */
const RISE = ground(SITE, (x, y) => 100 + 0.01 * x + 8 * Math.exp(-(((x - 342) ** 2 + (y - 150) ** 2) / 50 ** 2)));
const lay = (site: readonly Pt[], access: never, t?: typeof RISE, style: 'hierarchy' | 'grid' = 'hierarchy') =>
  layoutStreets([...site], 'propose', 'curvilinear', style, access, t ? { levels: streetGround(t, [...site], RULES, CLASSES)! } : {});
const lines = (l: Pick<Layout, 'doc'>) => l.doc.streets.map((s) => ({ points: s.points, roadClass: s.roadClass }));

describe('streets on sloping ground (SPEC Phase 16)', () => {
  it('keeps every street within the ruleset grade where the layout without the ground broke it', () => {
    const plain = lay(SITE, ACCESS), led = lay(SITE, ACCESS, RISE);
    const was = streetsOnGround(RISE, plain.doc.streets, RULES), now = streetsOnGround(RISE, led.doc.streets, RULES);
    expect(was.steep).toBeGreaterThan(100);
    expect(was.max).toBeGreaterThan(0.05);
    expect(now.max).toBeLessThanOrEqual(0.05);
    expect(led.notes.join(' ')).toMatch(/laid out to suit the slope/);
  }, 30_000);

  it('changes nothing on ground its streets already suit', () => {
    const gentle = ground(SITE, (x, y) => 100 + 0.02 * x + 0.01 * y);
    for (const style of ['hierarchy', 'grid'] as const) expect(lines(lay(SITE, ACCESS, gentle, style))).toEqual(lines(lay(SITE, ACCESS, undefined, style)));
  }, 30_000);

  it('gives up frontage for the slope only as far as the person chose, and says what it would cost', () => {
    // 6.5% over the whole site: a little past the limit everywhere, which grading can take up.
    const slope = ground(SAMPLE_SUBURB_SITE, (x) => 100 + 0.065 * x), preset = findPattern('curvilinear')!, d = freshDoc();
    const run = (choice: SlopeChoice) => curvedStreets({
      ...d, boundary: SAMPLE_SUBURB_SITE, accessPoints: SAMPLE_SUBURB_ACCESS as never, principles: { ...d.principles, layout: { ...d.principles.layout, style: 'hierarchy', slope: choice } },
      levels: streetGround(slope, SAMPLE_SUBURB_SITE, RULES, CLASSES)!,
    }, preset, loadCombined(['toronto-dips/local-streets']), CLASSES);
    const lots = run('lots'), land = run('land');
    const steep = (r: typeof lots) => streetsOnGround(slope, r.streets, RULES).steep;
    expect(lots.notes.join(' ')).toMatch(/grading would have to cut or fill there\. Streets laid out to follow the land would have/);
    expect(steep(land)).toBeLessThan(0.6 * steep(lots));
    expect(land.notes.join(' ')).toMatch(/less good lot frontage/);
  }, 60_000);

  it('puts a pond at the low point, and one the person places where they say', () => {
    const t = ground(SITE, (x, y) => 100 + 0.02 * (380 - x) + 0.015 * y), low = siteRead(t, SITE)!.low.at;
    expect(Math.hypot(low.x - 380, low.y)).toBeLessThan(4);
    const l = lay(SITE, ACCESS), levels = streetGround(t, SITE, RULES, CLASSES)!;
    const ask = (at?: Pt) => blocksOnStreets({ ...l.doc, brief: [{ id: 'b', use: 'stormwater', count: 1, area: 3000, ...(at ? { at } : {}) }], levels }, loadCombined(['toronto-dips/local-streets'])).planned[0]!;
    const near = (p: { ring: readonly Pt[] }, q: Pt) => Math.min(...p.ring.map((r) => Math.hypot(r.x - q.x, r.y - q.y)));
    const pond = ask();
    // As near the corner as a street reaches: on the low edge, within a metre of the lowest ground.
    expect(near(pond, low)).toBeLessThan(35);
    expect(Math.min(...pond.ring.map((q) => 0.02 * (380 - q.x) + 0.015 * q.y))).toBeLessThan(1);
    expect(near(ask(pt(40, 260)), pt(40, 260))).toBeLessThan(near(pond, pt(40, 260)));
  }, 30_000);
});
