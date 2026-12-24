/** Lots under the by-laws of other municipalities: how width is measured, wider end lots, and partitions. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { closestOnSegment, difference, polygon, polygonArea, pt, totalArea } from '../../src/geometry/index.ts';
import { lotFrontageAtSetback, lotFrontageBy } from '../../src/generators/lots/frontage.ts';
import { fabricFaults } from '../../src/generators/lots/validity.ts';
import { resolve, resolveIfApplicable } from '../../src/rules/index.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

const VAUGHAN = loadCombined(['vaughan-001-2021']);

/** A lot 30 m deep, `front` wide at the street and `rear` wide at the back, its back line moved `shift` along. */
const lot = (front: number, rear: number, shift = 0) => {
  const a = pt(0, 0), b = pt(front, 0), c = pt((front + rear) / 2 + shift, 30), d = pt((front - rear) / 2 + shift, 30);
  return { g: polygon([a, b, c, d]), front: [a, b], rear: [c, d] };
};

describe('lot width by the by-law\'s own rule', () => {
  it('agrees for a square lot, however it is measured', () => {
    const l = lot(12, 12);
    expect(lotFrontageBy(l.g, l.front, l.rear, { at: 7.5, chord: true })).toBeCloseTo(12, 6);
    expect(lotFrontageBy(l.g, l.front, l.rear, { at: 7.5 })).toBeCloseTo(12, 6);
  });

  it('measures a pie-shaped lot parallel to its front chord', () => fc.assert(fc.property(
    fc.double({ min: 5, max: 14, noNaN: true }), fc.double({ min: 15, max: 30, noNaN: true }), fc.double({ min: -8, max: 8, noNaN: true }), fc.double({ min: 1, max: 12, noNaN: true }),
    (front, rear, shift, at) => {
      const l = lot(front, rear, shift);
      expect(lotFrontageBy(l.g, l.front, l.rear, { at, chord: true })).toBeCloseTo(front + ((rear - front) * at) / 30, 4);
    }), { numRuns: 100, seed: 3 }));

  it('gives a leaning pie lot less by the centreline method than along the chord', () => {
    const l = lot(8, 20, 8);
    expect(lotFrontageAtSetback(l.g, l.front, l.rear, 6).frontage).toBeLessThan(lotFrontageBy(l.g, l.front, l.rear, { at: 6, chord: true }));
  });
});

describe.each(['kitchener-2019-051', 'clarington-84-63', 'vaughan-001-2021'])('the 10 ha grid under %s', (zoning) => {
  const r = MEASUREMENT_SITES.find((s) => s.key === 'g10')!.make({ zoning });

  it('fills every block exactly, with no gap and no overlap', () => {
    const pieces = [...r.fab.lots.map((l) => l.polygon), ...r.fab.remnants.map((x) => x.polygon)], blocks = totalArea(r.roads.blocks);
    // Clipper keeps coordinates on a 1e-6 m lattice: the same bound as the lot fabric test on a whole site.
    expect(Math.abs(pieces.reduce((s, p) => s + polygonArea(p), 0) - blocks)).toBeLessThan(0.05);
    expect(totalArea(difference(r.roads.blocks, pieces))).toBeLessThan(0.05);
  });

  it('draws only lots that meet the by-law or are flagged, in zones the by-law has', () => {
    expect(fabricFaults(r.fab.lots, r.roads.row).filter((f) => !f.review)).toEqual([]);
    for (const l of r.fab.lots) if (l.status === 'pass') expect(l.violations.filter((v) => !v.unconfirmed)).toEqual([]);
    expect(r.fab.lots.some((l) => l.zone === 'RD')).toBe(false);
  });

  it('cuts lots at the by-law minimum, and leaves no attached home without a house plan', () => {
    const inside = r.fab.lots.filter((l) => l.kind === 'detached' && !l.corner);
    expect(Math.min(...inside.map((l) => l.frontage - l.requirements['frontage']!.value))).toBeLessThan(0.05);
    // At most one: a lone pair where the land left over is too short for another lot.
    expect(r.fab.lots.filter((l) => l.kind !== 'detached' && l.review?.startsWith('No house')).length).toBeLessThanOrEqual(1);
  });

  it('makes the end lots of a townhouse row wider where asked', () => {
    const rows = r.fab.lots.filter((l) => l.kind === 'townhouse'), ends = rows.filter((l) => l.wideEnd);
    if (zoning.startsWith('kitchener')) { expect(ends.length).toBeGreaterThan(0); for (const l of ends) expect(l.frontage).toBeGreaterThan(9.99); } else expect(ends).toEqual([]);
  });
});

describe('Vaughan lots on a rear lane or beside a walkway', () => {
  const r = MEASUREMENT_SITES.find((s) => s.key === 'g10')!.make({ zoning: 'vaughan-001-2021', lanes: true }), line = (l: (typeof r.fab.lots)[number], f: (x: (typeof l.lines)[number]) => boolean) => l.lines.filter(f);

  const walked = MEASUREMENT_SITES.find((s) => s.key === 'h10')!.make({ zoning: 'vaughan-001-2021', walkways: true });

  it('asks the deeper rear yard of the lots that back onto a lane, and only of those', () => {
    const laned = r.fab.lots.filter((l) => l.lines.some((x) => x.lane)), others = r.fab.lots.filter((l) => !laned.includes(l)), rear = (zone: string, kind: string, lane: boolean) => resolve(VAUGHAN, 'lot.setback.rear.min', { zone, typology: kind, lane }).value;
    expect(laned.length).toBeGreaterThan(10);
    for (const [list, lane] of [[laned, true], [others, false]] as const) for (const l of list) expect(l.requirements['rear']!.value).toBe(rear(l.zone, l.kind, lane));
  });

  it('draws only lots that meet the by-law or are flagged', () => {
    expect(fabricFaults(r.fab.lots, r.roads.row).filter((f) => !f.review)).toEqual([]);
  });

  it('keeps the side yard beside a walkway at the by-law width', () => {
    const edges = walked.fab.walkways.flatMap((w) => w.polygon).flatMap((g) => g.outer.map((a, i) => [a, g.outer[(i + 1) % g.outer.length]!] as const));
    const onWalk = walked.fab.lots.flatMap((l) => line(l, (x) => x.role === 'interiorSide' && edges.some(([a, b]) => closestOnSegment(pt((x.a.x + x.b.x) / 2, (x.a.y + x.b.y) / 2), a, b).dist < 0.05)).map((x) => ({ l, x })));
    for (const { l, x } of onWalk) expect(x.setback).toBe(resolveIfApplicable(VAUGHAN, 'lot.setback.walkway.min', { zone: l.zone, typology: l.kind })?.value ?? l.requirements['side']!.value);
    expect(onWalk.some(({ x }) => x.setback === 3.5)).toBe(true);
  });
});
