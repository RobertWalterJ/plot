/** An apartment block in a plan: its height, its garage and its fire route reach the card, the checks and the site plan sheet. The site is synthetic. */
import { describe, expect, it } from 'vitest';
import { blockSitePlan } from '../../src/app/blockSitePlan.ts';
import { buildSitePlanSheet } from '../../src/drafting/sitePlanSheet.ts';
import { computeFabric } from '../../src/app/subdivide.ts';
import type { BriefItem } from '../../src/app/brief.ts';
import { fabricRequest } from '../fabricChecks.ts';
import { layBrief } from '../layBrief.ts';

const item: BriefItem = { id: 'apt', use: 'apartment', count: 1, area: 11000, homes: 250 };
describe('an apartment block in a plan', () => {
  const { doc, roads } = layBrief('hierarchy', [item]);
  const again = (more: Partial<(typeof doc.planned)[number]>, planting: string | null = null) => computeFabric(fabricRequest({ ...doc, principles: { ...doc.principles, planting }, planned: doc.planned.map((p) => ({ ...p, ...more })) }, roads));
  const of = (f: ReturnType<typeof again>) => f.placed!.find((x) => x.use === 'apartment')!;

  it('goes underground on request, with the ramp, spaces and slope on the site plan sheet', () => {
    const b = of(again({ parking: { level: 'underground' } })), { info } = buildSitePlanSheet(blockSitePlan(b, [])), row = (i: string) => info.statistics.find((r) => r.item === i);
    expect(b.flats!.garage).toBeDefined();
    expect(row('Underground parking')).toMatchObject({ required: String(b.flats!.garage!.spaces), provided: String(b.flats!.garage!.capacity) });
    expect(row('Garage ramp slopes, from the top')?.provided).toMatch(/^7, 15, 7$/);
    expect(row('Surface parking')).toMatchObject({ required: String(b.flats!.surfaceNeeded), provided: String(b.flats!.stalls.length) });
    expect(row('Dwelling units')?.provided).toBe(String(Math.min(250, b.flats!.homes)));
    const input = blockSitePlan(b, []), text = input.buildings!.map((x) => x.label!.join(' '));
    for (const t of text) expect(t).toMatch(/^BUILDING [A-Z] PROPOSED \d+-STOREY APARTMENT BUILDING \d+\.\d m HIGH, \d+ UNITS FOOTPRINT \d+ m/);
    expect(text.reduce((s, t) => s + Number(/(\d+) UNITS/.exec(t)![1]), 0)).toBe(b.flats!.homes);
    expect(row('Storeys')?.provided).toBe(String(b.flats!.storeys));
    expect(of(again({ parking: { level: 'surface' } })).flats!.garage).toBeUndefined();
  }, 240_000); // As long as the others here. 30 s as the site is drawn before 2026-12-30, and 44 to 64 with it turned; now 59 however it is drawn.

  it('keeps to the zones of the municipality chosen, and fails a height by-law only on the storeys the person asked for', () => {
    const own = again({}, 'vaughan'), low = of(own).flats!;
    expect(low.zones).toEqual(['RM1', 'RM2', 'RM3']);
    expect(own.violations.filter((v) => v.ruleId === 'apartment.height.max')).toEqual([]);
    const f = again({ building: { zone: 'RM1', storeys: 5 } }, 'vaughan');
    expect(of(f).flats!.storeys).toBe(5);
    expect(f.violations.find((v) => v.ruleId === 'apartment.height.max')).toMatchObject({ required: 11, provided: 15 });
  }, 240_000);

  it('holds a building over three storeys to the Building Code for its fire route', () => {
    for (const town of ['vaughan', 'hamilton']) expect(of(again({}, town)).services!.checks.find((c) => c.item === 'fire'), town).toMatchObject({ basis: 'code', status: 'meets' });
  }, 240_000);

  it('gives every town its own amenity rate, draws the rooms beside a terrace or the ground, and says where no rate was found', () => {
    for (const town of ['toronto', 'hamilton', 'clarington', 'vaughan', 'grand-valley']) {
      const b = of(again({}, town)), a = b.flats!.amenity!;
      expect(a.need.state, town).toBe(town === 'grand-valley' ? 'not-found' : 'asked');
      if (town === 'grand-valley') { expect(a.checks.find((c) => c.item === 'rate')).toMatchObject({ level: 'ask' }); expect(a.need.aim.indoor).toBe(0); continue; }
      expect(a.made!.indoor, town).toBeGreaterThan(0);
      for (const t of a.terraces) expect(t.level).toBeGreaterThan(1);
    }
  }, 240_000);

  it('takes the person\u2019s own rates and a building of its own, on the card and the sheet', () => {
    const b = of(again({ building: { amenity: { place: 'building', indoor: 1.5, outdoor: 3 } } }, 'grand-valley')), a = b.flats!.amenity!;
    expect(a.need.aim.indoor).toBeCloseTo(1.5 * b.flats!.homes);
    expect(a.building).not.toBeNull();
    expect(a.checks.find((c) => c.item === 'set-indoor')).toMatchObject({ level: 'fine', basis: 'set' });
    const { info } = buildSitePlanSheet(blockSitePlan(b, [])), row = info.statistics.find((r) => r.item === 'Indoor amenity space')!;
    expect(row.clause).toBe('entered rate');
    expect(blockSitePlan(b, []).buildings!.some((x) => x.label![0] === 'AMENITY BUILDING')).toBe(true);
  }, 120_000);
});
