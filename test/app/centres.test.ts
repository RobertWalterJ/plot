import { describe, expect, it } from 'vitest';
import { centreName, centreReasons, centresOf, oneMore, walkScore } from '../../src/app/centres.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { rect } from '../../src/geometry/index.ts';

const street = (id: string, points: { x: number; y: number }[]) => ({ id, points, roadClass: 'local', rowWidth: 20 });
const lots = (n: number, gap: number) => Array.from({ length: n }, (_, i) => ({ polygon: rect(i * gap, 10, i * gap + gap - 1, 40), units: 1 }));
const fabric = (n: number, gap = 10) => ({ lots: lots(n, gap), massings: [], placed: [], walkways: [], remnants: [], openSpace: [] }) as never;
const doc = (len: number, centres = {}) => ({ ...freshDoc(), streets: [street('a', [{ x: 0, y: 0 }, { x: len, y: 0 }])], centres: { on: true, own: null, shops: null, goal: null, ...centres } }) as never;

describe('centres of a project', () => {
  it('are on for a new project and off for one saved before them', () => {
    expect(freshDoc().centres.on).toBe(true);
    const { centres: _, ...old } = freshDoc();
    expect(migrateDoc(old as never).centres).toEqual({ on: false, own: null, shops: null, goal: null });
    expect(migrateDoc({ ...freshDoc(), centres: { on: true, own: [{ x: 1, y: 2 }], shops: 2, goal: 50 } } as never).centres).toEqual({ on: true, own: [{ x: 1, y: 2 }], shops: 2, goal: 50 });
  });
  it('are left out when switched off', () => {
    expect(centresOf(doc(2000, { on: false }), fabric(200), 600)).toBeNull();
  });
  it('names the main centre, and says shops are what limits them', () => {
    const many = centresOf(doc(2000), fabric(200), 6000)!, few = centresOf(doc(2000), fabric(200), 100)!;
    expect(centreName(many, 0)).toBe('Main centre');
    expect(few.centres.length).toBeGreaterThan(1);
    expect(few.centres.every((_, i) => centreName(few, i) === 'Local square')).toBe(true);
    expect(centreReasons(few)[0]).toMatchObject({ id: 'shops', text: expect.stringContaining('less than the') });
    expect(few.share).toBe(many.share);
  });
  it('keeps the places the person set, and adds one where it brings the most homes', () => {
    const c = centresOf(doc(2000, { own: [{ x: 200, y: 0 }] }), fabric(200), 600)!;
    expect(c.centres.map((x) => x.at)).toEqual([{ x: 200, y: 0 }]);
    expect(centreReasons(c).some((r) => r.id === 'spread')).toBe(true);
    expect(oneMore(c)!.x).toBeGreaterThan(900);
    const none = centresOf(doc(2000, { own: [] }), fabric(200), 600)!;
    expect(none.centres).toHaveLength(0);
    expect(centreReasons(none)[0]!.text).toMatch(/^No centres on the plan/);
    expect(oneMore(none)).not.toBeNull();
  });
  it('says a small site is part of a larger neighbourhood, and still lets one be added', () => {
    const c = centresOf(doc(400), fabric(40), 100)!;
    expect(c.centres).toHaveLength(0);
    expect(centreReasons(c)[0]!.text).toContain('part of a larger neighbourhood');
    expect(oneMore(c)).not.toBeNull();
  });
  it('measures the walk to what is on the plan, and says what is not', () => {
    const d = doc(2000), f = { ...(fabric(200) as object), remnants: [{ use: 'park', polygon: rect(900, -60, 1100, -10) }] } as never, rows = walkScore(d, f, [], centresOf(d, f, 600)), of = (id: string) => rows.find((r) => r.id === id);
    // By hand: lots sit 25 m and the park 10 m off the street, which leaves 365 m along it from the park's corners at 900 and 1100 m: 93 of 200 homes.
    expect(of('park')!.value).toBe('47%');
    expect(of('stop')!.value).toBe('None marked');
    expect(of('detour')!.ok).toBe(true);
    expect(of('courts')).toBeUndefined();
  });
});
