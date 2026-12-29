/**
 * Experiments that cannot quietly test less than they set out to (SPEC 26.13).
 *
 * An experiment lists every run it means to make before it makes any. A run that finds no subject, throws, or is never made is
 * a failure of the experiment. Its subject is found by where it is on the site, never by a result such as its area, which the
 * code under test can change. The record says which code, settings, input and environment made the figures, and two records are
 * set side by side only where all but the code are the same.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { polygonArea, pointInPolygon, type Polygon, type Pt } from '../src/geometry/index.ts';

/** The one piece of land at a place. Throws where there is none or more than one, for then the subject is not what was meant. */
export function subjectAt<T extends { polygon: Polygon }>(pieces: readonly T[], at: Pt, what = 'piece'): T {
  const on = pieces.filter((p) => pointInPolygon(at, p.polygon));
  if (on.length === 1) return on[0]!;
  const near = pieces.length ? pieces.map((p) => Math.round(polygonArea(p.polygon))).slice(0, 8).join(', ') : 'none';
  throw new Error(`${on.length ? `${on.length} pieces, not one,` : `No ${what}`} at (${at.x}, ${at.y}). Areas there are: ${near}`);
}

export interface Run<S, R> { id: string; settings: S; /** A mark of everything the run was given to work on, where it says. */ input?: string; result?: R; error?: string; ms?: number }
export interface Code { commit: string; /** A mark for any change since the commit, in any file; null where there is none, or no git to ask. */ changes: string | null; /** A mark of the code itself: two records with the same one come from the same code, whatever their commits. */ files: string }
export interface Experiment<S, R> { name: string; code: Code; environment: Record<string, string>; settings: string; runs: Run<S, R>[]; missing: string[] }

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const sh = (c: string, cwd: string) => { try { return execSync(c, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).toString(); } catch { return ''; } };
export const mark = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);
/** What a figure can come from: the code and the rules, the fixtures, and what installs and builds them. */
const PARTS = ['src', 'rulesets', 'fixtures', 'patterns', 'public', 'schema', 'scripts', 'test', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts'];
const under = (root: string, path: string): string[] => { const at = join(root, path); if (!existsSync(at)) return []; return statSync(at).isDirectory() ? readdirSync(at).sort().flatMap((f) => (f === 'node_modules' ? [] : under(root, `${path}/${f}`))) : [path]; };
/** The commit, any change since, and the code itself. Staged, unstaged and new files all count as changes. */
export function codeVersion(root = ROOT): Code {
  const list = (c: string) => sh(c, root).split('\0').filter(Boolean), read = (f: string) => { try { return `${f}\n${mark(readFileSync(join(root, f), 'latin1'))}`; } catch { return `${f}\nremoved`; } };
  const changed = [...new Set([...list('git diff --name-only -z HEAD'), ...list('git ls-files -z --others --exclude-standard')])].sort();
  return { commit: sh('git rev-parse --short HEAD', root).trim() || 'unknown', changes: changed.length ? mark(changed.map(read).join('\n')) : null, files: mark(PARTS.flatMap((x) => under(root, x)).map(read).join('\n')) };
}
/** What runs the code. Only what was used: a result here says nothing about an engine that is not named. */
export const environment = (): Record<string, string> => ({ runtime: `Node ${process.version}`, engine: `V8 ${process.versions.v8}`, system: `${process.platform} ${process.arch}` });

/** Where a value would not come back from a file as it was: not a number, no end, or nothing at all. A file turns these into null without a word. */
function lost(v: unknown, at = ''): string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${at || 'The result'} is ${v}`;
  if (v === undefined || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') return `${at || 'The result'} is ${typeof v}`;
  if (v instanceof Map || v instanceof Set) return `${at || 'The result'} is a ${v.constructor.name}`;
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { const l = x === undefined && !Array.isArray(v) ? null : lost(x, at ? `${at}.${k}` : k); if (l) return l; }
  return null;
}

/**
 * Makes every run in the list and returns the record. Runs that fail are in it, by name; `complete` turns them into an error.
 * `given` is for the run to hand over what it works on (the project, say), so that the record can tell when that has changed
 * though the settings have not.
 */
export async function experiment<S, R>(name: string, runs: readonly { id: string; settings: S }[], make: (settings: S, id: string, given: (input: unknown) => void) => R | Promise<R>): Promise<Experiment<S, R>> {
  if (!runs.length) throw new Error(`${name}: the list of runs is empty`);
  const twice = runs.find((r, i) => runs.findIndex((x) => x.id === r.id) !== i); if (twice) throw new Error(`${name}: two runs are called ${twice.id}`);
  for (const r of runs) { const l = lost(r.settings, `the settings of ${r.id}`); if (l) throw new Error(`${name}: ${l}, which the record cannot hold`); }
  const settings = mark(JSON.stringify(runs)), code = codeVersion(), done: Run<S, R>[] = [];
  for (const { id, settings: own } of runs) {
    const t = performance.now(), r: Run<S, R> = { id, settings: own };
    try {
      const result = await make(own, id, (input) => { const l = lost(input, 'the input'); if (l) throw new Error(`${l}, which the record cannot hold`); r.input = mark(JSON.stringify(input)); });
      if (result === undefined || result === null) throw new Error('The run gave no result');
      const l = lost(result); if (l) throw new Error(`The result cannot be kept: ${l}`);
      done.push({ ...r, result, ms: Math.round(performance.now() - t) });
    } catch (e) { done.push({ ...r, error: (e instanceof Error ? e.message : String(e)) || 'The run failed and said nothing' }); }
  }
  if (mark(JSON.stringify(runs)) !== settings) throw new Error(`${name}: a run changed the settings`);
  if (codeVersion().files !== code.files) throw new Error(`${name}: the code changed while the runs were made`);
  return { name, code, environment: environment(), settings, runs: done, missing: done.filter((r) => r.error !== undefined).map((r) => r.id) };
}
/** The record, once it holds every run that was meant, once each, with a result, and no other. */
export function complete<S, R>(e: Experiment<S, R>, intended: readonly string[]): Experiment<S, R> {
  if (!intended.length) throw new Error(`${e.name}: no runs were intended`);
  const count = (id: string) => e.runs.filter((r) => r.id === id).length, failed = (r: Run<S, R>) => r.error !== undefined || r.result === undefined || r.result === null;
  const short = intended.filter((id) => !count(id)), bad = e.runs.filter((r) => intended.includes(r.id) && failed(r));
  const out = [...short.map((id) => `${id}: never run`), ...bad.map((r) => `${r.id}: ${r.error ?? 'no result and no reason'}`)];
  if (out.length) throw new Error(`${e.name}: ${out.length} of ${intended.length} intended runs missing. ${out.join('; ')}`);
  const extra = [...new Set(e.runs.map((r) => r.id))].filter((id) => !intended.includes(id)), again = intended.filter((id) => count(id) > 1);
  if (extra.length || again.length) throw new Error(`${e.name}: ${[...extra.map((id) => `${id}: not one of the intended runs`), ...again.map((id) => `${id}: in the record ${count(id)} times`)].join('; ')}`);
  if (!e.code.files) throw new Error(`${e.name}: the record does not say which code made it`);
  return e;
}
/**
 * The earlier run for each run in `now`, once the two records are found to be of one experiment: the same name, and for every
 * run the same settings and the same input, each with a result. Anything else is an error, for a difference would then say
 * nothing about the code. `notes` is what the reader has to know: another engine, the same code twice, an input not recorded.
 */
export function against<S, R>(now: Experiment<S, R>, was: Experiment<S, R>): { runs: { id: string; now: R; was: R }[]; notes: string[] } {
  const wrong: string[] = [], notes: string[] = [], runs: { id: string; now: R; was: R }[] = [];
  if (now.name !== was.name) throw new Error(`These are different experiments: ${now.name} and ${was.name}`);
  complete(now, now.runs.map((r) => r.id));
  const blind: string[] = [];
  for (const r of now.runs) {
    const old = was.runs.filter((x) => x.id === r.id), o = old[0];
    if (!o || old.length > 1) wrong.push(`${r.id}: ${o ? 'there more than once' : 'not there'}`);
    else if (o.result === undefined || o.result === null) wrong.push(`${r.id}: ${o.error ?? 'no result'}`);
    else if (!isDeepStrictEqual(JSON.parse(JSON.stringify(o.settings)), JSON.parse(JSON.stringify(r.settings)))) wrong.push(`${r.id}: made with other settings`);
    else if (o.input && r.input && o.input !== r.input) wrong.push(`${r.id}: made from another input`);
    else { if (!o.input || !r.input) blind.push(r.id); runs.push({ id: r.id, now: r.result!, was: o.result }); }
  }
  if (wrong.length) throw new Error(`${now.name}: the earlier record cannot be compared with. ${wrong.join('; ')}`);
  if (blind.length) notes.push(`Whether the input was the same is not known for: ${blind.join(', ')}`);
  const other = Object.keys({ ...now.environment, ...was.environment }).filter((k) => now.environment[k] !== was.environment[k]);
  if (other.length) notes.push(`Made in another environment: ${other.map((k) => `${k} ${was.environment[k] ?? 'not given'}, now ${now.environment[k] ?? 'not given'}`).join('; ')}`);
  if (was.code.files && was.code.files === now.code.files) notes.push('Both records come from the same code');
  if (!was.code.files) notes.push(`The earlier record gives its commit, ${was.code.commit}, and not a mark of the code itself`);
  return { runs, notes };
}
