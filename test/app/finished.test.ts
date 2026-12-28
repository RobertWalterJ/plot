import { gunzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { ENGINE, find, keep, keyOf, type Finished } from '../../src/app/finished.ts';
import { pack, unpack } from '../../src/app/pack.ts';
import { readProject, writeProject } from '../../src/app/projectFile.ts';
import { unreadLines } from '../../src/app/unread.ts';
import { computeFabric, layoutOf } from '../../src/app/subdivide.ts';
import { fabricRequest } from '../fabricChecks.ts';
import { pt, rect } from '../../src/geometry/index.ts';

const trip = (v: unknown) => unpack(JSON.parse(JSON.stringify(pack(v))));

describe('results written as text come back exactly (SPEC 24.3)', () => {
  it('for any mix of numbers, lists and records (property)', async () => {
    await fc.assert(fc.property(fc.object({ values: [fc.double(), fc.string(), fc.boolean(), fc.constant(null)], maxDepth: 4 }), (v) => {
      const plain = (x: unknown): unknown => (Object.is(x, -0) ? 0 : Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== '__proto__').map(([k, y]) => [k, plain(y)])) : x);
      if (JSON.stringify(v).includes('$plot')) return;
      expect(trip(v)).toEqual(plain(v));
    }));
  });
  it('with grids of levels, maps, sets and limits that are not finite', () => {
    const v = { z: new Float64Array([1.25, NaN, -3]), m: new Map([['a', { k: Infinity }]]), s: new Set([1, 2]), gone: undefined };
    const b = trip(v) as typeof v;
    expect(b.z).toEqual(v.z); expect(b.m).toEqual(v.m); expect(b.s).toEqual(v.s);
  });
  it('an outline two parts share is still one outline', () => { const ring = [pt(0, 0)], b = trip({ a: ring, b: ring }) as { a: unknown; b: unknown }; expect(b.a).toBe(b.b); });
});

const doc = migrateDoc({ ...freshDoc(), mode: 'subdivision', boundary: rect(0, 0, 120, 160).outer, streets: [{ id: 's', points: [pt(60, 0), pt(60, 160)], roadClass: 'local', keep: true }] } as Parameters<typeof migrateDoc>[0]);

describe('a finished plan in a project file', () => {
  const { roads } = layoutOf(doc), fabric = computeFabric(fabricRequest(doc, roads));
  const of = (kind: 'roads' | 'fabric', value: unknown): Finished => ({ kind, key: `${kind}:1`, value, by: 'earlier', at: '2026-01-01' }), plan = { roads: 'roads:1', fabric: 'fabric:1' };
  const text = writeProject(doc, [], [], new Date(), plan, [of('roads', roads), of('fabric', fabric)]);
  it('opens with the same streets and lots, and who laid them out', () => {
    const f = readProject(text), got = (k: string) => f.results.find((r) => r.key === k)!;
    expect(f.plan).toEqual(plan); expect(f.notes).toEqual([]); expect(got('fabric:1').by).toBe('earlier');
    expect(got('fabric:1').value).toEqual(fabric); expect(got('roads:1').value).toEqual(roads);
    expect(fabric.lots.length).toBeGreaterThan(0);
  });
  it('is not shown for a project changed outside Plot, or where part of it is missing', () => {
    const raw = JSON.parse(text);
    expect(readProject(JSON.stringify({ ...raw, doc: { ...raw.doc, maxLotDepth: 50 } }))).toMatchObject({ plan: null, notes: ['The project was changed outside Plot, so it is laid out again.'] });
    // Kept compressed; a file with them in plain text is read the same way.
    const all = JSON.parse(strFromU8(gunzipSync(Buffer.from(raw.finished, 'base64')))) as unknown[];
    expect(readProject(JSON.stringify({ ...raw, finished: undefined, results: all })).plan).not.toBeNull();
    expect(readProject(JSON.stringify({ ...raw, finished: undefined, results: all.slice(0, 1) })).plan).toBeNull();
    expect(readProject(JSON.stringify({ ...raw, finished: raw.finished.slice(0, 400) }))).toMatchObject({ plan: null, notes: [expect.stringMatching(/laid out again/)] });
  });
  it('a file from before finished plans were kept still opens', () => {
    const { mark: _m, plan: _p, finished: _r, by: _b, ...raw } = JSON.parse(text);
    expect(readProject(JSON.stringify({ ...raw, v: 1 }))).toMatchObject({ plan: null, results: [], notes: [] });
  });
  it('a key changes with what was asked and is found again when it has not', async () => {
    const k = keyOf('roads', { a: 1 });
    expect(keyOf('roads', { a: 2 })).not.toBe(k); expect(keyOf('fabric', { a: 1 })).not.toBe(k);
    keep({ kind: 'roads', key: k, value: 7 });
    expect(await find(k)).toMatchObject({ value: 7, by: ENGINE }); expect(await find(keyOf('roads', { a: 2 }))).toBeUndefined();
  });
});

describe('what this version does not know is kept', () => {
  const raw = { ...doc, zoningId: 'elsewhere/by-law', planned: [{ id: 'p', item: 'i', use: 'observatory', ring: rect(10, 10, 60, 50).outer, keep: true, owner: 'Parcel B' }, { id: 'q', item: 'i', use: 'park', ring: [] }], brief: [], mystery: { a: 1 } } as unknown as Parameters<typeof migrateDoc>[0];
  const once = migrateDoc(raw), again = migrateDoc(JSON.parse(JSON.stringify(once)));
  it('its words, its fields and parts that could not be read survive opening and saving', () => {
    expect(once.planned[0]!.use).toBe('undecided');
    expect((once as unknown as { mystery: unknown }).mystery).toEqual({ a: 1 });
    expect(once.unread.find((u) => u.id === 'p')).toMatchObject({ list: 'planned', fields: { use: 'observatory', owner: 'Parcel B' } });
    expect(again.unread).toEqual(once.unread); expect(again.planned).toEqual(once.planned);
    expect(unreadLines(once.unread).map((l) => l.text).join(' ')).toMatch(/elsewhere\/by-law.*observatory.*could not be read/);
  });
  it('a use the person has chosen since stands', () => {
    const d = migrateDoc({ ...once, planned: once.planned.map((p) => ({ ...p, use: 'park' as const })) });
    expect(d.planned[0]!.use).toBe('park');
  });
  it('a clean project has nothing set aside', () => { expect(doc.unread).toEqual([]); });
});
