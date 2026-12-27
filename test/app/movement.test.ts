/** Closures in a project: what they change, and what they must leave alone (SPEC 6.15). The site is invented. */
import { describe, expect, it } from 'vitest';
import { polygon, pt } from '../../src/geometry/index.ts';
import type { SiteAccess } from '../../src/app/access.ts';
import { assumptionNotes, assumptionsOf } from '../../src/app/assumptions.ts';
import { bindingFor, centrelinesOf, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { movementOf, movementRows } from '../../src/app/movementOf.ts';
import { useStore } from '../../src/app/store.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import type { Closure } from '../../src/principles/movement.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(500, 0), pt(500, 300), pt(0, 300)];
const base = layoutStreets(SITE, [], 'curvilinear', 'grid').doc;
const access = (id: string, x: number, y: number): SiteAccess => ({ id, at: pt(x, y), externalClass: 'collector', movement: 'full' });
const make = (closures?: Closure[]): Doc => ({
  ...base, accessPoints: [access('a', 250, 0)],
  streets: [{ id: 'ns', points: [pt(250, 0), pt(250, 300)], roadClass: 'major-local', keep: true, ...(closures ? { closures } : {}) }, { id: 'ew', points: [pt(0, 150), pt(500, 150)], roadClass: 'major-local', keep: true }],
});
const lay = (d: Doc) => {
  const roads = computeRoads({ site: polygon([...d.boundary]), streets: centrelinesOf(d.streets), binding: bindingFor(d, d.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: d.lotMix.regular });
  return { roads, fabric: computeFabric(fabricRequest(d, roads, {})) };
};
const shut: Closure[] = [{ id: 'c', at: 0.75, open: ['cycle', 'walk'] }];

describe('a closure in a project', () => {
  const [open, closed] = [make(), make(shut)], [was, now] = [lay(open), lay(closed)];
  it('leaves streets, lots, frontages and every check but traffic as they were', () => {
    expect(now.roads).toEqual(was.roads);
    expect(now.fabric.lots).toEqual(was.fabric.lots);
    expect(now.fabric.remnants).toEqual(was.fabric.remnants);
    expect(now.fabric.network).toEqual(was.fabric.network);
    expect(now.fabric.violations.filter((v) => !v.ruleId.startsWith('road.traffic'))).toEqual(was.fabric.violations.filter((v) => !v.ruleId.startsWith('road.traffic')));
  });
  it('sends cars another way in the traffic estimate, with the same homes', () => {
    // There is one way in, so homes beyond the closure have none.
    expect(was.fabric.traffic!.cutOff).toBe(0);
    expect(now.fabric.traffic!.cutOff).toBeGreaterThan(0);
  });
  it('counts the same homes without a way out as the lots beyond it', () => {
    const r = movementOf(closed, now.roads, now.fabric), of = (m: string) => r.modes.find((x) => x.mode === m)!;
    expect(of('car').cut).toBeGreaterThan(0);
    expect(of('walk').cut).toBe(0);
    for (const id of of('car').cutIds) expect(now.fabric.lots.find((l) => l.id === id)!.polygon.outer.some((p) => p.y > 225)).toBe(true);
    const text = movementRows(closed, r).map((x) => x.text).join(' ');
    expect(text).toMatch(/Cars[^:]*: \d+ homes? with no route/);
    expect(text).not.toMatch(/safer|less traffic|more walking/i);
  });
  it('drives by a rear lane where both streets beside it are closed', () => {
    const st = (id: string, x: number, y: number, X: number, Y: number, closures?: Closure[]) => ({ id, points: [pt(x, y), pt(X, Y)], roadClass: 'major-local', keep: true, ...(closures ? { closures } : {}) });
    const half: Closure[] = [{ id: 'c', at: 0.5, open: ['walk'] }], d: Doc = {
      ...base, boundary: [pt(0, 0), pt(300, 0), pt(300, 180), pt(0, 180)], accessPoints: [access('a', 60, 0)],
      streets: [st('w', 60, 0, 60, 136), st('e', 240, 44, 240, 136), st('s', 60, 44, 240, 44, half), st('n', 60, 136, 240, 136, half)],
      principles: { ...base.principles, lanes: { ...base.principles.lanes, on: true } },
    };
    const { roads, fabric } = lay(d), cut = (lanes: typeof fabric.lanes) => movementOf(d, roads, { ...fabric, lanes }).modes[0]!.cut;
    expect(fabric.lanes.length).toBeGreaterThan(0);
    expect(cut(fabric.lanes)).toBe(0);
    expect(cut([])).toBeGreaterThan(0);
  });
  it('is saved, kept with its street, undone, and listed as something to confirm', () => {
    expect(migrateDoc(JSON.parse(JSON.stringify(closed)) as Doc).streets[0]!.closures).toEqual(shut);
    const st = () => useStore.getState();
    useStore.setState({ doc: { ...open, streets: open.streets.map(({ keep: _, ...s }) => s) } });
    st().setClosures('ns', shut);
    expect(st().doc.streets[0]).toMatchObject({ closures: shut, keep: true });
    st().undo();
    expect(st().doc.streets[0]!.closures).toBeUndefined();
    const a = assumptionsOf(closed, null).filter((x) => x.kind === 'closure');
    expect(a).toHaveLength(1);
    expect(a[0]!.at.y).toBeCloseTo(225, 6);
    expect(assumptionNotes(a).join(' ')).toContain('Street closures to be confirmed by the municipality: Street 1 is closed part way. May pass: cycling, walking.');
  });
});
