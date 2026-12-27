import { describe, expect, it } from 'vitest';
import { lineLength, rect, type Pt } from '../../src/geometry/index.ts';
import { classByTraffic } from '../../src/principles/streetClasses.ts';

const pt = (x: number, y: number): Pt => ({ x, y });
// A 600 x 400 m site: a spine from one way in on the west, with three side streets that end.
const site = rect(0, 0, 600, 400);
const line = (id: string, ...points: Pt[]) => ({ id, points, roadClass: 'minor', closed: false });
const lines = [line('spine', pt(0, 200), pt(500, 200)), line('a', pt(150, 20), pt(150, 380)), line('b', pt(330, 20), pt(330, 380)), line('c', pt(500, 20), pt(500, 380))];
const run = (homesPerHa: number, localMax: number, more = {}) => classByTraffic({ site, lines: lines as never, access: [{ id: 'w', at: pt(0, 200), externalClass: 'collector', movement: 'full' }] as never, collector: 'main', load: { homesPerHa, tripsPerHome: 10, localMax, collectorMax: 8000, ...more } });
const total = (ls: readonly { points: readonly Pt[] }[]) => ls.reduce((s, l) => s + lineLength(l.points), 0);

describe('street classes from traffic', () => {
  it('adds up the trips of the homes at the way in', () => {
    // 24 ha at 10 homes is 240 homes and 2,400 trips, all by one way in.
    const { traffic } = run(10, 5000);
    expect(Math.abs(traffic.trips - 2400)).toBeLessThan(120);
    expect(traffic.entry).toBeCloseTo(traffic.trips, 6);
    expect(traffic.entries).toBe(1);
  });
  it('puts no homes on land kept open', () => {
    const { traffic } = classByTraffic({ site, empty: [rect(300, 0, 600, 400)], lines: lines as never, access: [{ id: 'w', at: pt(0, 200), externalClass: 'collector', movement: 'full' }] as never, collector: 'main', load: { homesPerHa: 10, tripsPerHome: 10, localMax: 5000, collectorMax: 8000 } });
    expect(Math.abs(traffic.trips - 1200)).toBeLessThan(60);
  });
  it('leaves a quiet network local', () => {
    expect(run(10, 5000).lines.map((l) => l.roadClass)).toEqual(['minor', 'minor', 'minor', 'minor']);
  });
  it('makes the part of a street that collects the most a collector, cut at a junction, with nothing moved', () => {
    const { lines: out } = run(10, 1200), spine = out.filter((l) => l.id.startsWith('spine'));
    expect(out.filter((l) => l.roadClass === 'main').length).toBeGreaterThan(0);
    expect(out.filter((l) => l.roadClass === 'main').every((l) => l.id.startsWith('spine'))).toBe(true);
    expect(spine[0]!.points[0]).toEqual(pt(0, 200));
    for (const l of spine.slice(1)) expect([150, 330]).toContain(l.points[0]!.x);
    expect(total(out)).toBeCloseTo(total(lines), 6);
  });
  it('gives a local street that links others or meets a way in the class between, and the rest the narrowest', () => {
    const { lines: out } = run(10, 5000, { link: { roadClass: 'link', from: 1000 } });
    expect(Object.fromEntries(out.map((l) => [l.id, l.roadClass]))).toEqual({ spine: 'link', a: 'minor', b: 'minor', c: 'minor' });
  });
  it('counts the ways in a collector each would need', () => {
    expect(run(100, 2500).traffic.entries).toBe(3);
  });
});
