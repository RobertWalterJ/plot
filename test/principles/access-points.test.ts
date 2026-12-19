/**
 * Access points: where the user says the site meets the external road network. The proposer starts its
 * collector from the full-movement points, routes to every other entry point, and proposes nothing when none
 * are given (SPEC 4.4).
 * Site: fixtures/curvilinear-site.json (synthetic).
 */
import { describe, expect, it } from 'vitest';
import { polygon, pt, type Pt } from '../../src/geometry/index.ts';
import { proposeCurvilinear, type AccessPoint, type CurvilinearInput } from '../../src/principles/curvilinear.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { readJson } from '../helpers.ts';
import { NO_ACCESS_NOTE } from '../../src/principles/boundary.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';

const fx = readJson('fixtures/curvilinear-site.json') as { site: number[][] };
const site: Pt[] = fx.site.map(([x, y]) => pt(x!, y!));
const c = findPattern('curvilinear')!.curve!;
const base: CurvilinearInput = {
  site: polygon(site),
  collector: { roadClass: 'major-local', width: 20, minRadius: c.minRadius.collector },
  local: { roadClass: 'minor-local', width: 16.5, minRadius: c.minRadius.local },
  lotDepth: DEFAULTS.lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: 15.25, sway: c.sway,
};

const xs = site.map((p) => p.x), ys = site.map((p) => p.y);
const west = site.reduce((a, p) => (p.x < a.x ? p : a));
const east = site.reduce((a, p) => (p.x > a.x ? p : a));

describe('access points', () => {
  it('proposes nothing when none are given, and says why', () => {
    expect(proposeCurvilinear({ ...base, accessPoints: [] })).toEqual({ centrelines: [], notes: [NO_ACCESS_NOTE] });
    expect(proposeCurvilinear(base)).toEqual({ centrelines: [], notes: [NO_ACCESS_NOTE] });
  });

  it('runs the collector between the two full-movement access points, snapped to the boundary', () => {
    // Off the boundary by a metre: snapped onto it.
    const a: AccessPoint = { at: pt(west.x - 1, west.y), externalClass: 'collector', movement: 'full' };
    const b: AccessPoint = { at: pt(east.x + 1, east.y), externalClass: 'minor-arterial', movement: 'full', minSpacing: 60 };
    // A right-in/right-out access does not set the collector; it gets a street of its own joining the network.
    const riro: AccessPoint = { at: pt((Math.min(...xs) + Math.max(...xs)) / 2, Math.min(...ys)), externalClass: 'collector', movement: 'right-in-right-out' };
    const r = proposeCurvilinear({ ...base, accessPoints: [a, riro, b] });
    const col = r.centrelines[0]!;
    const ends = [col.points[0]!, col.points[col.points.length - 1]!];
    for (const want of [west, east]) expect(Math.min(...ends.map((e) => Math.hypot(e.x - want.x, e.y - want.y)))).toBeLessThan(1e-6);
    expect(r.centrelines.length).toBeGreaterThan(2);
    const riroAt = r.centrelines.flatMap((x) => [x.points[0]!, x.points[x.points.length - 1]!]).filter((e) => Math.hypot(e.x - riro.at.x, e.y - riro.at.y) < 10);
    expect(riroAt.length).toBe(1);
  });
});
