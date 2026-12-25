import { describe, expect, it } from 'vitest';
import { blockAsks, sanitiseBrief } from '../../src/app/brief.ts';
import { centreName, centreReasons, centresOf, walkScore } from '../../src/app/centres.ts';
import { defaultPresetIds, freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { neighbourhoodAsks, neighbourhoodBrief, neighbourhoodNeeds, plansNeighbourhood, homesPerHa } from '../../src/app/neighbourhood.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { blockLimit } from '../../src/app/subdivide.ts';
import { rect } from '../../src/geometry/index.ts';

const street = (id: string, points: { x: number; y: number }[]) => ({ id, points, roadClass: 'minor-local', rowWidth: 16.5 });
const lots = (n: number, gap: number) => Array.from({ length: n }, (_, i) => ({ polygon: rect(i * gap, 10, i * gap + gap - 1, 40), units: 1, area: 30 * (gap - 1) }));
const fabric = (n: number, more = {}) => ({ lots: lots(n, 10), massings: [], placed: [], walkways: [], remnants: [], openSpace: [], ...more }) as never;
const site = (w: number, h: number) => rect(0, 0, w, h).outer.map((p) => ({ x: p.x, y: p.y }));
const doc = (w = 1000, h = 600, more = {}) => ({ ...freshDoc(), boundary: site(w, h), streets: [street('a', [{ x: 0, y: 0 }, { x: 2000, y: 0 }])], ...more });
const rules = loadCombined(defaultPresetIds(freshDoc()));
let n = 0;
const id = () => `b${n++}`;
const PARK = { use: 'park', polygon: rect(900, -110, 1100, -10) }, SHOPS = { use: 'mixed_use', polygon: rect(950, -60, 1050, -10), floor: 1000 };

describe('planning a site as a neighbourhood', () => {
  it('is left to Plot on a new project and off for one saved before it', () => {
    expect(freshDoc().centres.plan).toBe('auto');
    const { centres: _, ...old } = freshDoc();
    expect(migrateDoc(old as never).centres.plan).toBe('off');
    const set = { plan: 'on' as const, skip: ['park' as const], centres: 2, goal: 50, at: { x: 1, y: 2 } };
    expect(migrateDoc({ ...freshDoc(), centres: set } as never).centres).toEqual(set);
  });
  it('shortens the longest block only once the streets are drawn round its blocks', () => {
    const base = freshDoc(), principles = { ...base.principles, midblock: { ...base.principles.midblock, maxBlockLength: 500 } }, planned = [{ id: 'p', item: 'x', use: 'park', ring: site(80, 80) }];
    const limit = (more: object) => blockLimit(doc(1000, 600, { principles, ...more }) as never);
    expect(limit({})).toBe(500);
    expect(limit({ planned })).toBe(200);
    expect(limit({ planned, principles: { ...principles, midblock: { ...principles.midblock, maxBlockLength: 150 } } })).toBe(150);
    expect(limit({ planned, centres: { ...base.centres, plan: 'off' } })).toBe(500);
  });
  it('starts at 16 ha, or where the person asks', () => {
    expect(plansNeighbourhood(doc(400, 399))).toBe(false);
    expect(plansNeighbourhood(doc(400, 401))).toBe(true);
    expect(plansNeighbourhood(doc(100, 100, { centres: { ...freshDoc().centres, plan: 'on' } }))).toBe(true);
    expect(neighbourhoodBrief(doc(400, 399), rules, id)).toEqual([]);
  });
  it('sizes parks, ponds and shops from the site', () => {
    const d = doc(), need = neighbourhoodNeeds(d, rules), per = homesPerHa(d, rules);
    expect(per).toBeGreaterThan(8);
    expect(need.homes).toBe(Math.round(per * 60));
    // 60 ha: the parkland comes out in full, in pieces of at least 0.4 ha, the main one the largest.
    expect(Math.abs(need.parks.reduce((s, a) => s + a, 0) - need.parkland)).toBeLessThan(200);
    expect(Math.min(...need.parks)).toBeGreaterThanOrEqual(4000);
    expect(need.parks[0]).toBe(Math.max(...need.parks));
    expect(need.ponds).toBe(1);
    expect(neighbourhoodNeeds(doc(1100, 1000), rules).ponds).toBe(2);
  });
  it('takes parks the person has drawn off the parkland', () => {
    const drawn = [{ id: 'o', source: 'user', use: 'park', ring: site(100, 100) }], a = neighbourhoodNeeds(doc(), rules), b = neighbourhoodNeeds(doc(1000, 600, { openSpace: drawn }), rules);
    expect(b.drawn).toBeCloseTo(10_000, 6);
    expect(a.parks.reduce((s, x) => s + x, 0) - b.parks.reduce((s, x) => s + x, 0)).toBeCloseTo(10_000, -3);
  });
  it('plans no shops where homes are too few for them', () => {
    const on = { ...freshDoc().centres, plan: 'on' as const }, few = neighbourhoodBrief(doc(300, 200, { centres: on }), rules, id);
    expect(few.some((b) => b.use === 'mixed_use')).toBe(false);
    // The person may ask for them anyway.
    expect(neighbourhoodBrief(doc(300, 200, { centres: { ...on, centres: 1 } }), rules, id).filter((b) => b.use === 'mixed_use')).toMatchObject([{ count: 1 }]);
  });
  it('leaves the person\'s own lines alone, and a use they took off stays off', () => {
    const own = { id: 'mine', use: 'park' as const, count: 1, area: 8000 }, brief = neighbourhoodBrief(doc(1000, 600, { brief: [own], centres: { ...freshDoc().centres, skip: ['stormwater'] } }), rules, id);
    expect(brief.filter((b) => b.use === 'park')).toEqual([own]);
    expect(brief.some((b) => b.use === 'stormwater')).toBe(false);
  });
  it('gives the same lines again, and takes them out when switched off', () => {
    const d = doc(), first = neighbourhoodBrief(d, rules, id), again = neighbourhoodBrief({ ...d, brief: first }, rules, id);
    expect(again).toEqual(first);
    expect(sanitiseBrief(first)).toEqual(first);
    expect(neighbourhoodBrief({ ...d, brief: first, centres: { ...d.centres, plan: 'off' } }, rules, id)).toEqual([]);
  });
  it('gathers the main park and the shops, and spreads the rest', () => {
    const at = { x: 300, y: 300 }, d = doc(1000, 600, { centres: { ...freshDoc().centres, at } }), brief = neighbourhoodBrief(d, rules, id), asks = neighbourhoodAsks({ ...d, brief }, brief, 1500), parks = asks.filter((a) => a.use === 'park');
    expect(parks[0]).toMatchObject({ core: 'centre', near: at });
    expect(parks.slice(1).every((a) => a.core === 'spread' && !a.near)).toBe(true);
    const shops = asks.filter((a) => a.use === 'mixed_use');
    // The place the person chose is for the first centre; any other finds its own.
    expect(shops.every((a) => a.core === 'centre' && (a.near === at) === (a.item === shops[0]!.item))).toBe(true);
    const off = { ...d, centres: { ...d.centres, plan: 'off' as const } };
    expect(neighbourhoodAsks(off, brief, 1500)).toEqual(blockAsks(brief, 1500, 600_000));
  });
});

describe('centres of a project', () => {
  it('are none without shops or a main park, and the plan says so', () => {
    const c = centresOf(doc(), fabric(200), 600)!;
    expect(c.centres).toEqual([]);
    expect(centreReasons(c)).toEqual([{ id: 'none', text: expect.stringMatching(/^The plan has no centre/) }]);
    expect(centresOf(doc(1000, 600, { centres: { ...freshDoc().centres, plan: 'off' } }), fabric(200, { placed: [SHOPS] }), 600)).toBeNull();
  });
  it('are named for what stands there', () => {
    const park = centresOf(doc(), fabric(200, { remnants: [PARK] }), 600)!, shops = centresOf(doc(), fabric(200, { remnants: [PARK], placed: [SHOPS] }), 600)!;
    expect(park.centres.map(centreName)).toEqual(['Main park']);
    expect(shops.centres.map(centreName)).toEqual(['Mixed-use centre']);
    expect(shops.centres[0]).toMatchObject({ floor: 1000 });
    expect(shops.centres[0]!.park).toBeCloseTo(20_000, 3);
    // By hand: about 40 m of the 400 m walk is off the street at the centre; lots are 25 m off it, which is not walked.
    expect(shops.centres[0]!.homes).toBeGreaterThan(65);
    expect(shops.centres[0]!.homes).toBeLessThan(82);
  });
  it('say when they have more shops than homes support', () => {
    const c = centresOf(doc(), fabric(200, { placed: [{ ...SHOPS, floor: 9000 }] }), 600)!;
    expect(centreReasons(c).map((r) => r.id)).toContain('over');
  });
  it('measures the walk to what is on the plan, and says what is not', () => {
    const d = doc(), f = fabric(200, { remnants: [{ use: 'park', polygon: rect(900, -60, 1100, -10) }] }), rows = walkScore(d as never, f, [], centresOf(d, f, 600)), of = (k: string) => rows.find((r) => r.id === k);
    // By hand: lots sit 25 m and the park 10 m off the street, which leaves 365 m along it from the park's corners at 900 and 1100 m: 93 of 200 homes.
    expect(of('park')!.value).toBe('47%');
    expect(of('stop')!.value).toBe('None marked');
    expect(of('detour')!.ok).toBe(true);
    expect(of('courts')).toBeUndefined();
  });
});
