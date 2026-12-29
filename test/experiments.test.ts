import { describe, expect, it } from 'vitest';
import { rect } from '../src/geometry/index.ts';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { against, codeVersion, complete, experiment, subjectAt, type Experiment } from './experiments.ts';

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
    expect(() => complete({ ...{ name: 'x', code: { commit: '', changes: null, files: 'x' }, environment: {}, settings: '', missing: [] }, runs: [] }, ['west'])).toThrow(/west: never run/);
    const e = await experiment('nothing', RUNS, () => null); expect(e.missing).toEqual(IDS);
    await expect(experiment('twice', [RUNS[0]!, RUNS[0]!], () => 1)).rejects.toThrow(/two runs are called west/);
    await expect(experiment('empty', [], () => 1)).rejects.toThrow(/empty/);
  });
  it('fails where a place is in two pieces', () => { expect(() => subjectAt([...land, land[0]!], { x: 10, y: 10 })).toThrow(/2 pieces, not one/); });
  it('says which code, settings and environment made it', async () => {
    const e = complete(await experiment('two blocks', RUNS, ({ at }) => subjectAt(land, at).id), IDS);
    // The commit is unknown outside a git checkout, and said so. The mark of the code itself is there either way.
    expect(e.code.commit).toMatch(/^([0-9a-f]{7,}|unknown)$/);
    expect(e.code.files).toMatch(/^[0-9a-f]{12}$/);
    expect(e.environment.runtime).toBe(`Node ${process.version}`);
    expect(e.settings).toMatch(/^[0-9a-f]{12}$/);
  });
  it('fails where a figure would be lost in the file: not a number, no end, or missing from a list', async () => {
    for (const [bad, says] of [[NaN, /result is NaN/], [{ land: { gap: [1, Infinity] } }, /land\.gap\.1 is Infinity/], [[1, undefined], /1 is undefined/], [new Map([[1, 2]]), /is a Map/]] as const) { const e = await experiment('figures', RUNS.slice(0, 1), () => bad as unknown); expect(e.runs[0]!.error).toMatch(says); }
    await expect(experiment('settings', [{ id: 'a', settings: { width: NaN } }], () => 1)).rejects.toThrow(/settings of a\.width is NaN/);
    expect((await experiment('silent', RUNS.slice(0, 1), () => { throw new Error(''); })).missing).toEqual(['west']);
  });
  it('fails where the record holds a run without result or reason, one that was not meant, or one twice', async () => {
    const e = await experiment('two blocks', RUNS, ({ at }) => subjectAt(land, at).id), but = (runs: typeof e.runs) => () => complete({ ...e, runs }, IDS), [w, x] = [e.runs[0]!, e.runs[1]!];
    expect(but([w, { id: 'east', settings: x.settings }])).toThrow(/east: no result and no reason/); expect(but([w, x, { ...x, id: 'north' }])).toThrow(/north: not one of the intended/); expect(but([w, x, x])).toThrow(/east: in the record 2 times/); expect(() => complete(e, [])).toThrow(/no runs were intended/);
    expect(() => complete({ ...e, code: { ...e.code, files: '' } }, IDS)).toThrow(/which code/);
  });
  it('fails where a run changes the settings of the others', async () => { const runs = RUNS.map((r) => ({ ...r, settings: { ...r.settings, n: 1 } })); await expect(experiment('spoiled', runs, (s) => ++s.n)).rejects.toThrow(/changed the settings/); });
});

describe('two records side by side', () => {
  const make = (w = 40, runs = RUNS) => experiment('two blocks', runs, ({ at }, _, given) => { const l = [{ polygon: rect(0, 0, w, 30) }, { polygon: rect(w, 0, 60, 30) }]; given(l); return subjectAt(l, at).polygon.outer.length; });
  it('are compared run by run where only the code can differ', async () => {
    const [a, b] = [await make(), await make()]; expect(against(b, a)).toEqual({ runs: IDS.map((id) => ({ id, now: 4, was: 4 })), notes: ['Both records come from the same code'] });
    // From a file, as it is in use. An earlier record may hold more runs than are asked for now.
    expect(against(await make(40, RUNS.slice(0, 1)), JSON.parse(JSON.stringify(a)) as typeof a).runs).toHaveLength(1);
  });
  it('are refused where the experiment, the settings or the input was another, or a run failed', async () => {
    const a = await make(), was = (x: object): Experiment<(typeof RUNS)[0]['settings'], number> => ({ ...a, ...x }), first = (x: object) => was({ runs: [{ ...a.runs[0]!, ...x }, a.runs[1]!] });
    expect(() => against(a, was({ name: 'other' }))).toThrow(/different experiments/); expect(() => against(a, first({ settings: { at: { x: 11, y: 10 } } }))).toThrow(/west: made with other settings/); expect(() => against(a, first({ result: undefined, error: 'No piece' }))).toThrow(/west: No piece/); expect(() => against(a, was({ runs: a.runs.slice(1) }))).toThrow(/west: not there/);
    const wider = await make(41); expect(wider.settings).toBe(a.settings); expect(() => against(wider, a)).toThrow(/west: made from another input; east: made from another input/);
  });
  it('say what the reader has to know of the other', async () => {
    const a = await make(), old = { ...a, environment: { ...a.environment, runtime: 'Node v1' }, code: { commit: 'abc1234', changes: null } as never, runs: a.runs.map(({ input: _, ...r }) => r) }, { notes } = against(a, old);
    expect(notes).toHaveLength(3); expect(notes.join()).toMatch(/not known for: west, east.*runtime Node v1, now Node.*abc1234/s);
  });
});

describe('the mark of the code', () => {
  it('changes with any file that can change a figure, staged or not, and with nothing else', () => {
    // A small checkout of its own.
    const dir = mkdtempSync(join(tmpdir(), 'plot-code-')), git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'pipe' }), put = (f: string, t: string) => writeFileSync(join(dir, f), t);
    try {
      for (const d of ['src', 'rulesets', 'docs']) mkdirSync(join(dir, d));
      for (const f of ['src/a.ts', 'rulesets/r.json', 'package.json', 'docs/d.md']) put(f, '{}');
      const read = () => codeVersion(dir);
      const none = read(); expect(none.commit).toBe('unknown'); expect(none.files).toMatch(/^[0-9a-f]{12}$/);
      git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'one'); const one = read(); expect(one).toMatchObject({ changes: null, files: none.files }); expect(one.commit).toMatch(/^[0-9a-f]{7,}$/);
      const seen = new Set([one.files]);
      put('src/a.ts', '1'); let v = read(); expect(v.changes).not.toBeNull(); expect(seen.has(v.files)).toBe(false); seen.add(v.files); const loose = v;
      git('add', '-A'); expect(read()).toEqual(loose); // Staged is a change as much as not.
      put('package.json', '1'); v = read(); expect(seen.has(v.files)).toBe(false); expect(v.changes).not.toBe(loose.changes); seen.add(v.files);
      put('rulesets/new.json', '1'); v = read(); expect(seen.has(v.files)).toBe(false); put('docs/d.md', '1'); expect(read().files).toBe(v.files);
      git('add', '-A'); git('commit', '-qm', 'two'); const two = read(); expect(two).toMatchObject({ changes: null, files: v.files }); expect(two.commit).not.toBe(one.commit);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);
});

describe('the property tests', () => {
  it('are all waited for, so that one that fails fails its own test', () => {
    // fast-check gives a failure back as a promise. One nobody waits for ends the run with an error, but its own test is marked as passed.
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
    const loose = files(fileURLToPath(new URL('.', import.meta.url))).flatMap((f) => { const t = readFileSync(f, 'utf8'); return [...t.matchAll(/(?<!(?:await|return|=>)\s*)\bfc\.(?:assert|check)\(/g)].map((m) => `${f}:${t.slice(0, m.index).split('\n').length}`); });
    expect(loose).toEqual([]);
  });
});
