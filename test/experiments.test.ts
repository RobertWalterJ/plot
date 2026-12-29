import { describe, expect, it } from 'vitest';
import { rect } from '../src/geometry/index.ts';
import { complete, experiment, subjectAt } from './experiments.ts';

const land = [{ id: 'west', polygon: rect(0, 0, 40, 30) }, { id: 'east', polygon: rect(40, 0, 60, 30) }];
const RUNS = [{ id: 'west', settings: { at: { x: 10, y: 10 } } }, { id: 'east', settings: { at: { x: 50, y: 10 } } }], IDS = RUNS.map((r) => r.id);

describe('an experiment', () => {
  it('knows its subject by place, whatever its size has become', () => {
    expect(subjectAt(land, { x: 10, y: 10 }).id).toBe('west');
    expect(subjectAt([{ id: 'west', polygon: rect(0, 0, 12, 30) }, { id: 'new', polygon: rect(12, 0, 60, 30) }], { x: 10, y: 10 }).id).toBe('west');
  });
  it('fails where its subject is gone, and does not carry on', async () => {
    const e = await experiment('two blocks', RUNS, ({ at }) => subjectAt(land.slice(0, 1), at).id);
    expect(e.runs.map((r) => r.result ?? 'none')).toEqual(['west', 'none']);
    expect(e.missing).toEqual(['east']);
    expect(() => complete(e, IDS)).toThrow(/1 of 2 intended runs missing. east: No piece at \(50, 10\)/);
  });
  it('fails where a run was never made, gave nothing, or two share a name', async () => {
    expect(() => complete({ ...{ name: 'x', code: { commit: '', changes: null }, environment: {}, settings: '', missing: [] }, runs: [] }, ['west'])).toThrow(/west: never run/);
    const e = await experiment('nothing', RUNS, () => null); expect(e.missing).toEqual(IDS);
    await expect(experiment('twice', [RUNS[0]!, RUNS[0]!], () => 1)).rejects.toThrow(/two runs are called west/);
    await expect(experiment('empty', [], () => 1)).rejects.toThrow(/empty/);
  });
  it('fails where a place is in two pieces', () => { expect(() => subjectAt([...land, land[0]!], { x: 10, y: 10 })).toThrow(/2 pieces, not one/); });
  it('says which code, settings and environment made it', async () => {
    const e = complete(await experiment('two blocks', RUNS, ({ at }) => subjectAt(land, at).id), IDS);
    expect(e.code.commit).toMatch(/^([0-9a-f]{7,}|unknown)$/); // Unknown outside a git checkout, and said so. expect(e.environment.runtime).toBe(`Node ${process.version}`); expect(e.settings).toMatch(/^[0-9a-f]{12}$/);
  });
});
