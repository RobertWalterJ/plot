/**
 * The 11 measurement sites the lot cutter is judged on (docs/proposals/decision.md). All synthetic: the Sample suburb
 * and the 10 ha site come from src/app/sample.ts, the curvilinear sites from fixtures/curvilinear-*.json, and the
 * rectangle and trapezoid sites are invented here, each with one invented full-movement access point.
 */
import { pt, type Pt } from '../src/geometry/index.ts';
import { SAMPLE_SUBDIVISION_ACCESS, SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBURB_ACCESS, SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS } from '../src/app/sample.ts';
import { runLayout, type Layout, type RunOptions } from './fabricChecks.ts';
import { fixtureAccess, readJson } from './helpers.ts';

const ring = (f: string): Pt[] => (readJson(f) as { site: number[][] }).site.map(([x, y]) => pt(x!, y!));
/** A point a share `t` of the way along edge `i` of a ring. */
const along = (r: readonly Pt[], i: number, t: number): Pt => { const a = r[i % r.length]!, b = r[(i + 1) % r.length]!; return pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); };
const RECT = [pt(0, 0), pt(320, 0), pt(320, 240), pt(0, 240)];
const TRAPEZOID = [pt(0, 0), pt(320, 0), pt(320, 217), pt(0, 268)];
const oneAccess = (r: readonly Pt[], edge: number) => [{ id: 'a0', at: along(r, edge, 0.25), externalClass: 'major-local', movement: 'full' }] as never;

export const MEASUREMENT_SITES: { key: string; name: string; make: (o?: RunOptions) => Layout }[] = [
  { key: 'suburb', name: 'Sample suburb', make: (t) => runLayout(SAMPLE_SUBURB_SITE, SAMPLE_SUBURB_STREETS as never, 'curvilinear', undefined, undefined, t) },
  { key: 'curv', name: 'curvilinear-site', make: (t) => runLayout(ring('fixtures/curvilinear-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-site.json'), t) },
  { key: 'L', name: 'curvilinear-l-site', make: (t) => runLayout(ring('fixtures/curvilinear-l-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-l-site.json'), t) },
  { key: 'narrow', name: 'curvilinear-narrow-site', make: (t) => runLayout(ring('fixtures/curvilinear-narrow-site.json'), 'propose', 'curvilinear', undefined, fixtureAccess('fixtures/curvilinear-narrow-site.json'), t) },
  { key: 'h10', name: '10 ha site, hierarchy', make: (t) => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'hierarchy', SAMPLE_SUBDIVISION_ACCESS, t) },
  { key: 'g10', name: '10 ha site, grid', make: (t) => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'grid', SAMPLE_SUBDIVISION_ACCESS, t) },
  { key: 'c10', name: '10 ha site, cluster', make: (t) => runLayout([...SAMPLE_SUBDIVISION_SITE], 'propose', 'curvilinear', 'cluster', SAMPLE_SUBDIVISION_ACCESS, t) },
  { key: 'gS', name: 'Sample suburb, grid', make: (t) => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'grid', SAMPLE_SUBURB_ACCESS, t) },
  { key: 'cS', name: 'Sample suburb, cluster', make: (t) => runLayout(SAMPLE_SUBURB_SITE, 'propose', 'curvilinear', 'cluster', SAMPLE_SUBURB_ACCESS, t) },
  { key: 'rect', name: 'rectangle, one access', make: (t) => runLayout(RECT, 'propose', 'curvilinear', 'hierarchy', oneAccess(RECT, 1), t) },
  { key: 'trap', name: 'trapezoid, one access', make: (t) => runLayout(TRAPEZOID, 'propose', 'curvilinear', 'hierarchy', oneAccess(TRAPEZOID, 2), t) },
];

/**
 * Sites at the size of large greenfield subdivisions (about 150 acres), for timing only (scripts/timing.ts): too slow
 * for the regular suite. Synthetic (fixtures/large-site.json).
 */
export const LARGE_SITES: typeof MEASUREMENT_SITES = [
  { key: 'big', name: 'large-site (about 59 ha, 147 acres), hierarchy', make: (t) => runLayout(ring('fixtures/large-site.json'), 'propose', 'curvilinear', 'hierarchy', fixtureAccess('fixtures/large-site.json'), t) },
  { key: 'bigGrid', name: 'large-site (about 59 ha, 147 acres), grid', make: (t) => runLayout(ring('fixtures/large-site.json'), 'propose', 'curvilinear', 'grid', fixtureAccess('fixtures/large-site.json'), t) },
];
