/**
 * Experiments that cannot quietly test less than they set out to (SPEC 26.13).
 *
 * An experiment lists every run it means to make before it makes any. A run that finds no subject, throws, or is never made is
 * a failure of the experiment. Its subject is found by where it is on the site, never by a result such as its area, which the
 * code under test can change. The record says which code, settings and environment made the figures.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { polygonArea, pointInPolygon, type Polygon, type Pt } from '../src/geometry/index.ts';

/** The one piece of land at a place. Throws where there is none or more than one, for then the subject is not what was meant. */
export function subjectAt<T extends { polygon: Polygon }>(pieces: readonly T[], at: Pt, what = 'piece'): T {
  const on = pieces.filter((p) => pointInPolygon(at, p.polygon));
  if (on.length === 1) return on[0]!;
  const near = pieces.length ? pieces.map((p) => Math.round(polygonArea(p.polygon))).slice(0, 8).join(', ') : 'none';
  throw new Error(`${on.length ? `${on.length} pieces, not one,` : `No ${what}`} at (${at.x}, ${at.y}). Areas there are: ${near}`);
}

export interface Run<S, R> { id: string; settings: S; result?: R; error?: string; ms?: number }
export interface Experiment<S, R> { name: string; code: ReturnType<typeof codeVersion>; environment: Record<string, string>; settings: string; runs: Run<S, R>[]; missing: string[] }

const sh = (c: string) => { try { return execSync(c, { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).toString().trim(); } catch { return ''; } };
const short = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);
/** The commit, and a mark for any change to the code since: two records of one commit can come from different code. */
export function codeVersion(): { commit: string; changes: string | null } {
  const files = sh('git ls-files -mo --exclude-standard src test scripts data rulesets fixtures package-lock.json vite.config.ts').split('\n').filter(Boolean).sort();
  return { commit: sh('git rev-parse --short HEAD') || 'unknown', changes: files.length ? short(files.map((f) => { try { return f + readFileSync(f, 'utf8'); } catch { return `${f} removed`; } }).join('\n')) : null };
}
/** What runs the code. Only what was used: a result here says nothing about an engine that is not named. */
export const environment = (): Record<string, string> => ({ runtime: `Node ${process.version}`, engine: `V8 ${process.versions.v8}`, system: `${process.platform} ${process.arch}` });

/** Makes every run in the list and returns the record. Runs that fail are in it, by name; `complete` turns them into an error. */
export async function experiment<S, R>(name: string, runs: readonly { id: string; settings: S }[], make: (settings: S, id: string) => R | Promise<R>): Promise<Experiment<S, R>> {
  if (!runs.length) throw new Error(`${name}: the list of runs is empty`);
  const twice = runs.find((r, i) => runs.findIndex((x) => x.id === r.id) !== i); if (twice) throw new Error(`${name}: two runs are called ${twice.id}`);
  const done: Run<S, R>[] = [];
  for (const r of runs) {
    const t = performance.now();
    try { const result = await make(r.settings, r.id); if (result === undefined || result === null) throw new Error('The run gave no result'); done.push({ ...r, result, ms: Math.round(performance.now() - t) }); }
    catch (e) { done.push({ ...r, error: e instanceof Error ? e.message : String(e) }); }
  }
  return { name, code: codeVersion(), environment: environment(), settings: short(JSON.stringify(runs)), runs: done, missing: done.filter((r) => r.error !== undefined).map((r) => r.id) };
}
/** The record, once every run that was meant is in it. */
export function complete<S, R>(e: Experiment<S, R>, intended: readonly string[]): Experiment<S, R> {
  const out = [...intended.filter((id) => !e.runs.some((r) => r.id === id)).map((id) => `${id}: never run`), ...e.runs.filter((r) => r.error !== undefined).map((r) => `${r.id}: ${r.error}`)];
  if (out.length) throw new Error(`${e.name}: ${out.length} of ${intended.length} intended runs missing. ${out.join('; ')}`);
  return e;
}
