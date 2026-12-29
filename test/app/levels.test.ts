/** Lists of numbers written small in a project file, and read back to the last digit (SPEC 24.1). */
import { describe, expect, it } from 'vitest';
import { freshDoc } from '../../src/app/docmodel.ts';
import { readLists, writeLists, type NumberList } from '../../src/app/levels.ts';
import { pack, unpack } from '../../src/app/pack.ts';
import { readProject, writeProject } from '../../src/app/projectFile.ts';
import { defaultExportSettings } from '../../src/app/exportPlan.ts';

const ground = Float64Array.from({ length: 4000 }, (_, i) => 100 + Math.sin(i / 90) * 3 + (i % 80) / 37), design = ground.map((z, i) => (i % 5 ? z : z + 0.137)), odd = Float64Array.from([NaN, -0, Infinity, -Infinity, 5e-324, 1 / 3, Number.MAX_VALUE]);
const lists: NumberList[] = [ground, design, odd, Int32Array.from({ length: 500 }, (_, i) => i * 7 - 900), new Float32Array(0), Uint8Array.from([1, 2, 255])];
const bytes = (a: NumberList) => [...new Uint8Array(a.buffer, a.byteOffset, a.byteLength)];
describe('levels written small', () => {
  it('come back bit for bit, whatever they hold', () => { const w = writeLists(lists), r = readLists(w.table, w.bytes); r.forEach((b, i) => expect([...b]).toEqual(bytes(lists[i]!))); });
  it('keep a list that repeats another as its changes', () => { expect(writeLists(lists).table[1]![2]).toBe(2); });
  it('are refused where the table does not fit', () => { const w = writeLists(lists); expect(() => readLists([[ground.byteLength * 9, 8, 0]], w.bytes)).toThrow(/could not be read/); expect(() => readLists([[8, 8, 7]], w.bytes)).toThrow(); });
  it('hold the same through a whole result, and the earlier form still opens', () => {
    const value = { grid: ground, again: ground, holes: odd, name: 'x' }, set: NumberList[] = [], text = JSON.stringify(pack(value, set)), w = writeLists(set);
    const got = unpack(JSON.parse(text), readLists(w.table, w.bytes)) as typeof value; expect(got).toEqual(value); expect(got.again).toBe(got.grid); expect(Object.is(got.holes[1], -0)).toBe(true); expect(unpack(JSON.parse(JSON.stringify(pack(value))))).toEqual(value);
  });
  it('go through a project file with its sheet settings, and take less room there', () => {
    const run = { key: 'grading:1', kind: 'grading' as const, by: 'p', at: '2026-01-01', value: { result: { a: ground, b: design, c: ground.map((z) => z) } } }, sheets = { ...defaultExportSettings(), title: { ...defaultExportSettings().title, project: 'Invented site' } };
    const text = writeProject(freshDoc(), [], [], new Date(0), null, [run], {}, sheets), f = readProject(text); expect(f.results[0]!.value).toEqual(run.value); expect(f.sheets!.title.project).toBe('Invented site');
    expect(text.length).toBeLessThan(JSON.stringify(pack(run.value)).length * 0.6); expect(readProject(writeProject(freshDoc(), [], [])).sheets).toBeNull();
  });
});
