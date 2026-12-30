/** What Plot adds without being asked is labelled, listed and can be taken off (SPEC 6.8). The site is invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { rect } from '../../src/geometry/index.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { defaultPresetIds, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { plotAdded } from '../../src/app/decisions.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { useStore } from '../../src/app/store.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { layoutStreets } from '../fabricChecks.ts';

const SITE = rect(0, 0, 640, 520).outer;
// Shops are off: one use to follow at a time.
const SKIP: Doc['centres']['skip'] = ['mixed_use'];
const ask = (): Doc => {
  const d = layoutStreets(SITE, [], 'curvilinear', 'hierarchy').doc as Doc;
  return { ...d, streets: [], planned: [], brief: [], points: [], centres: { ...d.centres, plan: 'auto', skip: SKIP }, accessPoints: [{ id: 'a', at: { x: 320, y: 0 }, externalClass: 'collector', movement: 'full' }] } as Doc;
};
const propose = (doc: Doc) => { const ids = defaultPresetIds(doc); return curvedStreets(doc, findPattern('curvilinear')!, loadCombined(ids), roadClasses(ids)); };

describe('a pond nobody asked for', () => {
  const doc = ask(), r = propose(doc), drawn: Doc = { ...doc, streets: r.streets, planned: r.planned, openSpace: r.openSpace, brief: r.brief, ...(r.frame ? { frame: r.frame } : {}) };
  const st = useStore.getState;
  beforeEach(() => { st().reset(); st().run('Site', drawn); });

  it('is labelled as added by Plot, in the list and in a note', () => {
    expect(doc.brief).toEqual([]);
    expect(r.planned.some((b) => b.use === 'stormwater')).toBe(true);
    expect(r.notes.find((n) => n.startsWith('Added by Plot, for you to keep or remove: '))).toMatch(/pond/);
    expect(plotAdded(drawn).filter((b) => b.use === 'stormwater')).toHaveLength(1);
    // Saved and opened again, it is still marked.
    expect(plotAdded(migrateDoc(JSON.parse(JSON.stringify(drawn)))).some((b) => b.use === 'stormwater')).toBe(true);
  });
  it('is the person\'s once kept: no longer listed as added, and still there', () => {
    st().adoptBrief(plotAdded(st().doc).find((b) => b.use === 'stormwater')!.id);
    expect(plotAdded(st().doc).some((b) => b.use === 'stormwater')).toBe(false);
    expect(st().doc.planned.some((b) => b.use === 'stormwater')).toBe(true);
  });
  it('is off the plan once removed, and does not come back when the streets are drawn again', () => {
    st().removeBrief(plotAdded(st().doc).find((b) => b.use === 'stormwater')!.id);
    expect(st().doc.planned.some((b) => b.use === 'stormwater')).toBe(false);
    const again = propose({ ...st().doc, streets: [] });
    expect([...again.planned, ...again.brief].some((b) => b.use === 'stormwater')).toBe(false);
  }, 60_000);
});
