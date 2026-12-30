/**
 * Checks on the proposed surface. Every violation carries ruleId, citation,
 * required, provided, delta and geometryRef. Provided values are read from
 * the proposed TIN (so user pins and edits are what is tested), not from
 * the numbers the generator meant to produce. A check whose rule is missing
 * from the loaded rulesets is recorded as not checked.
 */
import { pointInPolygon, type Pt } from '../geometry/index.ts';
import type { Depression } from '../terrain/hydrology.ts';
import { cellAt, type Grid } from '../terrain/grid.ts';
import { elevationAt, type Tin } from '../terrain/tin.ts';
import type { DesignResult, DLot } from './lotDesign.ts';
import { pointAt, vOf } from './lotFrame.ts';
import type { RuleBook } from './rulebook.ts';
import type { GradingViolation, RetainingWall, SwaleResult } from './types.ts';

export interface CheckContext {
  rb: RuleBook;
  tin: Tin;
  design: DesignResult;
  /** Grid the drainage analysis ran on, with the flow accumulation (cells) on it. */
  grid: Grid;
  accumulation: Float64Array;
  depressions: readonly Depression[];
  /** 1 where a cell is in a lot or right-of-way. */
  graded: Uint8Array;
  existing: (x: number, y: number) => number;
  site?: { outer: Pt[] };
}

export interface CheckResult {
  violations: GradingViolation[];
  retainingWalls: RetainingWall[];
  swales: SwaleResult[];
  /** Depressions on the proposed surface that lie in the graded area. */
  pondingDepressions: Depression[];
}

const z = (t: Tin, p: Pt) => elevationAt(t, p.x, p.y);
const near = (a: Pt, b: Pt, tol: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

export function runChecks(c: CheckContext): CheckResult {
  const { rb, tin, design } = c;
  const out: GradingViolation[] = [];
  const push = (v: GradingViolation | null) => { if (v) out.push(v); };
  const walls: RetainingWall[] = [];
  const node = (k: string) => design.registry.nodes.get(k)!;
  const ratio = rb.value('grading.swale.sideSlope.min');
  const rearMax = rb.value('grading.rearYard.slope.max');
  const wallLimit = rb.value('grading.retainingWall.exposedHeight.max');

  // ---- lots -------------------------------------------------------------------------------------
  for (const lot of design.lots) {
    const f = lot.frame;
    const ref = `lot:${f.lot.id}`;
    if (!lot.grading.hasHouse) continue;
    const zStreet = z(tin, f.frontMid);
    const wallF = pointAt(f, f.uMid, f.d1), wallR = pointAt(f, f.uMid, f.d2);
    const zWallF = z(tin, wallF), zWallR = z(tin, wallR);
    const d1 = Math.max(f.d1, 0.5);

    // Driveway: street line to the front of the house. A lot on a rear lane has none.
    if (!Number.isNaN(zWallF) && !Number.isNaN(zStreet)) {
      const slope = ((zWallF - zStreet) / d1) * 100;
      if (lot.type !== 'FL') {
        if (slope < 0) push(rb.test('grading.driveway.reverseGrade.max', -slope, `${ref}:driveway`));
        else push(rb.test('grading.driveway.slope.min', slope, `${ref}:driveway`));
        push(rb.test('grading.driveway.slope.max', slope, `${ref}:driveway`));
        push(rb.test('grading.driveway.slope.recommendedMax', slope, `${ref}:driveway`, 'advisory'));
        lot.grading.drivewaySlope = slope / 100;
      }
      // Vertical transition across the front yard.
      push(rb.test('grading.transition.vertical.max', Math.abs(zWallF - zStreet), `${ref}:front-yard`));
    }

    // Rear yard average slope: the City lets the designer pick a method; the flattest of those available is reported.
    const rearPt = lot.rearNodes.length ? pointAt(f, f.uMid, lot.vRear) : null;
    if (rearPt && lot.vRear - f.d2 > 0.5 && !Number.isNaN(zWallR)) {
      const run = lot.vRear - f.d2;
      const zLine = z(tin, rearPt);
      const methods: number[] = [];
      if (!Number.isNaN(zLine)) methods.push((Math.abs(zWallR - zLine) / run) * 100);
      const mid = lot.rearNodes.map(node).find((n) => n.role === 'rearMid');
      if (mid) methods.push((Math.abs(zWallR - mid.z) / run) * 100);
      if (methods.length) push(rb.test('grading.rearYard.slope.max', Math.min(...methods), `${ref}:rear-yard`));
      if (!Number.isNaN(zLine)) push(rb.test('grading.transition.vertical.max', Math.abs(zWallR - zLine), `${ref}:rear-yard`));
      // Retaining wall implied where the yard cannot take the change at the rule's slope.
      if (!Number.isNaN(zLine) && rearMax !== null) {
        const h = Math.abs(zWallR - zLine) - (rearMax / 100) * run;
        if (h > 0.01) walls.push({ lotId: f.lot.id, kind: 'rear', height: h, from: wallR, to: rearPt });
      }
    }

    // Grade away from the house over the access strip width.
    const w = rb.value('grading.sideAccess.width.min');
    if (w !== null && f.house) {
      let worst = Infinity, worstAt: Pt | null = null;
      const hr = f.house;
      for (let i = 0; i < hr.length; i++) {
        const a = hr[i]!, b = hr[(i + 1) % hr.length]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1e-6) continue;
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        let nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len;
        if (pointInPolygon({ x: m.x + nx * 0.01, y: m.y + ny * 0.01 }, { outer: hr, holes: [] })) { nx = -nx; ny = -ny; }
        const out1 = { x: m.x + nx * w, y: m.y + ny * w };
        const z0 = z(tin, m), z1 = z(tin, out1);
        if (Number.isNaN(z0) || Number.isNaN(z1)) continue;
        const s = ((z0 - z1) / w) * 100;
        if (s < worst) { worst = s; worstAt = m; }
      }
      if (worstAt) push(rb.test('grading.sideAccess.slope.min', worst, `${ref}:house`));
    }

    // Walkout side yards and side retaining walls.
    if (lot.type === 'WO' || ratio !== null) {
      for (const e of f.edges) {
        if (e.role !== 'side') continue;
        const mid = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
        const v = vOf(f, mid);
        if (v < f.d1 || v > f.d2) continue;
        const wall = pointAt(f, f.uMid, v);
        const zl = z(tin, mid), zw = z(tin, wall);
        if (Number.isNaN(zl) || Number.isNaN(zw)) continue;
        const run = Math.hypot(wall.x - mid.x, wall.y - mid.y);
        if (lot.type === 'WO') push(rb.test('grading.transition.walkoutSide.max', Math.abs(zw - zl), `${ref}:side-yard`));
        if (ratio !== null) {
          const h = Math.abs(zw - zl) - run / ratio;
          if (h > 0.01) walls.push({ lotId: f.lot.id, kind: 'side', height: h, from: wall, to: mid });
        }
      }
    }

    // Basement floor against the road centreline or HGL.
    const g = lot.grading;
    if (g.basementFloor !== null && g.minBasementFloor !== null) {
      const ffe = Number.isNaN(zWallF) ? g.ffe : zWallF + (g.ffe! - g.padGround!);
      const floor = ffe! - (g.ffe! - g.basementFloor);
      if (g.basementBasis === 'road-centreline') {
        // With no such rule in force there is nothing to test: a missing allowance is not one of zero.
        const below = rb.value('grading.basement.floor.belowRoadCentreline.max');
        if (below !== null) push(rb.test('grading.basement.floor.belowRoadCentreline.max', g.minBasementFloor + below - floor, `${ref}:basement`));
      } else if (g.basementBasis === 'hgl') {
        const freeboard = rb.value('grading.basement.floor.freeboardToHgl.min');
        if (freeboard !== null) push(rb.test('grading.basement.floor.freeboardToHgl.min', floor - (g.minBasementFloor - freeboard), `${ref}:basement`));
      }
    }
  }

  // ---- swales -----------------------------------------------------------------------------------
  const swaleResults: SwaleResult[] = [];
  for (const sw of design.swales) {
    const pts = sw.inv.map(node);
    const slopes: number[] = [];
    let length = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const l = Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
      length += l;
      slopes.push(l > 1e-6 ? (pts[i + 1]!.z - pts[i]!.z) / l : 0);
    }
    swaleResults.push({ id: sw.id, kind: sw.kind, lotIds: sw.lotIds, invert: pts.map((p) => ({ x: p.x, y: p.y, z: p.z })), length, slopes });
    const ref = `swale:${sw.id}`;
    const abs = slopes.map((s) => Math.abs(s) * 100);
    if (abs.length) {
      const lo = Math.min(...abs), hi = Math.max(...abs);
      push(rb.test('grading.swale.slope.min', lo, `${ref}@${at(abs.indexOf(lo), pts)}`));
      push(rb.test('grading.swale.slope.max', hi, `${ref}@${at(abs.indexOf(hi), pts)}`));
    }
    // Depth and side slope from the banks.
    const depths: { d: number; chain: number }[] = [];
    const chain = [0];
    for (let i = 1; i < pts.length; i++) chain.push(chain[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
    for (const b of sw.banks) {
      let i = 1;
      while (i < chain.length - 1 && chain[i]! < b.chain) i++;
      const t = chain[i]! > chain[i - 1]! ? Math.min(1, Math.max(0, (b.chain - chain[i - 1]!) / (chain[i]! - chain[i - 1]!))) : 0;
      const inv = pts[i - 1]!.z + t * (pts[i]!.z - pts[i - 1]!.z);
      depths.push({ d: node(b.node).z - inv, chain: b.chain });
    }
    if (depths.length) {
      const shallow = depths.reduce((p, q) => (q.d < p.d ? q : p));
      const deep = depths.reduce((p, q) => (q.d > p.d ? q : p));
      push(rb.test('grading.swale.depth.min', shallow.d, `${ref}@${shallow.chain.toFixed(1)}`));
      push(rb.test(sw.kind === 'side' ? 'grading.swale.depth.side.max' : 'grading.swale.depth.rear.max', deep.d, `${ref}@${deep.chain.toFixed(1)}`));
      if (deep.d > 1e-6 && sw.bankOffset > 0) push(rb.test('grading.swale.sideSlope.min', sw.bankOffset / deep.d, `${ref}@${deep.chain.toFixed(1)}`));
    } else if (ratio !== null) rb.skip('grading.swale.depth.min', 'Some swales have no bank samples (too short or beside a building), so their depth is not checked.');
    // Change of alignment.
    let turn = 0;
    for (let i = 1; i + 1 < pts.length; i++) {
      const a1 = Math.atan2(pts[i]!.y - pts[i - 1]!.y, pts[i]!.x - pts[i - 1]!.x), a2 = Math.atan2(pts[i + 1]!.y - pts[i]!.y, pts[i + 1]!.x - pts[i]!.x);
      let d = Math.abs(a2 - a1) * 180 / Math.PI; if (d > 180) d = 360 - d;
      turn = Math.max(turn, d);
    }
    push(rb.test('grading.swale.alignmentChange.max', turn, ref));
    // Length of a rear swale and the area draining to a swale.
    if (sw.kind === 'rear') {
      const fr = Math.min(...sw.lotIds.map((id) => design.lots.find((l) => l.frame.lot.id === id)?.frame.frontLength ?? Infinity));
      push(rb.test('grading.swale.rearLength.max', length, ref, 'violation', { lotFrontage: fr }));
    }
    let acc = 0;
    for (const p of pts) { const ci = cellAt(c.grid, p.x, p.y); if (ci >= 0) acc = Math.max(acc, c.accumulation[ci]!); }
    push(rb.test('grading.swale.catchment.max', acc * c.grid.cell * c.grid.cell, ref));
  }

  // ---- ponding ----------------------------------------------------------------------------------
  const ponding = c.depressions.filter((d) => d.cells.some((ci) => c.graded[ci]));
  for (const d of ponding) push(rb.test('grading.ponding.nearBuilding.max', d.maxDepth, `depression:${d.id}`));

  // ---- retaining walls at the site boundary -----------------------------------------------------
  // The land beyond the boundary is not ours to regrade, so a lot meets it at the existing level. A change of
  // level is first taken up by a slope inside the lot, no steeper than the swale side slope rule (3:1), between
  // the boundary and the house. A wall is implied only where that room is not enough.
  if (c.site) {
    for (const lot of design.lots) {
      const house = lot.frame.house;
      for (const p of lot.frame.ring) {
        if (!onRing(p, c.site.outer, 0.05)) continue;
        const dz = z(tin, p) - c.existing(p.x, p.y);
        if (!Number.isFinite(dz) || Math.abs(dz) <= 0.01) continue;
        const room = house ? distanceToRing(p, house) : lot.frame.depth;
        const h = ratio !== null ? Math.abs(dz) - room / ratio : Math.abs(dz);
        if (h > 0.01) walls.push({ lotId: lot.frame.lot.id, kind: 'boundary', height: h, from: p, to: p });
      }
    }
  }
  if (wallLimit !== null) {
    const bad = walls.filter((w) => w.height > wallLimit);
    for (const w of bad) push(rb.test('grading.retainingWall.exposedHeight.max', w.height, `lot:${w.lotId}:wall-${w.kind}`, 'advisory'));
  } else rb.skip('grading.retainingWall.exposedHeight.max', 'No retaining wall height rule is loaded.');
  return { violations: out, retainingWalls: walls, swales: swaleResults, pondingDepressions: ponding };
}

function at(seg: number, pts: { x: number; y: number }[]): string {
  let s = 0;
  for (let i = 0; i < seg; i++) s += Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
  return s.toFixed(1);
}

/** Shortest distance from a point to the edges of a closed ring. */
function distanceToRing(p: Pt, ring: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

function onRing(p: Pt, ring: Pt[], tol: number): boolean {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    if (near(p, { x: a.x + t * dx, y: a.y + t * dy }, tol)) return true;
  }
  return false;
}

export type { DLot };
