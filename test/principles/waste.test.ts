import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { difference, intersection, polygon, polygonArea, pt, rect, totalArea, type Polygon } from '../../src/geometry/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { apartmentBlock, apartmentParams } from '../../src/principles/apartmentBlock.ts';
import { landscapeParams, plantingRoom } from '../../src/principles/blockLandscape.ts';
import { shopsBlock, shopsParams } from '../../src/principles/shopsBlock.ts';
import { townhouseBlock, townhouseFaults, townhouseParams, type TownhouseForm, type TownhousePlan } from '../../src/principles/townhouseBlock.ts';
import { binsFor, wasteRules, type WasteRoom, garbageRoom } from '../../src/principles/waste.ts';
import { checkWaste, loadingNeeds, loadsToDraw, wasteViolations, type WasteQuery } from '../../src/principles/wasteChecks.ts';

// All blocks here are synthetic.
const book = (id: string) => loadRuleset(JSON.parse(readFileSync(new URL(`../../rulesets/${id}.json`, import.meta.url), 'utf8')));
const W = wasteRules(), P = townhouseParams(), S = shopsParams();
const make = (w: number, d: number, lean = 0, turn = 0, side = false) => {
  const r = (x: number, y: number) => pt(x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)), y1 = 10 + d;
  return { entries: [], block: polygon([r(0, 10), r(w, 10), r(w + lean, y1), r(0, y1)]), streets: [{ points: [r(-100, 0), r(w + 100, 0)], width: 20 }, ...(side ? [{ points: [r(-8.25, -80), r(-8.25, y1 + 80)], width: 16.5 }] : [])] };
};
const check = (room: WasteRoom, more: Partial<WasteQuery>) => checkWaste({ room, rules: W, use: 'townhouse', homes: room.homes.length + room.shared, doors: [], loading: [], needs: null, town: null, loadingRules: null, near: [], ...more });
const of = (w: ReturnType<typeof check>, item: string) => w.checks.find((c) => c.item === item);
const towns = (g: ReturnType<typeof make>, form: TownhouseForm, waste = true) => townhouseBlock({ ...g, form, params: P, ...(waste ? { waste: W } : {}) });
const arb = fc.record({ w: fc.double({ min: 60, max: 150, noNaN: true }), d: fc.double({ min: 40, max: 120, noNaN: true }), lean: fc.double({ min: -10, max: 10, noNaN: true }), turn: fc.double({ min: 0, max: 6.28, noNaN: true }), side: fc.boolean() });

describe('waste rules', () => {
  it('takes a town\'s own values first and says where each comes from', () => {
    const own = wasteRules(book('waste-collection/durham'));
    expect(own.value['route.width']).toBe(6.5);
    expect(own.source['route.width'].own).toBe(true);
    expect(own.source['shared.garbage'].own).toBe(false);
    expect(own.source['shared.garbage'].text).toContain('Peel');
  });

  it('counts shared bins as the guide does, with recycling in carts for a small group', () => {
    expect(binsFor(36, W)).toEqual({ garbage: 1, recycling: 0, carts: 6, lifted: 1 });
    expect(binsFor(100, W)).toEqual({ garbage: 3, recycling: 2, carts: 0, lifted: 5 });
    expect(binsFor(100, W, true).garbage).toBe(2);
    expect(binsFor(0, W).lifted).toBe(0);
  });
});

describe('a municipality\'s own waste rules', () => {
  it('keeps a value not confirmed out of the design and lists it instead', () => {
    const own = wasteRules(book('waste-collection/hamilton'));
    expect(Object.values(own.source).some((s) => s.own)).toBe(false);
    expect(own.value).toEqual(W.value);
    expect(own.pending.length).toBeGreaterThan(0);
    const plan = towns(make(100, 80), 'stackedTownhouse');
    const c = of(check(plan!.collection!, { rules: own }), 'pending')!;
    expect(c.status).toBe('note');
    expect(c.basis).toBe('draft');
  });

  it('reads the number of containers from Richmond Hill\'s table, and Plot\'s own count outside it', () => {
    const r = wasteRules(book('waste-collection/richmond-hill'));
    expect(binsFor(60, r).garbage).toBe(4);
    expect(binsFor(60, r, true).garbage).toBe(3);
    expect(binsFor(12, r)).toEqual(binsFor(12, { ...r, table: undefined }));
  });

  it('asks for Ottawa\'s storage area, which can fail a design', () => {
    const r = wasteRules(book('waste-collection/ottawa')), plan = towns(make(100, 80), 'stackedTownhouse')!.collection!;
    const room: WasteRoom = { ...plan, shared: 24, enclosures: [{ ...plan.enclosures[0]!, pad: rect(0, 0, 2, 3) }] };
    expect([4, 8, 24].map((n) => r.storage!(n)!.value)).toEqual([0, 5, 10]);
    const c = of(check(room, { rules: r, homes: 24 }), 'storageArea')!;
    expect(c.status).toBe('below');
    expect(c.violation).toMatchObject({ required: 10, provided: 6, unit: 'm2' });
    expect(c.source).toContain('2026-50');
  });

  it('measures the loading space from the street where the by-law sets a distance', () => {
    const plan = towns(make(100, 80), 'stackedTownhouse')!, streets = [{ points: [pt(-100, 0), pt(200, 0)], width: 20 }], at = (y: number) => of(check(plan.collection!, { use: 'apartment', loading: [rect(0, y, 4, y + 10)], loadingRules: book('loading/kitchener'), streets }), 'loadingStreet')!;
    expect(at(17).status).toBe('meets');
    expect(at(13).violation).toMatchObject({ required: 6, provided: 3 });
  });
});

describe('loading rules', () => {
  it('reads the number and size each by-law asks for', () => {
    const count = (id: string, q: Parameters<typeof loadingNeeds>[1]) => loadingNeeds(book(id), q)!.filter((n) => n.count).map((n) => `${n.count} ${n.type}`).join();
    expect(count('loading/toronto', { use: 'shops', floor: 12000, homes: 0 })).toBe('1 typeA,3 typeB');
    expect(count('loading/toronto', { use: 'homes', floor: 0, homes: 30 })).toBe('');
    expect(count('loading/toronto', { use: 'homes', floor: 0, homes: 400 })).toBe('1 typeC,1 typeG');
    expect(count('loading/markham', { use: 'shops', floor: 999, homes: 0 })).toBe('1 small');
    expect(count('loading/milton', { use: 'shops', floor: 281, homes: 0 })).toBe('1 space');
    expect(count('loading/clarington', { use: 'shops', floor: 300, homes: 0 })).toBe('1 small');
    expect(count('loading/clarington', { use: 'homes', floor: 0, homes: 91 })).toBe('2 space');
    expect(count('loading/oakville', { use: 'shops', floor: 5000, homes: 0 })).toBe('');
    expect(loadingNeeds(null, { use: 'shops', floor: 900, homes: 0 })).toBeNull();
    // Above the largest size the table covers there is no made-up number.
    expect(loadingNeeds(book('loading/toronto'), { use: 'shops', floor: 50000, homes: 0 })).toBeNull();
  });

  it('draws only what is in force: a draft never sets the layout or fails a block', () => {
    const plain = { length: 9, width: 3.5 }, draft = loadingNeeds(book('loading/brampton'), { use: 'shops', floor: 4000, homes: 0 });
    expect(draft!.every((n) => !n.law)).toBe(true);
    expect(loadsToDraw(draft, plain)).toBeUndefined();
    expect(loadsToDraw(loadingNeeds(book('loading/toronto'), { use: 'shops', floor: 100, homes: 0 }), plain)).toEqual([]);
    const lot = shopsBlock({ ...make(100, 90), floor: 1800, params: S, waste: { rules: W, homes: 0 } })!, w = check(lot.collection!, { use: 'shops', homes: 0, town: 'Brampton', needs: draft, loadingRules: book('loading/brampton'), loading: [] });
    expect(of(w, 'loading')!.status).toBe('note');
    expect(wasteViolations(w, { id: 'b', label: 'Shops' })).toEqual([]);
  });

  it('fails a block short of the by-law or too near homes, and only that', () => {
    const law = book('loading/markham'), needs = loadingNeeds(law, { use: 'shops', floor: 2400, homes: 0 }), lot = shopsBlock({ ...make(110, 90), floor: 2400, params: S, waste: { rules: W, homes: 0 } })!;
    const w = check(lot.collection!, { use: 'shops', homes: 0, town: 'Markham', needs, loadingRules: law, loading: [rect(0, 0, 9, 3.5)], near: [rect(19, 0, 30, 30)] }), v = wasteViolations(w, { id: 'b', label: 'Shops' });
    expect(v.map((x) => [x.ruleId, x.required, x.provided])).toEqual([['loading.count.large', 2, 1], ['loading.homes', 15, 10]]);
    expect(v.every((x) => x.citation.clause && x.geometryRef === 'b' && x.delta < 0)).toBe(true);
  });
});

describe('room for collection in a townhouse block', () => {
  it('accounts for the block once, and every home with its own door has storage and a set-out spot clear of everything else', () =>
    fc.assert(fc.property(arb, fc.constantFrom<TownhouseForm>('condoTownhouse', 'backToBackTownhouse', 'stackedTownhouse'), (a, form) => {
      const g = make(a.w, a.d, a.lean, a.turn, a.side), plan = towns(g, form);
      if (!plan) return;
      const f = townhouseFaults(g.block, plan), c = plan.collection!, spots = c.homes.flatMap((h) => (h.setout ? [h.setout] : []));
      expect(f.gap).toBeLessThan(1e-2);
      expect(Math.abs(f.overlap)).toBeLessThan(1e-2);
      expect(c.homes.length + c.shared).toBe(plan.homes);
      expect(totalArea(spots) - spots.reduce((s, q) => s + polygonArea(q), 0)).toBeCloseTo(0, 3);
      const hard: Polygon[] = [...plan.rows.map((r) => r.polygon), ...plan.stalls, ...plan.walkways, ...c.pavement, ...c.enclosures.map((e) => e.pad)];
      if (spots.length) expect(totalArea(intersection(spots, hard))).toBeLessThan(1e-2);
      for (const e of c.enclosures) expect(totalArea(intersection([e.pad], [...plan.rows.map((r) => r.polygon), ...plan.stalls, ...c.pavement]))).toBeLessThan(1e-2);
      if (form !== 'stackedTownhouse') { expect(spots.length).toBe(plan.homes); expect(c.homes.every((h) => h.storage)).toBe(true); }
    }), { numRuns: 60 }));

  it('a truck gets to every home and out again going forward, where the block is wide enough for a loop', () =>
    fc.assert(fc.property(arb, fc.constantFrom<TownhouseForm>('condoTownhouse', 'backToBackTownhouse'), (a, form) => {
      const plan = towns(make(a.w, a.d, 0, a.turn, a.side), form);
      if (plan) expect(of(check(plan.collection!, {}), 'route')?.status ?? 'meets').toBe('meets');
    }), { numRuns: 40 }));

  it('shares bins between stacked homes, behind the drive, with the straight approach clear', () => {
    const plan = towns(make(110, 60), 'stackedTownhouse')!, w = check(plan.collection!, { doors: plan.rows.flatMap((r) => r.doors.map((d) => d.at)) });
    for (const k of ['route', 'bins', 'approach', 'walk']) expect(of(w, k)!.status, k).toBe('meets');
    expect(w.swept.length).toBeGreaterThan(0);
    expect(totalArea(intersection(w.swept, plan.rows.map((r) => r.polygon)))).toBeLessThan(0.5);
  });

  it('without waste rules lays the block out as before', () => {
    const plain = towns(make(110, 60), 'condoTownhouse', false) as TownhousePlan;
    expect(plain.collection).toBeUndefined();
    expect(plain.parking.length).toBeGreaterThan(0);
  });
});

describe('waste staging areas', () => {
  const area = (id: string | null, homes: number, containers: number, stops: number) => wasteRules(id ? book(`waste-collection/${id}`) : null).stage(homes, containers, stops);
  it('gives each municipality\'s own size, and says where there is none', () => {
    // The table printed in Toronto's document.
    for (const [homes, m2] of [[31, 5], [50, 5], [100, 10], [150, 15], [370, 37], [1000, 100]] as const) expect(area('toronto', homes, 4, 1).need.value).toBeCloseTo(m2, 6);
    expect(area('toronto', 100, 4, 1).own).toBe(true);
    expect([area('richmond-hill', 45, 3, 1), area('richmond-hill', 46, 3, 1), area('richmond-hill', 200, 6, 2)].map((x) => x.need.value)).toEqual([0, 10, 20]);
    expect(area('peel', 100, 4, 2)).toMatchObject({ own: true, need: { value: 18 } });
    // Hamilton's document is not confirmed as in force, so its size is shown and not applied.
    expect(area('hamilton', 100, 4, 1)).toMatchObject({ own: false, need: { value: 10 }, unsure: { value: 20 } });
    expect(area('vaughan', 100, 4, 1)).toMatchObject({ own: false, need: { value: 10 } });
  });

  it('stands between the truck and the gates, paved once, clear of the drive, homes and spaces', () => {
    const r = wasteRules(book('waste-collection/toronto')), room = plantingRoom(landscapeParams(), {}, { every: 0 });
    let seen = 0;
    for (const [w, d] of [[60, 65], [80, 45], [100, 110], [130, 90]] as const) for (const side of [false, true]) {
      const g = make(w, d, 0, 0.4, side), town = townhouseBlock({ ...g, form: 'stackedTownhouse', params: P, waste: r }), flats = apartmentBlock({ ...g, homes: Math.round(w * d * 0.012), shops: 0, params: apartmentParams(), shopsParams: S, efficiency: 0.85, averageUnitArea: 75, shopShare: 0.6, room, waste: r });
      for (const [c, solid, paved] of [[town?.collection, [...(town?.rows.map((x) => x.polygon) ?? []), ...(town?.stalls ?? [])], town?.parking ?? []], [flats?.collection, [...(flats?.buildings.map((x) => x.polygon) ?? []), ...(flats?.stalls ?? [])], flats?.parking ?? []]] as const) {
        if (!c?.enclosures.length) continue;
        for (const e of c.enclosures) {
          const p = e.stage!;
          expect(p, `${w}x${d}`).not.toBeNull();
          seen++;
          expect(totalArea(intersection([p], [...solid, ...c.pavement, ...(e.inside ? [] : [e.pad])]))).toBeLessThan(1e-2);
          expect(totalArea(difference([p, e.pad], paved))).toBeLessThan(1e-2);
          expect(totalArea(difference(e.bins, [e.pad]))).toBeLessThan(1e-3);
          expect(totalArea(intersection(e.bins, e.bulky ? [e.bulky] : []))).toBeLessThan(1e-3);
          // The truck stops at its edge.
          const step = (k: number) => pt(e.face.x + e.heading.x * k, e.face.y + e.heading.y * k);
          expect(totalArea(intersection([p], [polygon([step(0.1), pt(step(0.1).x + 0.05, step(0.1).y), step(0.2)])]))).toBeGreaterThan(0);
        }
        const k = of(check(c, { rules: r, town: 'Toronto', use: c === flats?.collection ? 'apartment' : 'townhouse', homes: c.shared }), 'staging')!;
        expect(k.status).toBe('meets');
        expect(k.basis).toBe('guideline');
      }
    }
    expect(seen).toBeGreaterThan(12);
  });

  it('warns where the pad is short of the town\'s size, and only notes a suggestion', () => {
    const r = wasteRules(book('waste-collection/toronto')), c = towns(make(110, 60), 'stackedTownhouse')!.collection!, bare: WasteRoom = { ...c, enclosures: c.enclosures.map((e) => ({ ...e, stage: null })) };
    expect(of(check(bare, { rules: r, town: 'Toronto' }), 'staging')).toMatchObject({ status: 'below', basis: 'guideline' });
    const k = of(check(bare, { town: 'Vaughan' }), 'staging')!;
    expect(k.status).toBe('note');
    expect(k.text).toContain('No size was found for Vaughan');
    expect(of(check({ ...c, shared: 0 }, {}), 'staging')).toBeUndefined();
  });
});

describe('room for collection behind shops and apartments', () => {
  const room = plantingRoom(landscapeParams(), {}, { every: 0 });
  it('accounts for the block once, keeps spaces off the route, and serves every block with a way through', () => {
    let through = 0;
    for (const [w, d] of [[70, 60], [90, 70], [110, 90], [150, 120]] as const) for (const side of [false, true]) for (const share of [0.15, 0.22]) {
      const g = make(w, d, 0, 0.4, side), homes = Math.round((w * d * 60) / 1e4);
      const lots = [shopsBlock({ ...g, floor: w * d * share, params: S, room, waste: { rules: W, homes: 0 } })!, apartmentBlock({ ...g, homes, shops: 0, params: apartmentParams(), shopsParams: S, efficiency: 0.85, averageUnitArea: 75, shopShare: 0.6, room, waste: W })!];
      for (const p of lots) {
        const c = p.collection!, parts = [...p.buildings.map((b) => b.polygon), ...p.parking, ...p.walkways, ...p.yard];
        expect(totalArea(difference([g.block], parts))).toBeLessThan(1e-2);
        expect(Math.abs(parts.reduce((s, q) => s + polygonArea(q), 0) - polygonArea(g.block))).toBeLessThan(1e-2);
        if (!c.enclosures.length) continue;
        through++;
        expect(totalArea(intersection(c.pavement, [...p.stalls, ...p.buildings.map((b) => b.polygon), ...(p.loading && !c.indoor ? [p.loading] : []), ...c.enclosures.map((e) => e.pad)]))).toBeLessThan(1e-2);
        const t = check(c, { use: p === lots[0] ? 'shops' : 'apartment', homes: c.shared });
        expect(of(t, 'route')!.text).toMatch(/reaches/);
        expect(of(t, 'approach')!.status).toBe('meets');
      }
    }
    expect(through).toBeGreaterThan(18);
  });

  it('draws as many loading spaces as asked, and none where none is needed', () => {
    const g = make(120, 90), lay = (loads: { length: number; width: number }[]) => shopsBlock({ ...g, floor: 1800, params: S, loads })!;
    const two = lay([{ length: 11, width: 3.5 }, { length: 11, width: 3.5 }]);
    expect(1 + two.moreLoading!.length).toBe(2);
    expect(totalArea(intersection([two.loading!, ...two.moreLoading!], [...two.stalls, ...two.buildings.map((b) => b.polygon)]))).toBeLessThan(1e-3);
    expect(lay([]).loading).toBeNull();
  });
});

describe('waste containers kept in an apartment building', () => {
  const T = book('waste-collection/toronto'), r = wasteRules(T), room = plantingRoom(landscapeParams(), {}, { every: 0 });
  const flats = (w: number, d: number, homes: number, waste?: 'inside' | 'outside', garbage = (n: number) => garbageRoom(T, n)) => apartmentBlock({ ...make(w, d, 0, 0.4, false), homes, shops: 0, params: apartmentParams(), shopsParams: S, efficiency: 0.85, averageUnitArea: 75, shopShare: 0.6, room, waste: r, serviceTown: { id: 'toronto', garbage }, ...(waste ? { edit: { waste } } : {}) })!;

  it('keeps them in the garbage room where it fits, with a staging area beside the building and no enclosure', () => {
    const p = flats(130, 65, 101), c = p.collection!, w = check(c, { rules: r, town: 'Toronto', use: 'apartment', homes: p.homes });
    expect(c.indoor).toMatchObject({ own: true });
    expect(c.indoor!.area!).toBeGreaterThanOrEqual(c.indoor!.need - 0.05);
    expect(c.enclosures).toHaveLength(1);
    expect(c.enclosures[0]).toMatchObject({ inside: true, bins: [], bulky: null });
    for (const k of ['room', 'bins', 'staging', 'route']) expect(of(w, k)!.status, k).toBe('meets');
    expect(of(w, 'roll')!.text).toContain('double door');
    // The first loading space is in the bay the truck uses, clear of every parking space.
    expect(totalArea(difference([p.loading!], c.pavement))).toBeLessThan(1e-2);
    expect(totalArea(intersection([p.loading!, ...c.pavement], p.stalls))).toBeLessThan(1e-2);
  });

  it('uses outdoor enclosures where the ground floor has no room, and says so', () => {
    const p = flats(130, 65, 101, undefined, () => ({ area: 5000, own: true, source: 'test' }));
    expect(p.collection!.indoor).toBeUndefined();
    expect(p.collection!.enclosures.length).toBeGreaterThan(0);
    expect(p.notes.join(' ')).toContain('the ground floor has no room for them');
  });

  it('follows the person\'s own choice either way', () => {
    expect(flats(130, 65, 101, 'outside').collection!.indoor).toBeUndefined();
    expect(flats(80, 65, 62, 'inside').collection!.indoor).toBeDefined();
  });

  it('gives stacked townhouses outdoor enclosures always', () => {
    const c = towns(make(110, 60), 'stackedTownhouse')!.collection!;
    expect(c.indoor).toBeUndefined();
    expect(c.enclosures.every((e) => !e.inside && e.bins.length)).toBe(true);
  });
});
