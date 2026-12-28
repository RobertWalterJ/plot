/**
 * Street cross-sections, the street plan drawn from them and truck turns (SPEC 6.4). The streets and sites are synthetic;
 * the figures checked are those of each municipality's own drawings, in rulesets/.
 */
import { describe, expect, it } from 'vitest';
import { bufferLine, difference, intersection, polygon, pt, totalArea, union, type Pt } from '../../src/geometry/index.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses, roadStandardsChange, TOWNS, zoningChange } from '../../src/app/rulesets.ts';
import { streetChecks, streetPlanOf } from '../../src/app/streetModel.ts';
import { SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../../src/app/sample.ts';
import { streetPlan, type PlanStreet, type StreetPlanQuery } from '../../src/principles/streetPlan.ts';
import { curbRadius, streetRules, streetSection } from '../../src/principles/streetSection.ts';
import { generateRoads } from '../../src/generators/roads/index.ts';
import { sightTriangles } from '../../src/generators/roads/ends.ts';
import { roomAtCorner, roomInCircle, truckCircle, type Truck } from '../../src/principles/truckTurns.ts';
import { resolveIfApplicable } from '../../src/rules/index.ts';
import { layoutStreets } from '../fabricChecks.ts';

const DIPS = 'toronto-dips/local-streets', VAUGHAN = 'street-standards/vaughan';
const dips = loadCombined([DIPS]), vaughan = loadCombined([VAUGHAN]);
const STANDARDS = [DIPS, ...TOWNS.flatMap((t) => (t.streets ? [t.streets] : []))];

describe('street cross-section', () => {
  it('adds up to the right-of-way for every class of every municipality', () => {
    for (const id of new Set(STANDARDS)) {
      const rules = loadCombined([id]);
      for (const roadClass of roadClasses([id])) {
        const row = resolveIfApplicable(rules, 'road.row.width', { roadClass })!.value, s = streetSection(rules, roadClass, row);
        expect(s.a.boulevard + s.pavement + s.b.boulevard, `${id} ${roadClass}`).toBeCloseTo(row, 2);
        for (const x of [s.a, s.b]) {
          if (x.walk) expect(x.gap + x.walk, `${id} ${roadClass}`).toBeLessThanOrEqual(x.boulevard + 1e-6);
          for (const at of [x.tree, x.tree2, x.light, x.hydrant, x.transformer]) if (at !== null) { expect(at, `${id} ${roadClass}`).toBeGreaterThan(0); expect(at, `${id} ${roadClass}`).toBeLessThan(x.boulevard); }
        }
      }
    }
  });
  it('says when it is a suggestion, and never passes one off as a standard', () => {
    const none = loadCombined([]);
    expect(streetSection(none, 'local', 20).basis).toBe('suggestion');
    expect(streetSection(vaughan, 'local', 17.5).basis).not.toBe('suggestion');
    expect(streetSection(vaughan, 'local', 17.5).source).toMatch(/Vaughan/);
    expect(curbRadius(none, 'local', 'local').basis).toBe('suggestion');
    expect(streetRules(none, { 'light.spacing': 30 }).source['light.spacing'].basis).toBe('set');
  });
  it('shares a wider right-of-way between the boulevards, the pavement as drawn', () => {
    const a = streetSection(vaughan, 'local', 17.5), b = streetSection(vaughan, 'local', 19.5);
    expect(b.pavement).toBe(a.pavement);
    expect(b.a.boulevard).toBeCloseTo(a.a.boulevard + 1, 6);
  });
});

const T: Pt[][] = [[pt(-120, 0), pt(120, 0)], [pt(0, 0), pt(0, 100)]];
const street = (id: string, centreline: Pt[], flip = false): PlanStreet => ({ id, roadClass: 'local', centreline, section: streetSection(vaughan, 'local', 17.5), flip });
const query = (over: Partial<StreetPlanQuery> = {}): StreetPlanQuery => ({
  streets: T.map((l, i) => street(`s${i}`, l)), row: union(T.flatMap((l) => bufferLine(l, 8.75))), bulbs: [], junctions: [{ at: pt(0, 0), ids: ['s1', 's0'] }],
  curb: () => 8, shoulder: 9, drives: [], homes: [], busy: [], quiet: [], value: streetRules(vaughan).value, ...over,
});

describe('street plan', () => {
  it('keeps everything in the right-of-way and sidewalks off the pavement', () => {
    const q = query(), p = streetPlan(q);
    expect(totalArea(p.pavement)).toBeGreaterThan(1000);
    expect(totalArea(p.walks)).toBeGreaterThan(200);
    expect(totalArea(difference([...p.pavement, ...p.walks], [...q.row]))).toBeLessThan(1e-3);
    expect(totalArea(intersection(p.walks, p.pavement))).toBeLessThan(1e-3);
  });
  it('rounds the curb at both corners', () => {
    // Each square corner rounded at 8 m takes in (1 - pi/4) x 64 m2.
    expect(totalArea(streetPlan(query()).pavement) - totalArea(streetPlan(query({ curb: () => 0 })).pavement)).toBeCloseTo(2 * (1 - Math.PI / 4) * 64, 0);
  });
  it('draws the pavement of joined streets as one piece', () => expect(streetPlan(query()).pavement).toHaveLength(1));
  it('stands trees, lights and hydrants clear of the pavement, sidewalks and driveways', () => {
    const drive = polygon([pt(40, 8.75), pt(46, 8.75), pt(46, 15), pt(40, 15)]), p = streetPlan(query({ drives: [drive], homes: [pt(43, 8.75), pt(60, 8.75)] }));
    expect(p.aprons).toHaveLength(1);
    for (const kind of ['tree', 'light', 'hydrant'] as const) expect(p.items.some((i) => i.kind === kind), kind).toBe(true);
    for (const i of p.items) if (i.at.y > 0 && i.at.x > 30 && i.at.x < 56) expect(i.at.x > 39 && i.at.x < 47, `${i.kind} ${i.at.x}`).toBe(false);
    const dot = (c: Pt) => polygon([pt(c.x - 0.05, c.y - 0.05), pt(c.x + 0.05, c.y - 0.05), pt(c.x + 0.05, c.y + 0.05), pt(c.x - 0.05, c.y + 0.05)]);
    expect(totalArea(intersection(p.items.map((i) => dot(i.at)), [...p.pavement, ...p.walks]))).toBeLessThan(1e-6);
  });
  it('carries a driveway on a turning circle to the curb at its full width, in line with it', () => {
    const R = 18.75, C = 13.25, line = [pt(0, -80), pt(0, 0)], ring = Array.from({ length: 180 }, (_, i) => pt(R * Math.cos((i * Math.PI) / 90), R * Math.sin((i * Math.PI) / 90)));
    // 3 m wide, leaning 15 degrees from the line to the centre, its street end on the circle's many short pieces.
    const lean = (15 * Math.PI) / 180, dir = pt(Math.sin(lean), Math.cos(lean)), side = pt(Math.cos(lean), -Math.sin(lean)), slab = polygon([[-1.5, 14], [1.5, 14], [1.5, 27], [-1.5, 27]].map(([a, b]) => pt(side.x * a! + dir.x * b!, side.y * a! + dir.y * b!)).reverse());
    const circle = polygon(ring), drive = difference([slab], [circle]), row = union(bufferLine(line, 8.75), [circle]);
    const p = streetPlan(query({ streets: [street('c', line)], row, junctions: [], bulbs: [{ roadId: 'c', end: 'end', centre: pt(0, 0), streetLineRadius: R, curbRadius: C }], drives: drive }));
    expect(p.aprons).toHaveLength(1);
    // The apron is the driveway carried on: all of it lies in the driveway's own strip, and it fills that strip as far as the curb.
    const strip = polygon([[-1.5, 5], [1.5, 5], [1.5, 27], [-1.5, 27]].map(([a, b]) => pt(side.x * a! + dir.x * b!, side.y * a! + dir.y * b!)).reverse());
    expect(totalArea(difference(p.aprons, [strip]))).toBeLessThan(0.1);
    expect(totalArea(difference(intersection([strip], [circle]), [...p.aprons, ...p.pavement]))).toBeLessThan(0.1);
    expect(p.items.filter((i) => i.kind === 'tree' && Math.hypot(i.at.x, i.at.y) < R).length).toBeGreaterThan(4);
  });
  const one = streetSection(vaughan, 'local', 17.5), oneSided = { ...one, a: { ...one.a, walk: 0 } }, along = [pt(0, 0), pt(100, 0)];
  const single = (o: Partial<StreetPlanQuery>, flip = false) => streetPlan(query({ streets: [{ ...street('s', along, flip), section: oneSided }], row: bufferLine(along, 8.75), junctions: [], ...o })).side.get('s');
  it('puts a lone sidewalk across from a park, unless the person moves it', () => {
    const park = (y: number) => [polygon([pt(0, y), pt(100, y), pt(100, y + 30), pt(0, y + 30)])];
    expect(single({ quiet: park(8.75) })).toBe('right');
    expect(single({ quiet: park(-38.75) })).toBe('left');
    expect(single({ quiet: park(8.75) }, true)).toBe('left');
  });
  it('runs a street drawn as two pieces as one', () => {
    const half = [[pt(0, 0), pt(50, 0)], [pt(100, 0), pt(50, 0)]], row = bufferLine(along, 8.75), whole = streetPlan(query({ streets: [street('w', along)], row, junctions: [] })), split = streetPlan(query({ streets: half.map((l, i) => street(`h${i}`, l)), row, junctions: [] }));
    expect(totalArea(split.walks)).toBeCloseTo(totalArea(whole.walks), 3);
    expect(split.items.length).toBe(whole.items.length);
  });
});

describe('one street turning into another of a different width', () => {
  const wide = streetSection(vaughan, 'local', 26), slim = streetSection(vaughan, 'local', 17.5);
  const turnAt = (deg: number, flipB = false, even = false) => {
    const r = (deg * Math.PI) / 180, end = pt(150 * Math.sin(r), 150 * Math.cos(r)), b = [pt(0, 0), end], out = generateRoads({
      site: polygon([pt(-200, -200), pt(300, -200), pt(300, 300), pt(-200, 300)]), rules: vaughan, minBlockArea: 1,
      centrelines: [{ id: 'a', points: [pt(0, 150), pt(0, 0)], roadClass: 'local', ownWidth: even ? 17.5 : 26 }, { id: 'b', points: b, roadClass: 'local', ownWidth: 17.5 }],
    });
    return { row: out.row, plan: streetPlan(query({ row: out.row, junctions: out.junctions, streets: [{ id: 'a', roadClass: even ? 'local' : 'major', centreline: [pt(0, 150), pt(0, 0)], section: even ? slim : wide }, { id: 'b', roadClass: 'local', centreline: flipB ? [...b].reverse() : b, section: slim }] })) };
  };
  for (const deg of [50, 60, 90, 106, 130, 160]) for (const flip of [false, true]) for (const even of [false, true]) it(`${deg} degrees${flip ? ', drawn the other way' : ''}${even ? ', both of one class' : ''}: curbs and sidewalks go round it`, () => {
    const { row, plan } = turnAt(deg, flip, even);
    expect(plan.pavement).toHaveLength(1);
    // Each sidewalk is one piece from end to end, and nothing leaves the right-of-way or lies on the pavement.
    expect(plan.walks).toHaveLength([wide.a.walk, wide.b.walk].filter(Boolean).length);
    expect(totalArea(difference([...plan.pavement, ...plan.walks], row))).toBeLessThan(1e-3);
    expect(totalArea(intersection(plan.walks, plan.pavement))).toBeLessThan(1e-3);
    // No square corner is left in the curb near the bend.
    const ring = plan.pavement[0]!.outer.filter((p, i, l) => Math.hypot(p.x - l[(i + 1) % l.length]!.x, p.y - l[(i + 1) % l.length]!.y) > 0.05), sharp = ring.filter((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length]!, z = ring[(i + 1) % ring.length]!, t = Math.abs(Math.atan2((p.x - a.x) * (z.y - p.y) - (p.y - a.y) * (z.x - p.x), (p.x - a.x) * (z.x - p.x) + (p.y - a.y) * (z.y - p.y)));
      return Math.hypot(p.x, p.y) < 60 && t > 0.6;
    });
    expect(sharp).toEqual([]);
  });
});

describe('truck turns', () => {
  // Invented wheelbase and overhang: the municipality gives neither.
  const truck: Truck = { length: 12, width: 2.4, steer: 40, wheelbase: 6, front: 2 };
  it('sweeps from the inner rear side to the outer front corner', () => {
    const { inner, outer } = truckCircle(truck), r = 6 / Math.tan((40 * Math.PI) / 180);
    expect(inner).toBeCloseTo(r - 1.2, 9);
    expect(outer).toBeCloseTo(Math.hypot(r + 1.2, 8), 9);
    expect(roomInCircle(truck, outer + 1)).toBeCloseTo(1, 9);
    expect(roomInCircle(truck, outer - 1)).toBeCloseTo(-1, 9);
  });
  it('gains room from a wider pavement and a longer curb radius, and never asks for less from a longer truck', () => {
    expect(roomAtCorner(truck, 10, 10, 90, 8)).toBeGreaterThan(roomAtCorner(truck, 6, 6, 90, 8));
    expect(roomAtCorner(truck, 6, 6, 90, 12)).toBeGreaterThanOrEqual(roomAtCorner(truck, 6, 6, 90, 4));
    expect(roomAtCorner({ ...truck, wheelbase: 8 }, 7, 7, 90, 8)).toBeLessThan(roomAtCorner(truck, 7, 7, 90, 8));
  });
});

describe('streets of a site on each municipality\'s standards', () => {
  const build = (engineering: string) => {
    const change = roadStandardsChange({ engineeringId: DIPS, streets: SAMPLE_SUBURB_STREETS.map((s) => ({ ...s })) as { roadClass: string }[] }, engineering);
    return layoutStreets(SAMPLE_SUBURB_SITE, (change.streets ?? SAMPLE_SUBURB_STREETS) as never, 'curvilinear', undefined, [], { engineering });
  };
  for (const id of new Set(STANDARDS)) it(`${id}: right-of-way and blocks still tile the site, and a plan is drawn`, () => {
    const { doc, roads } = build(id), site = [polygon(doc.boundary)], parts = [...roads.row, ...roads.blocks, ...roads.remnants, ...(roads.excluded ?? [])];
    expect(Math.abs(totalArea(parts) - totalArea(site))).toBeLessThan(1e-2);
    expect(totalArea(intersection(roads.row, roads.blocks))).toBeLessThan(1e-2);
    const p = streetPlanOf(doc, roads, null);
    expect(totalArea(difference([...p.pavement, ...p.walks], roads.row))).toBeLessThan(1e-2);
    expect(p.items.some((i) => i.kind === 'tree')).toBe(true);
    expect(p.pavement.filter((x) => totalArea([x]) < 50)).toEqual([]);
  });
  it('cuts corners as sight triangles where a cul-de-sac starts, not on the arc of its circle', () => {
    const { roads } = build(VAUGHAN), far = roads.bulbs.filter((b) => roads.junctions.every((j) => Math.hypot(j.at.x - b.centre.x, j.at.y - b.centre.y) > 60));
    expect(far.length).toBeGreaterThan(0);
    // An arc has a run of short edges; within 20 m of a junction and away from circles a block has none.
    for (const j of roads.junctions.filter((x) => roads.bulbs.every((b) => Math.hypot(x.at.x - b.centre.x, x.at.y - b.centre.y) > 60))) {
      for (const b of roads.blocks) {
        const close = b.outer.filter((p) => Math.hypot(p.x - j.at.x, p.y - j.at.y) < 20);
        expect(close.length, `${j.at.x}, ${j.at.y}`).toBeLessThanOrEqual(6);
      }
    }
  });
  it('leaves truck turns unchecked, and says so, until the wheelbase is entered', () => {
    const { doc, roads } = build(VAUGHAN), id = roads.junctions[0]!.ids[0]!, turns = (d: typeof doc) => streetChecks(d, roads, null, id).filter((c) => c.id.startsWith('turn-'));
    expect(turns(doc).map((c) => c.status)).toEqual(['note', 'note']);
    const set = { ...doc, streetDesign: { ...doc.streetDesign, values: { 'fire.wheelbase': 6, 'fire.front': 2, 'waste.wheelbase': 5, 'waste.front': 2 } } };
    expect(turns(set).every((c) => c.status !== 'note' && c.source.length > 0)).toBe(true);
  });
});

describe('sight triangles', () => {
  const site = polygon([pt(-100, -60), pt(100, -60), pt(100, 100), pt(-100, 100)]);
  it('cut each corner straight, the length measured along both street lines at any angle', () => {
    for (const deg of [90, 70]) {
      const a = (deg * Math.PI) / 180, row = intersection(union(bufferLine([pt(-120, 0), pt(120, 0)], 9), bufferLine([pt(0, 0), pt(150 * Math.cos(a), 150 * Math.sin(a))], 9)), [site]);
      const cut = sightTriangles(site, row, [pt(0, 0)], 5, 30);
      expect(cut).toHaveLength(2);
      // Half of 5 x 5 times the sine of the angle at each corner.
      expect(totalArea(cut)).toBeCloseTo(2 * 0.5 * 25 * Math.sin(a), 3);
      expect(totalArea(intersection(cut, row))).toBeLessThan(1e-6);
    }
  });
  it('take only corners: on curved streets they add little to the right-of-way', () => {
    const plain = layoutStreets(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS.map((s) => ({ ...s, roadClass: 'local' })) as never, 'curvilinear', undefined, [], { engineering: 'street-standards/grand-valley', regular: false }).roads; // Square corners, as cut before any are rounded.
    const cut = sightTriangles(polygon(SAMPLE_SUBURB_SITE), plain.row, plain.junctions.map((j) => j.at), 5, 30);
    expect(cut.length).toBeGreaterThan(5);
    for (const p of cut) expect(totalArea([p])).toBeLessThanOrEqual(13);
  });
});

describe('changing municipality', () => {
  const streets = [{ roadClass: 'major-local' }, { roadClass: 'intermediate-local' }];
  it('gives every street a class the new road standards have', () => {
    for (const id of STANDARDS) for (const s of roadStandardsChange({ engineeringId: DIPS, streets }, id).streets ?? streets) expect(roadClasses([id]), id).toContain(s.roadClass);
  });
  it('brings that municipality\'s road standards, unless others were chosen', () => {
    const doc = { ...freshDoc(), streets: [] }, to = 'vaughan-001-2021';
    expect(zoningChange({ ...doc, engineeringId: DIPS }, to).engineeringId).toBe(VAUGHAN);
    expect(zoningChange({ ...doc, engineeringId: 'street-standards/kitchener' }, to).engineeringId).toBeUndefined();
  });
  it('uses Toronto\'s own drawings for its streets', () => expect(streetSection(dips, 'intermediate-local', 16.5).source).toMatch(/Development Infrastructure|DIPS/));
});
