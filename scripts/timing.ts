/**
 * Writes fixtures/timing.json: how long each measurement site takes to lay out, by stage (street proposal, blocks,
 * lot fabric), one site at a time (SPEC Phase 14). Run with nothing else busy: npm run timing (SITES=key,key limits it to
 * some sites; TIMING_FILE=path writes elsewhere). The times depend on the machine, so the file is a reference for
 * comparing changes on one machine, not a test bound. The census (npm run census) is not used for timing: it adds
 * analysis the app never runs. The sites are synthetic (test/measurementSites.ts).
 */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { LARGE_SITES, MEASUREMENT_SITES } from '../test/measurementSites.ts';
import type { StageTimes } from '../test/fabricChecks.ts';
import { PENDING } from '../src/generators/lots/index.ts';

const FILE = process.env.TIMING_FILE ?? 'fixtures/timing.json';

it('writes the timing table', () => {
  const want = process.env.SITES?.split(',');
  let old: Record<string, unknown> = {};
  try { old = (JSON.parse(readFileSync(FILE, 'utf8')) as { sites: Record<string, unknown> }).sites; } catch { /* first run */ }
  const sites: Record<string, unknown> = { ...old };
  // The large sites only when asked for by name (SITES=big): each takes minutes.
  for (const s of [...MEASUREMENT_SITES, ...LARGE_SITES.filter((x) => want?.includes(x.key))]) {
    if (want && !want.includes(s.key)) continue;
    const t: StageTimes = { streets: 0, roads: 0, fabric: 0 };
    const t0 = performance.now();
    const r = s.make({ times: t });
    const total = performance.now() - t0;
    // The first layout the person sees: the same run with the leftover search deferred (SPEC Phase 14).
    const f: StageTimes = { streets: 0, roads: 0, fabric: 0 };
    const t1 = performance.now();
    const q = s.make({ times: f, leftovers: 'defer' });
    const first = performance.now() - t1;
    sites[s.key] = {
      name: s.name, blocks: r.roads.blocks.length, lots: r.fab.lots.length,
      ms: { total: Math.round(total), streets: Math.round(t.streets), blocks: Math.round(t.roads), lots: Math.round(t.fabric) },
      first: { lots: q.fab.lots.length, pending: q.fab.remnants.filter((x) => x.reason === PENDING).length, ms: { total: Math.round(first), lots: Math.round(f.fabric) } },
    };
  }
  writeFileSync(FILE, JSON.stringify({
    source: 'Synthetic: produced by scripts/timing.ts from the measurement sites in test/measurementSites.ts. Machine-dependent; a reference for comparing changes, not a test bound.',
    machine: { cpus: cpus().length, node: process.version },
    sites,
  }, null, 1) + '\n');
});
