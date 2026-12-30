import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { difference, intersection, pointInPolygon, polygon, polygonArea, pt, rect, totalArea } from '../../src/geometry/index.ts';
import { loadRuleset } from '../../src/rules/index.ts';
import { landscapeParams } from '../../src/principles/blockLandscape.ts';
import { plantedShops, plantedTown } from '../../src/principles/plantedBlocks.ts';
import { shopsParams } from '../../src/principles/shopsBlock.ts';
import { checkFire, checkSchool, checkTransformer, checkYards, fireCorner, sectionOf, serviceRules, yardOf } from '../../src/principles/siteServices.ts';
import { townhouseBlock, townhouseParams } from '../../src/principles/townhouseBlock.ts';
import { wasteRules } from '../../src/principles/waste.ts';

const town = (id: string) => loadRuleset(JSON.parse(readFileSync(new URL(`../../rulesets/site-services/${id}.json`, import.meta.url), 'utf8')));
const base = serviceRules(), oakville = serviceRules(town('oakville')), brampton = serviceRules(town('brampton')), hamilton = serviceRules(town('hamilton')), vaughan = serviceRules(town('vaughan'));
// Synthetic: a street 20 m wide along y = 0, land north of it.
const street = { points: [pt(-200, 0), pt(400, 0)], width: 20 }, side = { points: [pt(-9, -50), pt(-9, 300)], width: 18 }, up = pt(0, 1), east = pt(1, 0);
const status = (c: readonly { item: string; status: string }[], i: string) => c.find((x) => x.item === i)?.status;

describe('fire route', () => {
  it('asks for none where the street serves every entrance', () => {
    const r = checkFire({ doors: [{ at: pt(20, 13) }], bodies: [rect(10, 13, 40, 30)], streets: [street], room: null, rows: false }, base);
    expect([status(r.checks, 'fire'), r.fireRoute.length]).toEqual(['meets', 0]);
  });

  it('is not met by a far entrance with no way in, and is met by a lane past it', () => {
    const q = { doors: [{ at: pt(20, 60) }], bodies: [rect(10, 60, 40, 80)], streets: [street], rows: false };
    expect(status(checkFire({ ...q, room: null }, base).checks, 'fire')).toBe('below');
    const lane = (w: number) => ({ pavement: [rect(14, 10, 14 + w, 56)], gates: [{ at: pt(14 + w / 2, 10), in: up }], turns: [], axis: east });
    const ok = checkFire({ ...q, room: lane(6) }, base);
    expect([status(ok.checks, 'fire'), status(ok.checks, 'fireFace'), status(ok.checks, 'fireEnd')]).toEqual(['meets', 'meets', 'meets']);
    expect(totalArea(difference(ok.fireRoute, lane(6).pavement))).toBeLessThan(1e-6);
    // Narrower than the route it needs, the lane does not count.
    expect(status(checkFire({ ...q, room: lane(4.5) }, base).checks, 'fire')).toBe('below');
  });

  it('finds a second way out over pavement in pieces a hair apart, as over one piece', () => {
    // A drive through the block from one street to the other, 110 m long. In two pieces it had a dead end until 2026-12-30.
    const q = { doors: [{ at: pt(24, 65) }], bodies: [rect(24, 55, 40, 75)], streets: [street], rows: false }, gates = [{ at: pt(17, 10), in: up }, { at: pt(17, 120), in: pt(0, -1) }];
    const end = (pavement: ReturnType<typeof rect>[]) => checkFire({ ...q, room: { pavement, gates, turns: [], axis: east } }, base).checks.find((c) => c.item === 'fireEnd')!;
    const one = end([rect(14, 10, 20, 120)]);
    expect(one.text).toBe('None: the route has a second way out.');
    expect(end([rect(14, 10, 20, 60), rect(14, 60.000002, 20, 120)])).toEqual(one);
  });
  it('needs a turnaround at the end of a long dead end', () => {
    const q = { doors: [{ at: pt(24, 125) }], bodies: [rect(24, 115, 40, 135)], streets: [street], rows: false }, room = { pavement: [rect(14, 10, 20, 130)], gates: [{ at: pt(17, 10), in: up }], turns: [], axis: east };
    expect(status(checkFire({ ...q, room }, base).checks, 'fireEnd')).toBe('below');
    expect(status(checkFire({ ...q, room: { ...room, turns: [{ at: pt(17, 127), along: east, head: 31, length: 36 }] } }, base).checks, 'fireEnd')).toBe('meets');
  });

  it('is law for a building over three storeys or 600 m2, and a suggestion for others', () => {
    const q = { doors: [{ at: pt(20, 60) }], streets: [street], rows: false, room: null }, fire = (body: ReturnType<typeof rect>, storeys?: number) => checkFire({ ...q, bodies: [body], ...(storeys ? { storeys } : {}) }, base).checks.find((c) => c.item === 'fire')!;
    const small = rect(10, 60, 40, 80), large = rect(10, 60, 40, 80.1);
    expect([fire(small).status, fire(small).basis, fire(small).violation]).toEqual(['below', 'suggestion', undefined]);
    expect(fire(small, 3).violation).toBeUndefined();
    for (const c of [fire(large), fire(small, 4)]) expect(c).toMatchObject({ status: 'below', basis: 'code', violation: { unit: 'count', required: 0, provided: 1 } });
  });

  it('turns a 14.0 x 2.74 m fire truck at the end of a dead end over 90 m, and says who confirms the size', () => {
    const q = { doors: [{ at: pt(24, 125) }], bodies: [rect(24, 100, 60, 135)], streets: [street], rows: false }, stem = rect(14, 10, 20, 130), gates = [{ at: pt(17, 10), in: up }];
    const at = (half: number) => checkFire({ ...q, room: { pavement: [stem, rect(17 - half, 124, 17 + half, 130), polygon([pt(8, 124), pt(14, 118), pt(14, 124)]), polygon([pt(26, 124), pt(20, 118), pt(20, 124)])], gates, turns: [{ at: pt(17, 127), along: east, head: 2 * half, length: 2 * half }], axis: east } }, base).checks;
    const none = checkFire({ ...q, room: { pavement: [stem], gates, turns: [], axis: east } }, base).checks.find((c) => c.item === 'fireEnd')!;
    expect(none).toMatchObject({ status: 'below', basis: 'code', violation: { required: 90 } });
    // A head too short for the truck is no turnaround.
    expect([status(at(5), 'fireEnd'), status(at(5), 'fireTurn')]).toEqual(['below', undefined]);
    const turn = at(24).find((c) => c.item === 'fireTurn')!;
    expect(turn.text).toMatch(/14 x 2\.74 m fire truck.*confirm it with the fire department/);
    // The size of a turnaround is in no standard, so the test of it is a warning and never a violation.
    expect(turn.violation).toBeUndefined();
    expect(turn.status).toBe('meets');
  });

  it('serves every entrance of a townhouse block laid out for it', () => fc.assert(fc.property(fc.integer({ min: 80, max: 180 }), fc.integer({ min: 60, max: 110 }), fc.constantFrom('condoTownhouse' as const, 'stackedTownhouse' as const, 'backToBackTownhouse' as const), fc.boolean(), (w, d, form, corner) => {
    const params = townhouseParams(), streets = [street, ...(corner ? [side] : [])], t = townhouseBlock({ block: rect(0, 10, w, 10 + d), form, streets, params, waste: wasteRules(), corner: fireCorner(base, params['width.lane']) });
    if (!t?.collection?.pavement.length) return;
    const r = checkFire({ doors: t.rows.flatMap((x) => x.doors), bodies: t.rows.map((x) => x.polygon), streets, rows: true, room: t.collection, deadEnd: t.deadEnd }, base);
    // Recorded gap (SPEC section 6): a long stacked row may leave its far entrances over 15 m from the route. The block's checks report it.
    expect(r.checks.filter((c) => c.status === 'below' && !(form === 'stackedTownhouse' && c.item === 'fireRows')).map((c) => c.text)).toEqual([]);
    expect(totalArea(intersection(r.fireRoute, t.rows.map((x) => x.polygon)))).toBeLessThan(1e-3);
  }), { numRuns: 25 }));
});

describe('transformer', () => {
  it('stands in the open land with its clear space free of buildings, spaces, entrances and planting', () => fc.assert(fc.property(fc.integer({ min: 60, max: 150 }), fc.integer({ min: 60, max: 110 }), fc.boolean(), (w, d, shops) => {
    const block = rect(0, 10, w, 10 + d), r = { params: landscapeParams(), town: {}, utility: base }, streets = [street];
    const s = shops ? plantedShops({ block, streets, entries: [pt(0, 0)], floor: w * d * 0.25, params: shopsParams() }, r, false) : null, p = shops ? null : townhouseBlock({ block, form: 'condoTownhouse', streets, params: townhouseParams() }), t = p && plantedTown({ block, streets }, r, p);
    const land = s?.land ?? t?.land, solid = s ? [...s.plan.buildings.map((b) => b.polygon), ...s.plan.stalls] : p?.rows.map((x) => x.polygon) ?? [], doors = s?.plan.doors ?? p?.rows.flatMap((x) => x.doors) ?? [];
    if (!land) return;
    expect(land.transformer).toBeTruthy();
    const { pad, clear } = land.transformer!, taken = [...land.beds, ...land.hedges, ...land.snow, ...land.amenity];
    expect(polygonArea(pad)).toBeCloseTo(1.69, 6);
    expect(totalArea(intersection([clear], [...solid, ...taken]))).toBeLessThan(1e-3);
    expect(totalArea(intersection([pad], land.yard))).toBeLessThan(1e-6);
    expect(doors.some((q) => pointInPolygon(q.at, clear))).toBe(false);
    expect(land.trees.some((q) => pointInPolygon(pt(q.x, q.y), clear))).toBe(false);
  }), { numRuns: 25 }));

  it('says when there is no place for one', () => expect(checkTransformer(null, base).status).toBe('below'));
});

describe('yards for waste and loading', () => {
  const block = rect(0, 10, 80, 90), bodies = [rect(20, 30, 60, 50)], streets = [street, side], front = rect(30, 14, 36, 18), flank = rect(4, 60, 10, 64), back = rect(40, 70, 46, 74);
  const q = { block, bodies, streets, loading: [], near: [], shared: true };
  it('tells the front yard, the flankage yard and the rest apart', () => expect([front, flank, back].map((p) => yardOf(p, bodies, streets, block))).toEqual(['front', 'flankage', null]));
  it('holds an enclosure to the distances a by-law sets from the lot lines and from homes', () => {
    const near = [rect(0, 100, 80, 140)], at = (e: ReturnType<typeof rect>) => { const c = checkYards({ ...q, near, enclosures: [e] }, vaughan); return [status(c, 'enclosureLine'), status(c, 'enclosureHomes')]; };
    expect(at(rect(74, 52, 78, 56))).toEqual(['below', 'meets']);
    expect(at(back)).toEqual(['meets', 'below']);
    expect(at(rect(40, 60, 46, 64))).toEqual(['meets', 'meets']);
    expect(checkYards({ ...q, near, enclosures: [back] }, brampton).some((c) => c.item === 'enclosureLine')).toBe(false);
  }, 30_000);
  it('fails a by-law in force, notes one under appeal, and asks for a municipality where none is chosen', () => {
    const law = checkYards({ ...q, enclosures: [front] }, oakville).find((c) => c.item === 'enclosureYard')!;
    expect([law.status, law.basis, law.violation?.provided]).toEqual(['below', 'by-law', 1]);
    expect(status(checkYards({ ...q, enclosures: [back] }, oakville), 'enclosureYard')).toBe('meets');
    for (const r of [brampton, base]) { const c = checkYards({ ...q, enclosures: [front] }, r).find((x) => x.item === 'enclosureYard')!; expect([c.status, c.violation]).toEqual(['note', undefined]); }
    expect(checkYards({ ...q, enclosures: [], loading: [front] }, hamilton).every((c) => c.status === 'note')).toBe(true);
  });
});

describe('schools, cross-sections and whose figure it is', () => {
  it('checks a school against the site size, and a funding limit never fails it', () => {
    const c = checkSchool({ level: 'elementary', area: 20_000, frontage: 150, students: 500, besidePark: true }, base);
    expect(['schoolArea', 'schoolFrontage', 'schoolPark', 'schoolFunded'].map((i) => status(c, i))).toEqual(['below', 'meets', 'meets', 'note']);
    expect(c.every((x) => !x.violation)).toBe(true);
  });
  it('gives the cross-section drawn for a right-of-way, and none where none was found', () => {
    const s = sectionOf(hamilton, 20)!;
    expect(s.pavement + s.side + s.wide).toBeCloseTo(20, 6);
    expect([sectionOf(hamilton, 21), sectionOf(base, 20)]).toEqual([null, null]);
  });
  it('puts the municipality first, then the person, then the suggestion, and never less than the Building Code', () => {
    const own = serviceRules(town('oakville'), { 'fire.hydrant': 75, 'transformer.door': 9 });
    expect([own.value['fire.hydrant'], own.source['fire.hydrant'].basis]).toEqual([75, 'set']);
    expect([own.value['transformer.door'], own.source['transformer.door'].basis]).toEqual([oakville.value['transformer.door'], 'guideline']);
    expect(base.source['fire.width'].basis).toBe('code');
    expect(base.source['fire.turnHead'].basis).toBe('suggestion');
    const less = serviceRules(null, { 'fire.width': 5, 'fire.radius': 14 }), vaughan = serviceRules(town('vaughan'));
    expect([less.value['fire.width'], less.source['fire.width'].basis, less.value['fire.radius'], less.source['fire.radius'].basis]).toEqual([6, 'code', 14, 'set']);
    expect([vaughan.value['fire.width'], vaughan.value['fire.radius'], vaughan.value['fire.deadEnd'], vaughan.value['fire.truck.length']]).toEqual([6, 12, 90, 14]);
    expect(vaughan.source['fire.width'].basis).toBe('code');
  });
});
