/** What the map says stands round a site (src/geo/surroundings.ts, src/app/surroundings.ts). Every place here is invented. */
import { describe, expect, it } from 'vitest';
import { polygon, type Pt } from '../../src/geometry/index.ts';
import { addOntario, ontarioRequests, readSurroundings, surroundingsQuery } from '../../src/geo/surroundings.ts';
import { classOutside, connections, likelyOutlet, nearestStop, nearWater, sanitiseSurroundings, sidesWithHouses } from '../../src/app/surroundings.ts';
import { suggestAccess } from '../../src/app/access.ts';

// Metres are written as if degrees, so the answer can be read by eye.
const g = (...p: [number, number][]) => p.map(([x, y]) => ({ lon: x, lat: y })), box = (x: number, y: number, w: number, h: number) => g([x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]);
const way = (tags: Record<string, string>, geometry: unknown) => ({ type: 'way', id: 1, tags, geometry }), same = (p: Pt) => p;
const site: Pt[] = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 150 }, { x: 0, y: 150 }];
const answer = { elements: [
  // A row of houses behind the north side, tagged only as buildings, and a barn on its own to the west.
  ...[5, 20, 35, 50, 65, 80, 95, 110, 125, 140, 155, 170, 185].map((x) => way({ building: 'yes' }, box(x, 170, 10, 12))), way({ building: 'yes' }, box(-60, 60, 12, 12)),
  // The road along the south side, a street that ends across from the site, and one that ends at the east side.
  way({ highway: 'secondary', name: 'Main Road' }, g([-100, -15], [100, -15], [300, -15])), way({ highway: 'residential', name: 'Oak Street' }, g([100, -15], [100, -120])), way({ highway: 'residential', name: 'Elm Court' }, g([300, 90], [212, 90])),
  way({ highway: 'footway' }, g([0, 200], [50, 200])), way({ natural: 'water' }, box(-200, 0, 50, 50)),
  { type: 'node', id: 2, tags: { highway: 'bus_stop' }, lat: -20, lon: 60 }, { type: 'node', id: 3, tags: { shop: 'convenience', name: 'Corner' }, lat: -40, lon: 90 },
  { type: 'way', id: 4, tags: { building: 'yes' }, geometry: null }, null, { type: 'node', id: 5, tags: { highway: 'bus_stop' } },
] };
const s = readSurroundings(answer, same, '2026-12-25');

describe('surroundings of a site', () => {
  it('reads buildings, streets and places, and leaves out what is broken', () => {
    expect(s.buildings.map((b) => b.use)).toEqual([...Array.from({ length: 13 }, () => 'house'), 'other']);
    expect(s.streets.map((r) => r.kind)).toEqual(['arterial', 'local', 'local', 'path']);
    expect(s.places.map((p) => p.kind)).toEqual(['stop', 'shop']);
    expect(s.areas.map((a) => a.kind)).toEqual(['water']);
    expect(readSurroundings('nothing', same, '').buildings).toEqual([]);
  });
  it('finds the sides houses line, and not one with a street between', () => {
    expect(sidesWithHouses(site, s)).toEqual([2]);
    const across = { ...s, streets: [...s.streets, { points: [{ x: -50, y: 160 }, { x: 250, y: 160 }], kind: 'local' as const }] };
    expect(sidesWithHouses(site, across)).toEqual([]);
  });
  it('offers a street that ends at the site and the place across from one that ends at the road beside it', () => {
    const c = connections(site, s);
    expect(c.map((x) => x.from).sort()).toEqual(['Elm Court ends here', 'across from Oak Street']);
    expect(c.find((x) => x.from.includes('Oak'))!.at.x).toBeCloseTo(100, 0);
    expect(c.find((x) => x.from.includes('Oak'))!.kind).toBe('arterial');
    expect(c.find((x) => x.from.includes('Elm'))!.at).toEqual({ x: 200, y: 90 });
    const confirmed = [{ id: 'a', at: { x: 200, y: 88 }, externalClass: 'local', movement: 'full' as const }];
    expect(suggestAccess(site, [], null, confirmed, s).map((x) => x.from)).toEqual(['across from Oak Street']);
  });
  it('offers a place on each road beside land no street points at, and two on a long front', () => {
    const farm: Pt[] = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 300 }, { x: 0, y: 300 }];
    const around = readSurroundings({ elements: [way({ highway: 'tertiary', name: 'Line 1' }, g([-300, -12], [900, -12])), way({ highway: 'unclassified', name: 'Side Road' }, g([612, -12], [612, 900]))] }, same, '');
    const got = connections(farm, around);
    expect(got.map((c) => [c.from, c.kind])).toEqual([['on Line 1', 'collector'], ['on Line 1', 'collector'], ['on Side Road', 'local']]);
    expect(got.map((c) => Math.round(c.at.x / 50) * 50)).toEqual([150, 450, 600]);
  });
  it('offers none on natural land kept along the edge, and one for the land each side of it', () => {
    const farm: Pt[] = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 900 }, { x: 0, y: 900 }];
    const around = readSurroundings({ elements: [way({ highway: 'unclassified', name: 'Side Road' }, g([-12, -100], [-12, 1000]))] }, same, '2026-01-01');
    const creek = polygon([{ x: -1, y: 200 }, { x: 301, y: 200 }, { x: 301, y: 260 }, { x: -1, y: 260 }]);
    expect(connections(farm, around).length).toBe(2);
    const got = connections(farm, around, [creek]).map((c) => c.at.y);
    expect(got.length).toBe(3);
    expect(got.filter((y) => y < 180).length).toBe(1);
    expect(got.filter((y) => y > 280).length).toBe(2);
  });
  it('gives the class of the road outside, and the nearest stop', () => {
    expect(classOutside({ x: 50, y: 0 }, s)).toBe('arterial');
    expect(classOutside({ x: 0, y: 100 }, s)).toBeNull();
    expect(nearestStop({ x: 60, y: 0 }, s)!.d).toBeCloseTo(20, 6);
    expect(nearestStop({ x: 0, y: 0 }, null)).toBeNull();
  });
  it('takes streams, wetlands and the authority from the Province, and says how near they are', () => {
    expect(ontarioRequests([{ x: 2, y: 48 }])).toEqual([]);
    expect(ontarioRequests([{ x: -80, y: 44 }]).map((r) => r.layer)).toEqual(['stream', 'water', 'wetland', 'authority']);
    const f = (geometry: unknown, properties = {}) => ({ features: [{ properties, geometry }] });
    const got = addOntario({ ...s, streams: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }] }, [
      { layer: 'stream', json: f({ type: 'LineString', coordinates: [[-50, 75], [250, 75]] }, { OFFICIAL_NAME_LABEL: 'Test Creek' }) },
      { layer: 'wetland', json: f({ type: 'Polygon', coordinates: [[[230, 0], [260, 0], [260, 40], [230, 0]]] }) },
      { layer: 'water', json: null }, { layer: 'authority', json: f(null, { LEGAL_NAME: 'Test Authority' }) },
    ], same);
    expect(got.streams).toEqual([{ points: [{ x: -50, y: 75 }, { x: 250, y: 75 }], name: 'Test Creek' }]);
    expect(got.authority).toBe('Test Authority');
    expect(got.areas.map((a) => a.kind)).toEqual(['water', 'wetland']);
    // The creek crosses the site with neither end in it.
    expect(nearWater(site, got)).toEqual([{ what: 'stream', name: 'Test Creek', d: 0 }, { what: 'wetland', d: 30 }]);
    expect(nearWater(site, null)).toEqual([]);
  });
  it('takes the place on the edge nearest a named stream as the likely outlet, before a closer ditch', () => {
    const near = { ...s, streams: [{ points: [{ x: -5, y: 0 }, { x: -5, y: 150 }] }, { points: [{ x: 0, y: 190 }, { x: 120, y: 170 }, { x: 300, y: 190 }], name: 'Test Creek' }] };
    const at = likelyOutlet(site, near)!, top = Math.max(...site.map((p) => p.y));
    expect(at.name).toBe('Test Creek');
    expect(at.at).toEqual({ x: 120, y: top });
    expect(likelyOutlet(site, { ...near, streams: near.streams.slice(0, 1) })!.at.x).toBe(0);
    expect(likelyOutlet(site, { ...near, streams: [{ points: [{ x: 0, y: 900 }, { x: 200, y: 900 }] }] })).toBeNull();
    expect(likelyOutlet(site, null)).toBeNull();
  });
  it('asks only for a box of the map, and cleans what a saved project holds', () => {
    const q = surroundingsQuery([{ x: -79, y: 44 }, { x: -79.001, y: 44.001 }]);
    expect(q).toContain('way[building]');
    expect(q.length).toBeLessThan(900);
    expect(sanitiseSurroundings(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(sanitiseSurroundings({ read: 'x' })).toBeNull();
    expect(sanitiseSurroundings(undefined)).toBeNull();
  });
});
