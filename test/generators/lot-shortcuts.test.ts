/**
 * The lot cutter's shortcuts (SPEC Phase 14) must give the answer the long way gives. Each test here tries to make the
 * two differ: a shortcut that turned down a legal lot, or kept an unlawful one, would show as a mismatch.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { difference, offset, polygonArea, pt, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { collapseShortEdges, partitionCheck, partitionHolds } from '../../src/generators/lots/cells.ts';
import { blockStrips, blockStripsFresh, stripsKey, type StripSettings } from '../../src/generators/lots/cutter.ts';
import { lotFailsGate, lotFaults } from '../../src/generators/lots/validity.ts';
import { LOT_STORE } from '../../src/generators/lots/index.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

/** A street along the south side of every test lot. */
const street: Polygon[] = [{ outer: [pt(-80, -20), pt(200, -20), pt(200, 0), pt(-80, 0)], holes: [] }];

/** A small repeatable generator (no Math.random: the same lots every run). */
const rand = (seed: number) => { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };

describe('the gate that stops at the first fault', () => {
  it('fails exactly the lots that have a fault, envelope given or made on demand', async () => {
    let failed = 0, passed = 0, spared = 0;
    await fc.assert(fc.property(fc.integer({ min: 0, max: 1e6 }), (seed) => {
      const r = rand(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
      const w = 2 + r() * 24, d = 4 + r() * 56, lift = r() < 0.15 ? r() * 2 : 0, x0 = r() * 40;
      // A lot on the street, then made worse in the ways the cutter's leftovers are: jogs, notches, a taper, a doubled
      // point, a fold.
      let ring: Pt[] = [pt(x0, lift), pt(x0 + w, lift), pt(x0 + w, d), pt(x0, d)];
      const edits = Math.floor(r() * 4);
      for (let k = 0; k < edits; k++) {
        const i = Math.floor(r() * ring.length), a = ring[i]!, b = ring[(i + 1) % ring.length]!, t = 0.2 + 0.6 * r();
        const m = pt(a.x + (b.x - a.x) * t + (r() - 0.5) * pick([0.02, 0.4, 3, 9]), a.y + (b.y - a.y) * t + (r() - 0.5) * pick([0.02, 0.4, 3, 9]));
        ring = [...ring.slice(0, i + 1), m, ...ring.slice(i + 1)];
      }
      if (r() < 0.1) ring = [...ring.slice(0, 2), ring[1]!, ...ring.slice(2)];
      if (r() < 0.08 && ring.length > 4) { const i = 1 + Math.floor(r() * (ring.length - 3)); [ring[i], ring[i + 1]] = [ring[i + 1]!, ring[i]!]; }
      if (r() < 0.2) ring[2] = pt(ring[2]!.x - w * r(), ring[2]!.y);
      const polygon: Polygon = { outer: ring, holes: [] };
      const inset = offset([polygon], -pick([0.6, 1.2, 3, 7.5]))[0] ?? null;
      const envelope = pick<Polygon | null>([inset, inset, polygon, null]);
      const lot = {
        id: 'x', polygon,
        violations: [...(r() < 0.12 ? [{ ruleId: pick(['lot.frontage.min', 'lot.area.min', 'lot.shape.width.min', 'lot.group.size.max']) }] : []), ...(r() < 0.2 ? [{ ruleId: 'lot.setback.front.min' }] : [])],
        ...(r() < 0.85 ? { requirements: { frontage: { value: pick([0, 6, 9, 12, 15]) }, ...(r() < 0.5 ? { side: { value: 1.2 } } : {}) } } : {}),
        kind: pick(['detached', 'semi', 'townhouse']), corner: r() < 0.25, ...(r() < 0.5 ? { frontage: w * (0.5 + r()) } : {}),
      };
      for (const relief of [false, true]) {
        const long = lotFaults({ ...lot, envelope }, street, {}, relief).length > 0;
        // As the cutter asks: the lot as built (its envelope not yet made) and a way to make it.
        let made = 0;
        expect(lotFailsGate({ ...lot, envelope: null }, street, {}, relief, () => { made++; return envelope; })).toBe(long);
        expect(made).toBeLessThanOrEqual(1);
        // And with the envelope already on the lot, or none asked about at all.
        expect(lotFailsGate({ ...lot, envelope }, street, {}, relief)).toBe(long);
        expect(lotFailsGate(lot, street, {}, relief)).toBe(lotFaults(lot, street, {}, relief).length > 0);
        if (long) failed++; else passed++;
        if (long && !made) spared++;
      }
    }), { numRuns: 1500, seed: 14 });
    // Not a hollow test: lots of both kinds were tried, and the shortcut did skip envelopes.
    expect(passed).toBeGreaterThan(100);
    expect(failed).toBeGreaterThan(100);
    expect(spared).toBeGreaterThan(100);
  });
});

describe('the partition check that keeps what does not change', () => {
  it('answers as partitionHolds does through any run of tries against one set of rings', async () => {
    let held = 0, broke = 0;
    await fc.assert(fc.property(fc.integer({ min: 0, max: 1e6 }), fc.boolean(), (seed, loose) => {
      const r = rand(seed), n = 2 + Math.floor(r() * 5);
      // Strips side by side, with extra points on the lines they share.
      const xs = [0]; for (let k = 0; k < n; k++) xs.push(xs[k]! + 5 + Math.round(r() * 20));
      const mids = xs.map(() => (r() < 0.6 ? [8 + Math.round(r() * 14)] : []));
      const before: Pt[][] = [];
      for (let k = 0; k < n; k++) before.push([pt(xs[k]!, 0), pt(xs[k + 1]!, 0), ...mids[k + 1]!.map((y) => pt(xs[k + 1]!, y)), pt(xs[k + 1]!, 30), pt(xs[k]!, 30), ...[...mids[k]!].reverse().map((y) => pt(xs[k]!, y))]);
      if (r() < 0.1) before[0] = [...before[0]!].reverse();
      const tol = loose ? 0.5 : undefined;
      const check = partitionCheck(before, tol);
      let last = before.map((ring) => [...ring]);
      for (let step = 0; step < 7; step++) {
        const base = r() < 0.5 ? before : last;
        const after = base.map((ring) => ring.map((p) => p));
        const what = r(), i = Math.floor(r() * n);
        if (what < 0.25) {
          // A shared point moved in every ring that has it (a true collapse), by a hair or by a lot.
          const ring = after[i]!; if (ring.length) { const v = ring[Math.floor(r() * ring.length)]!, to = pt(v.x + (r() - 0.5) * (r() < 0.5 ? 0.2 : 12), v.y + (r() - 0.5) * (r() < 0.5 ? 0.2 : 12)); for (let a = 0; a < n; a++) after[a] = after[a]!.map((p) => (p.x === v.x && p.y === v.y ? to : p)); }
        } else if (what < 0.45) {
          // Moved in one ring only: a gap or an overlap.
          const ring = after[i]!; if (ring.length) { const j = Math.floor(r() * ring.length); ring[j] = pt(ring[j]!.x + (r() - 0.5) * 6, ring[j]!.y + (r() - 0.5) * 6); }
        } else if (what < 0.55) after[i] = [];
        else if (what < 0.65) after[i] = [...after[i]!].reverse();
        else if (what < 0.75 && after[i]!.length > 3) { const ring = after[i]!; [ring[0], ring[1]] = [ring[1]!, ring[0]!]; }
        else if (what < 0.8) after[i] = after[i]!.slice(0, 2);
        // else: point for point as before.
        const long = partitionHolds(before, after, tol);
        expect(check(after)).toBe(long);
        // Asked twice, the same answer (what it kept from the first time does not colour the second).
        expect(check(after)).toBe(long);
        if (long) { held++; last = after; } else broke++;
      }
    }), { numRuns: 400, seed: 15 });
    expect(held).toBeGreaterThan(200);
    expect(broke).toBeGreaterThan(200);
  });

  it('the short-edge collapse gives what it gave before it kept anything', () => {
    // 1,800 sets of strips with points a hair apart on their shared walls, jogs, spikes and doubled points. The digest
    // is of the answers the collapse gave on the commit this was built on, before the shortcut (measured there).
    const digest = createHash('sha256'); let changed = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const r = rand(seed), n = 2 + Math.floor(r() * 5), xs = [0];
      for (let k = 0; k < n; k++) xs.push(xs[k]! + 4 + Math.round(r() * 160) / 10);
      const walls = xs.map((x) => { const ys: Pt[] = []; let y = 2 + r() * 6; while (y < 28) { ys.push(pt(x + (r() < 0.3 ? (r() - 0.5) * 0.8 : 0), Math.round(y * 100) / 100)); y += r() < 0.5 ? 0.1 + r() * 0.8 : 3 + r() * 8; } return ys; });
      const rings: Pt[][] = [];
      for (let k = 0; k < n; k++) {
        let ring = [pt(xs[k]!, 0), pt(xs[k + 1]!, 0), ...(k + 1 < n ? walls[k + 1]! : []), pt(xs[k + 1]!, 30), pt(xs[k]!, 30), ...(k > 0 ? [...walls[k]!].reverse() : [])];
        if (r() < 0.25) { const i = 2 + Math.floor(r() * (ring.length - 2)), a = ring[i % ring.length]!; ring = [...ring.slice(0, i + 1), pt(a.x + (r() - 0.5) * 3, a.y + (r() - 0.5) * 3), a, ...ring.slice(i + 1)]; }
        if (r() < 0.2) { const i = Math.floor(r() * ring.length), a = ring[i]!; ring = [...ring.slice(0, i + 1), pt(a.x, a.y), ...ring.slice(i + 1)]; }
        rings.push(ring);
      }
      const outline = [pt(0, 0), pt(xs[n]!, 0), pt(xs[n]!, 30), pt(0, 30)];
      for (const opts of [{}, { near: true, areaTol: 0.5, slide: true }, { near: true }]) {
        const got = collapseShortEdges(rings, outline, r() < 0.5 ? 1 : 0.5, opts);
        if (JSON.stringify(got) !== JSON.stringify(rings)) changed++;
        digest.update(JSON.stringify(got));
      }
    }
    expect(changed).toBe(1769);
    expect(digest.digest('hex')).toBe('1d0203f13204d5f0e107e6f66d3c3c27e7a14ebeb14655be8fa6fcd33ee641af');
  }, 120_000);
});

const settings: StripSettings = {
  convexTurn: Math.PI / 9, concaveTurn: Infinity, vertexTurn: Math.PI / 9, convexRadius: 30, concaveRadius: 0,
  minChain: 4.5, maxDepth: 40, rearTolerance: 0.3, straightTolerance: 1, minFrontage: 9, minDepth: 25, cornerReach: 40, minEdge: 1, sideSkew: 15, pivot: 2,
};
const star = fc.tuple(fc.integer({ min: 5, max: 10 }), fc.array(fc.integer({ min: 40, max: 110 }), { minLength: 10, maxLength: 10 }))
  .map(([n, rs]) => Array.from({ length: n }, (_, i) => pt(Math.round(rs[i]! * Math.cos((2 * Math.PI * i) / n) * 10) / 10, Math.round(rs[i]! * Math.sin((2 * Math.PI * i) / n) * 10) / 10)));
const ways = [{}, { shortKeeps: true }, { bentRear: true }, { straightRear: 'chord' as const }, { without: 0 }, { without: 1 }];

describe('block strips remembered', () => {
  it('are the strips worked out afresh, whatever was asked before and whatever was done to an earlier answer', async () => {
    await fc.assert(fc.property(star, fc.array(fc.integer({ min: 0, max: ways.length - 1 }), { minLength: 2, maxLength: 5 }), fc.boolean(), (outer, order, deep) => {
      const block: Polygon = { outer, holes: [] };
      // Two sets of streets for the one block: all round it, and along its south side only.
      const round = difference(offset([block], 15), [block]);
      const south: Polygon[] = [{ outer: [pt(-200, -200), pt(200, -200), pt(200, -60), pt(-200, -60)], holes: [] }];
      const s = deep ? settings : { ...settings, maxDepth: 30 };
      for (const k of order) for (const row of [round, south, round]) {
        const how = ways[k]!;
        const got = blockStrips(block, row, s, how);
        expect(JSON.stringify(got)).toBe(JSON.stringify(blockStripsFresh(block, row, s, how)));
        // Spoil the answer: the next one asked for must not show it.
        for (const strip of got.strips) { strip.ring.reverse(); strip.ring.push(pt(0, 0)); strip.front.length = 0; for (const p of strip.ring) p.x += 1; }
        got.strips.length = 0; got.leftover.length = 0; got.chains.length = 0;
      }
    }), { numRuns: 25, seed: 16 });
  });

  it('keeps apart settings that only differ where JSON would write null', () => {
    const block: Polygon = { outer: [pt(0, 0), pt(60, 0), pt(60, 40), pt(0, 40)], holes: [] };
    const keys = [Infinity, -Infinity, NaN, 1e4].map((maxDepth) => stripsKey(block, { ...settings, maxDepth }, {}));
    expect(new Set(keys).size).toBe(keys.length);
    expect(stripsKey(block, settings, {})).not.toBe(stripsKey(block, settings, { straightRear: 'chord' }));
    expect(stripsKey(block, settings, { without: 0 })).not.toBe(stripsKey(block, settings, { without: 1 }));
    expect(stripsKey(block, settings, {})).not.toBe(stripsKey({ outer: block.outer, holes: [[pt(10, 10), pt(20, 10), pt(20, 20)]] }, settings, {}));
    expect(polygonArea(block)).toBe(2400);
  });
});

describe('the store of lots already built', () => {
  it('gives the same plan when it is emptied at every lot as when it is never emptied', () => {
    const was = LOT_STORE.limit;
    try {
      for (const key of ['narrow', 'rect']) {
        const site = MEASUREMENT_SITES.find((s) => s.key === key)!;
        const plan = (limit: number) => { LOT_STORE.limit = limit; const { fab } = site.make(); return JSON.stringify([fab.lots, fab.remnants]); };
        const kept = plan(Infinity);
        expect(plan(1)).toBe(kept);
        expect(plan(97)).toBe(kept);
      }
    } finally { LOT_STORE.limit = was; }
  }, 300_000);
});
