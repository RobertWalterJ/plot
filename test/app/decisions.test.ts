/** Fixed, preferred, open and unknown (SPEC 6.10): what each does when the plan is drawn again. The site is invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { centroid, pointInPolygon, polygon, pt, type Pt } from '../../src/geometry/index.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { asDrawn, decisionOf } from '../../src/app/decisionMarks.ts';
import { decisionNotes, decisionsOf, holdPreferred } from '../../src/app/decisions.ts';
import { defaultPresetIds, migrateDoc, moveStreetNode, type Doc } from '../../src/app/docmodel.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { useStore } from '../../src/app/store.ts';
import { layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(560, 0), pt(560, 380), pt(420, 430), pt(0, 430)];
const MAIN = { id: 'k1', points: [pt(250, 0), pt(250, 430)], roadClass: 'major-local', mark: 'preferred' as const, why: 'Hedgerow' };
const PARK: Pt[] = [pt(380, 120), pt(470, 120), pt(470, 220), pt(380, 220)], ACROSS: Pt[] = [pt(200, 150), pt(300, 150), pt(300, 250), pt(200, 250)];
const block = (ring: Pt[], more: object) => ({ planned: [{ id: 'p', item: 'b', use: 'park' as const, ring, ...more }], brief: [{ id: 'b', use: 'park' as const, count: 1, area: 9000 }] });
const base = () => ({ ...layoutStreets(SITE, [], 'curvilinear', 'grid').doc, accessPoints: [{ id: 'a', at: pt(250, 0), externalClass: 'collector', movement: 'full' }], streets: [] }) as Doc;
const propose = (doc: Doc) => { const ids = defaultPresetIds(doc); return curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)); };

/** A block less any suggestion kept beside it: a suggestion changes nothing until it is accepted (SPEC 6.12). */
const asSet = <T extends { offer?: unknown }>({ offer: _, ...b }: T) => b;

describe('drawing the plan again', () => {
  it('leaves a preferred street and block as they are, with their reasons', () => {
    const r = propose({ ...base(), streets: [MAIN], ...block(PARK, { mark: 'preferred', why: 'Beside the woods' }) });
    expect(r.streets.find((s) => s.id === 'k1')).toEqual(MAIN);
    expect(r.planned.filter((b) => b.item === 'b').map(asSet)).toEqual([{ id: 'p', item: 'b', use: 'park', ring: PARK, mark: 'preferred', why: 'Beside the woods' }]);
  }, 60_000);
  it('moves a preferred block that a fixed street runs through, keeps its mark and says how far it went', () => {
    const r = propose({ ...base(), streets: [{ id: 'f', points: MAIN.points, roadClass: 'major-local', keep: true }], ...block(ACROSS, { mark: 'preferred', why: 'Flat land' }) }), all = r.planned.filter((b) => b.item === 'b'), p = all[0]!;
    expect(all).toHaveLength(1);
    expect(p).toMatchObject({ use: 'park', mark: 'preferred', why: 'Flat land' });
    expect(p).not.toHaveProperty('keep');
    const c = centroid(p.ring), was = centroid(ACROSS), away = Math.hypot(c.x - was.x, c.y - was.y);
    expect(pointInPolygon(was, polygon([...p.ring])) || r.notes.some((n) => n.includes(`${Math.round(away)} m away`))).toBe(true);
  }, 60_000);
  it('takes a preferred street off where a fixed block is in the way, and says so', () => {
    const r = propose({ ...base(), streets: [MAIN], ...block(ACROSS, { keep: true }) });
    expect(r.streets.some((s) => s.id === 'k1')).toBe(false);
    expect(r.notes.join(' ')).toContain('Street 1 was preferred and is off the plan: something fixed is in the way.');
    expect(r.planned.find((b) => b.id === 'p')?.ring).toEqual(ACROSS);
  }, 60_000);
  it('holds an unknown block and street exactly, still unknown', () => {
    const street = { ...MAIN, mark: 'unknown' as const, keep: true }, doc = { ...base(), streets: [street], ...block(PARK, { mark: 'unknown', keep: true, why: 'Pond study' }) }, r = propose(doc);
    expect(r.streets.find((s) => s.id === 'k1')).toEqual(street);
    expect(asSet(r.planned.find((b) => b.id === 'p')!)).toEqual(doc.planned[0]);
  }, 60_000);
  it('a preferred street gives way to a fixed one along the same line, not to one it crosses', () => {
    const other = (points: Pt[]) => ({ id: 'f', points, roadClass: 'major-local', keep: true });
    const gone = (points: Pt[]) => holdPreferred({ streets: [MAIN, other(points)], planned: [], openSpace: [] }, () => 20, []).gone;
    expect(gone([pt(0, 200), pt(560, 200)])).toEqual([]);
    expect(gone([pt(255, 0), pt(255, 430)])).toEqual(['k1']);
  });
});

describe('setting a decision', () => {
  const st = useStore.getState;
  beforeEach(() => {
    st().reset();
    st().run('Site', { boundary: SITE, streets: [{ id: 's', points: [pt(100, 0), pt(100, 430)], roadClass: 'major-local' }], ...block(PARK, {}), points: [{ id: 'star', use: 'school', at: pt(50, 50) }],
      openSpace: [{ id: 'o', ring: ACROSS, use: 'conservation', source: 'user' }], accessPoints: [{ id: 'a', at: pt(250, 0), externalClass: 'local', movement: 'full' }] });
  });
  const state = (id: string) => decisionsOf(st().doc).find((r) => r.id === id)!.state;

  it('starts as before: proposed is open, a star preferred, placed land and access fixed', () => {
    expect(['s', 'p', 'star', 'o', 'a'].map(state)).toEqual(['open', 'open', 'preferred', 'fixed', 'fixed']);
  });
  it('goes each way and back, one step to undo each, and moves nothing', () => {
    for (const [kind, id, all] of [['street', 's', ['fixed', 'preferred', 'unknown', 'open']], ['block', 'p', ['fixed', 'preferred', 'unknown', 'open']], ['point', 'star', ['unknown', 'preferred']], ['land', 'o', ['unknown', 'fixed']], ['access', 'a', ['unknown', 'fixed']]] as const) {
      const shape = () => JSON.stringify([st().doc.streets.map((s) => s.points), st().doc.planned.map((p) => p.ring), st().doc.openSpace.map((o) => o.ring)]), was = shape();
      for (const d of all) { st().decide(kind, id, { state: d }); expect(state(id)).toBe(d); }
      expect(shape()).toBe(was);
    }
    st().undo();
    expect(state('a')).toBe('fixed');
  });
  it('does not count as a change to the layout, but any other change does', () => {
    const was = st().doc.streets;
    st().decide('street', 's', { state: 'preferred' });
    st().decide('street', 's', { why: 'Views' });
    expect(st().doc.streets).not.toBe(was);
    expect(asDrawn(st().doc.streets)).toBe(was);
    // The same streets loaded again are a new layout: the drawing was cleared and must be made again.
    expect(asDrawn([...was])).not.toBe(was);
    st().setStreetProps('s', { corner: 12 });
    expect(asDrawn(st().doc.streets)).toBe(st().doc.streets);
  });
  it('moves a fixed block with its shape', () => {
    st().decide('block', 'p', { state: 'fixed' });
    st().startPlacingBlock({ block: 'p' });
    st().placeBlockAt(pt(400, 300));
    expect(st().doc.planned[0]).toMatchObject({ id: 'p', keep: true });
    expect(centroid(st().doc.planned[0]!.ring).x).toBeCloseTo(400, 3);
    expect(centroid(st().doc.planned[0]!.ring).y).toBeCloseTo(300, 3);
  });
  it('keeps the reason until the thing is open again, and through a save', () => {
    st().decide('street', 's', { state: 'unknown' });
    st().decide('street', 's', { why: 'Traffic study' });
    st().decide('block', 'p', { state: 'preferred' });
    const again = migrateDoc(JSON.parse(JSON.stringify(st().doc)));
    expect(decisionsOf(again)).toEqual(decisionsOf(st().doc));
    expect(decisionNotes(decisionsOf(again))).toEqual(['To be settled: Street 1 (Traffic study).', 'Preferred, not final: Park; School, location.']);
    st().decide('street', 's', { state: 'fixed' });
    expect(st().doc.streets[0]).toMatchObject({ keep: true, why: 'Traffic study' });
    st().decide('street', 's', { state: 'open' });
    expect(st().doc.streets[0]).not.toHaveProperty('why');
  });
  it('a street the person moves is fixed, unless they called it preferred', () => {
    const [s] = st().doc.streets;
    expect(decisionOf(moveStreetNode([s!], 's', 0, pt(90, 0))[0]!)).toBe('fixed');
    expect(decisionOf(moveStreetNode([{ ...s!, mark: 'preferred' }], 's', 0, pt(90, 0))[0]!)).toBe('preferred');
  });
});
