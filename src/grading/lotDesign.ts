/**
 * Rule-based lot grading. For each lot: lot drainage type from the fall of
 * the existing ground, first-floor and house pad level from the street and
 * (optionally) the sewer hydraulic grade line, then the elevations of the
 * lot corners, house corners, side and rear swale inverts, ridge points and
 * swale banks. Everything is a node with an elevation and lines between
 * nodes; the proposed TIN is built from them.
 *
 * Standards (slopes, depths, side slopes, basement depth) come from the
 * ruleset through the RuleBook. A missing rule that the design needs stops the
 * design with a clear error; a missing rule that only a check needs is
 * reported as not checked.
 *
 * Shared lot lines carry one node per place. Where neighbouring lots ask for
 * different elevations the node takes the more demanding one (higher ridge,
 * lower rear corner), so minimum swale slopes hold on both sides.
 */
import { pointInPolygon, type Pt } from '../geometry/index.ts';
import { pointAt, vOf, type LotFrame } from './lotFrame.ts';
import type { RuleBook } from './rulebook.ts';
import type { GradingParams, LotDrainageType, LotGrading, Pin } from './types.ts';

export type NodeRole = 'street' | 'swaleInvert' | 'ridge' | 'rearCorner' | 'rearMid' | 'bank' | 'pad' | 'road' | 'lotLine' | 'spot';
type Agg = 'mean' | 'max' | 'min';

export interface DNode {
  key: string; x: number; y: number; role: NodeRole; agg: Agg;
  claims: number[]; fixed: number[]; pin?: number; z: number;
}
export interface DLine { id: string; kind: 'swale' | 'bank' | 'pad' | 'lotLine' | 'front' | 'road'; nodes: string[]; closed: boolean; lotId?: string }
export interface DSwale {
  id: string; kind: 'side' | 'rear'; lotIds: string[]; inv: string[];
  banks: { node: string; chain: number; lotId: string }[];
  /** Offset of the bank lines from the invert (m). */
  bankOffset: number;
}
export interface DLot {
  frame: LotFrame;
  grading: LotGrading;
  houseNodes: string[];
  streetNodes: string[];
  rearNodes: string[];
  type: LotDrainageType;
  vRear: number;
  /** Ground at the front wall, rear wall, and the lot-line ridge, for checks. */
  zPad: number | null;
  zWR: number | null;
}

export const KEY_TOL = 1e-3;
/** Longest gap between nodes along a house wall or swale bank, so triangles stay local (m). A modelling resolution. */
const NODE_SPACING = 3;
export const nodeKey = (x: number, y: number) => `${Math.round(x / KEY_TOL)},${Math.round(y / KEY_TOL)}`;
const edgeKey = (a: Pt, b: Pt) => { const ka = nodeKey(a.x, a.y), kb = nodeKey(b.x, b.y); return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`; };

export class Registry {
  nodes = new Map<string, DNode>();
  add(x: number, y: number, z: number, role: NodeRole, agg: Agg = 'mean', fixed = false): DNode {
    const key = nodeKey(x, y);
    let n = this.nodes.get(key);
    if (!n) { n = { key, x, y, role, agg, claims: [], fixed: [], z: NaN }; this.nodes.set(key, n); }
    if (fixed) n.fixed.push(z); else n.claims.push(z);
    if (role === 'street') n.role = 'street';
    return n;
  }
  resolve(): void {
    for (const n of this.nodes.values()) {
      if (n.pin !== undefined) { n.z = n.pin; continue; }
      const src = n.fixed.length ? n.fixed : n.claims;
      const agg: Agg = n.fixed.length ? 'mean' : n.agg;
      n.z = agg === 'max' ? Math.max(...src) : agg === 'min' ? Math.min(...src) : src.reduce((s, v) => s + v, 0) / src.length;
    }
  }
}

export interface DesignContext {
  rb: RuleBook;
  params: GradingParams;
  pins: readonly Pin[];
  ground: (x: number, y: number) => number;
  streetZ: (x: number, y: number) => number;
  /** Level of a rear lane's edge. */
  laneZ?: (x: number, y: number) => number;
  centrelineZ: (x: number, y: number) => { z: number; roadId: string } | null;
}

export interface DesignResult {
  registry: Registry;
  lines: DLine[];
  lots: DLot[];
  swales: DSwale[];
  rearCorners: Set<string>;
  notes: string[];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function designLots(frames: readonly LotFrame[], ctx: DesignContext): DesignResult {
  const { rb, params } = ctx;
  const reg = new Registry();
  const lines: DLine[] = [];
  const swales = new Map<string, DSwale>();
  const rearCorners = new Set<string>();
  const notes: string[] = [];
  const pct = (id: string): number | null => { const v = rb.value(id); return v === null ? null : v / 100; };

  const sSw = pct('grading.swale.slope.min');
  const sy = params.yardSlope ?? sSw;
  const dMin = rb.value('grading.swale.depth.min');
  const depth = params.swaleDepth ?? dMin;
  if (sSw === null || sy === null || depth === null) {
    throw new Error('Lot grading needs the swale minimum slope and minimum depth from a ruleset (grading.swale.slope.min, grading.swale.depth.min), or the yardSlope and swaleDepth parameters.');
  }
  const bankRatio = rb.value('grading.swale.sideSlope.min');
  if (bankRatio === null) rb.skip('grading.swale.sideSlope.min', 'No swale side slope rule is loaded, so swale banks are not modelled and swale depth is not checked.');
  // Banks stand where the top edge of a swale of the design depth is, at the side slope limit.
  const bankOffset = bankRatio === null ? 0 : bankRatio * depth;
  if (pct('grading.driveway.slope.min') === null) rb.skip('grading.driveway.slope.min', 'No minimum driveway slope rule is loaded, so driveways are set with no minimum and not checked for one.');
  const sdMin = pct('grading.driveway.slope.min') ?? 0;
  const sdRec = pct('grading.driveway.slope.recommendedMax') ?? pct('grading.driveway.slope.max') ?? Infinity;
  const rearMax = pct('grading.rearYard.slope.max');
  const clearGate = bankOffset + 0.2;
  const bankJobs: { sw: DSwale; f: LotFrame; nodes: string[]; inward: Pt; lotId: string }[] = [];
  const ffeAbove = params.ffeAboveGround ?? 0;
  const hb = params.basementFloorToFirstFloor ?? null;

  // ---- pass 1: per-lot levels and ridge requests ----------------------------------------------
  interface Plan {
    f: LotFrame; type: LotDrainageType; typeSource: 'override' | 'rule-based'; hasHouse: boolean;
    zPad: number; zWR: number; zRidge: number; vR: number; zRm: number; vRear: number; zSmid: number;
    rearMid: Pt | null; g: LotGrading;
    /** For a lot free to drain front-and-side or back-and-side: both designs, and the earthwork proxy of each. */
    alt?: { FS: Levels; BS: Levels; score: number };
  }
  interface Levels { zWR: number; zRidge: number; vR: number; zRm: number }
  const plans: Plan[] = [];
  const laneAt = (p: Pt) => (ctx.laneZ ?? ctx.streetZ)(p.x, p.y);
  /** The level a street or lane holds a corner of a lot at, or null where the lot sets its own. */
  const heldAt = (f: LotFrame, i: number): number | null => { const p = f.ring[i]!; return f.streetVertex[i] ? ctx.streetZ(p.x, p.y) : f.laneVertex[i] ? laneAt(p) : null; };
  const ridgeRequests = new Map<string, number[]>();

  for (const f of frames) {
    const lotId = f.lot.id;
    const hasHouse = f.house !== null && f.d2 - f.d1 > 0.1;
    const streetZs = f.ring.map((p, i) => (f.streetVertex[i] ? ctx.streetZ(p.x, p.y) : NaN)).filter((v) => !Number.isNaN(v));
    // Street line at the middle of the frontage, interpolated along its edge as the TIN will be.
    const zSmid = (() => {
      for (const e of f.edges) {
        if (e.role !== 'street') continue;
        const l2 = (e.b.x - e.a.x) ** 2 + (e.b.y - e.a.y) ** 2;
        const t = l2 > 0 ? ((f.frontMid.x - e.a.x) * (e.b.x - e.a.x) + (f.frontMid.y - e.a.y) * (e.b.y - e.a.y)) / l2 : 0;
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        if (Math.hypot(e.a.x + t * (e.b.x - e.a.x) - f.frontMid.x, e.a.y + t * (e.b.y - e.a.y) - f.frontMid.y) > 1e-6) continue;
        return lerp(ctx.streetZ(e.a.x, e.a.y), ctx.streetZ(e.b.x, e.b.y), Math.min(1, Math.max(0, t)));
      }
      return ctx.streetZ(f.frontMid.x, f.frontMid.y);
    })();
    const zSmax = streetZs.length ? Math.max(...streetZs) : zSmid;
    // A lot on a lane has the lane for its rear line.
    const laned = f.edges.some((e) => e.role === 'lane');
    const rearEdges = f.edges.filter((e) => e.role === (laned ? 'lane' : 'rear'));
    const longestRear = rearEdges.reduce<typeof rearEdges[number] | null>((b, e) => (!b || e.length > b.length ? e : b), null);
    const rearMid = longestRear ? { x: (longestRear.a.x + longestRear.b.x) / 2, y: (longestRear.a.y + longestRear.b.y) / 2 } : null;
    const vRear = rearMid ? vOf(f, rearMid) : f.depth;
    const g: LotGrading = {
      lotId, type: 'FS', typeSource: 'rule-based', hasHouse, padGround: null, ffe: null, rearWallGround: null, minBasementFloor: null, basementBasis: 'none',
      basementFloor: null, drivewaySlope: null, streetLine: Number.isNaN(zSmid) ? null : zSmid, notes: [],
    };
    if (!hasHouse) {
      g.notes.push('No house footprint: lot lines and street frontage are graded, the interior is interpolated.');
      plans.push({ f, type: 'FS', typeSource: 'rule-based', hasHouse, zPad: NaN, zWR: NaN, zRidge: NaN, vR: 0, zRm: NaN, vRear, zSmid, rearMid, g });
      continue;
    }
    const wallF = pointAt(f, f.uMid, f.d1), wallR = pointAt(f, f.uMid, f.d2), rearLine = pointAt(f, f.uMid, vRear);
    const exF = ctx.ground(wallF.x, wallF.y), exR = ctx.ground(wallR.x, wallR.y), exRear = ctx.ground(rearLine.x, rearLine.y), exFront = ctx.ground(f.frontMid.x, f.frontMid.y);
    const fall = Number.isNaN(exF) || Number.isNaN(exR) ? 0 : exF - exR;
    // Lot drainage type from the fall of the existing ground.
    let type: LotDrainageType = 'FS';
    let typeSource: 'override' | 'rule-based' = 'rule-based';
    const override = params.lotTypeOverrides?.[lotId];
    if (laned) {
      type = 'FL';
      if (override && override !== 'FL') g.notes.push('A lot on a lane drains to the street and the lane; the drainage type chosen is not used.');
    } else if (override) {
      type = override; typeSource = 'override';
      if (override === 'R') g.notes.push('Type R is not modelled; the lot is graded as FS.');
    } else if (rearMax !== null && f.depth - f.d2 > 0.5 && !Number.isNaN(exR) && !Number.isNaN(exRear) && (exR - exRear) / (vRear - f.d2) > rearMax) {
      type = 'WO';
    } else if (!Number.isNaN(exRear) && !Number.isNaN(exFront) && vRear > 0 && (exRear - exFront) / vRear >= sSw) {
      type = 'F';
    }
    const model: LotDrainageType = type === 'R' || (type === 'FL' && !laned) ? 'FS' : type;
    g.type = type; g.typeSource = typeSource;

    // Basement floor limit: the HGL if known, otherwise the default depth below the road centreline.
    const cl = ctx.centrelineZ(f.frontMid.x, f.frontMid.y);
    let minBasement: number | null = null;
    const hglVal = typeof params.hgl === 'number' ? params.hgl : cl && params.hgl ? params.hgl[cl.roadId] : undefined;
    if (hglVal !== undefined) {
      const fb = rb.value(params.hglFreeboard === 'desirable' ? 'grading.basement.floor.freeboardToHgl.desirable' : 'grading.basement.floor.freeboardToHgl.min');
      if (fb === null) rb.skip('grading.basement.floor.freeboardToHgl.min', 'No rule for the height of basement floors over the sewer water level is loaded, so basement floors have no lower limit here.');
      if (fb !== null) { minBasement = hglVal + fb; g.basementBasis = 'hgl'; }
    } else if (cl) {
      const below = rb.value('grading.basement.floor.belowRoadCentreline.max');
      if (below === null) rb.skip('grading.basement.floor.belowRoadCentreline.max', 'No rule for basement floor depth below the road is loaded, so basement floors have no lower limit here.');
      if (below !== null) { minBasement = cl.z - below; g.basementBasis = 'road-centreline'; }
    }
    g.minBasementFloor = minBasement;

    const d1 = Math.max(f.d1, 0.5);
    const candA = zSmid + sdMin * d1;
    const sc = Number.isFinite(f.sideClear) ? f.sideClear : 0;
    // The side swale must reach the street line at its minimum slope with its full depth, and the ground at
    // the wall must stay above the swale bank so water runs away from the house. This is what makes driveways
    // steeper than the minimum: with a 150 mm swale and a short front yard it is usually 4 to 5 percent.
    const candB = zSmax + sSw * d1 + sy * sc + depth;
    const candC = minBasement !== null && hb !== null ? minBasement + hb - ffeAbove : -Infinity;
    const lower = Math.max(candA, candB, candC);
    const upper = zSmid + sdRec * d1;
    let zPad = Number.isNaN(exF) ? lower : Math.max(lower, Math.min(exF, upper));
    const ffePin = ctx.pins.find((p): p is Extract<Pin, { kind: 'ffe' }> => p.kind === 'ffe' && p.lotId === lotId);
    if (ffePin) zPad = ffePin.z - ffeAbove;
    // Rear wall ground: the side yard falls to the front at the swale minimum slope at least, and the
    // swale invert (a depth below the ground) must reach the street line.
    const needFS = zSmax + depth + sSw * f.d2 + sy * sc;
    const needF = zSmax + depth + sSw * vRear + sy * (vRear - f.d2) + sy * sc;
    // Back-and-side: the ridge is at the front wall, and the side swales fall from it to the rear corners at
    // the swale minimum slope. Rear wall ground is set so the steepest requirement still holds at both corners.
    const bsLevels = (): Levels => {
      let zWRmax = Infinity;
      const zRidgeB = zPad - sy * sc;
      const N = f.ring.length;
      for (const e of f.edges) {
        if (e.role !== 'side') continue;
        const va = vOf(f, e.a), vb = vOf(f, e.b);
        const hiIsA = va >= vb;
        const hiPt = hiIsA ? e.a : e.b, hiI = hiIsA ? e.ia : e.ib;
        const lo = Math.min(va, vb), hi = Math.max(va, vb);
        const atRear = f.edges[hiI]!.role === 'rear' || f.edges[(hiI + N - 1) % N]!.role === 'rear';
        if (!atRear || !rearMid || hi - lo < 0.5) continue;
        const len = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) * (hi - f.d1) / (hi - lo);
        const along = Math.hypot(hiPt.x - rearMid.x, hiPt.y - rearMid.y);
        zWRmax = Math.min(zWRmax, zRidgeB - sSw * len + sy * (vRear - f.d2) + sSw * along);
      }
      const zWRb = Number.isFinite(zWRmax) ? zWRmax : zPad - sSw * (f.d2 - f.d1);
      return { zWR: zWRb, zRidge: zRidgeB, vR: f.d1, zRm: zWRb - sy * (vRear - f.d2) };
    };
    const fsLevels = (): Levels => {
      const zWRf = Math.max(zPad + sSw * (f.d2 - f.d1), needFS);
      return { zWR: zWRf, zRidge: zWRf - sy * sc, vR: f.d2, zRm: zWRf - sy * (vRear - f.d2) };
    };
    let zWR: number, zRidge: number, vR: number, zRm: number;
    let alt: Plan['alt'];
    if (model === 'FL') {
      // Water parts beside the house: forward to the street and back to the lane. The high point goes where both
      // falls need it lowest, and the ground at both walls is raised until the swales reach street and lane.
      const zLane = laneAt(rearMid!), reach = (zAt: number, run: number) => zAt + depth + sSw * run;
      vR = Math.min(f.d2, Math.max(f.d1, vRear / 2 + (zLane - zSmax) / (2 * sSw)));
      zRidge = Math.max(reach(zSmax, vR), reach(zLane, vRear - vR));
      const low = zLane + depth + sSw * (vRear - f.d2) + sy * sc, high = zLane + (rearMax ?? Infinity) * (vRear - f.d2);
      zWR = Number.isNaN(exR) ? low : Math.max(low, Math.min(exR, high));
      const part = f.d2 > f.d1 ? (vR - f.d1) / (f.d2 - f.d1) : 0, lift = Math.max(0, zRidge + sy * sc - lerp(zPad, zWR, part));
      if (!ffePin) zPad += lift;
      zWR += lift;
      zRidge = lerp(zPad, zWR, part) - sy * sc; zRm = zLane;
      g.notes.push('On a rear lane: the lot drains to the street in front and to the lane behind. The garage floor follows the lane and is not modelled.');
    } else if (model === 'F') {
      zWR = Math.max(zPad + sSw * (f.d2 - f.d1), needF);
      // Back-to-front: the ridge is at the rear lot line, which falls away from the rear wall like any yard.
      vR = vRear; zRm = zWR - sy * (vRear - f.d2); zRidge = zRm - sy * sc;
    } else if (model === 'WO') {
      zWR = fall > 0 ? zPad - fall : Math.max(zPad + sSw * (f.d2 - f.d1), needFS);
      vR = f.d1; zRm = zWR - sy * (vRear - f.d2); zRidge = zPad - sy * sc;
    } else if (model === 'BS') {
      ({ zWR, zRidge, vR, zRm } = bsLevels());
    } else {
      ({ zWR, zRidge, vR, zRm } = fsLevels());
      // Free to choose: compare with back-and-side by how far each design stands from the existing ground
      // (levels compared after taking out one common offset, because the street levels are moved later).
      if (!Number.isNaN(exF) && !Number.isNaN(exR) && !Number.isNaN(exRear) && rearMid && !params.noBackAndSide) {
        const fsL = { zWR, zRidge, vR, zRm }, bsL = bsLevels();
        const dev = (L: Levels) => { const d = [zPad - exF, L.zWR - exR, L.zRm - exRear].sort((a, b) => a - b); const m = d[1]!; return d.reduce((t, v) => t + Math.abs(v - m), 0); };
        alt = { FS: fsL, BS: bsL, score: dev(fsL) - dev(bsL) };
      }
    }
    g.padGround = zPad; g.ffe = zPad + ffeAbove; g.rearWallGround = zWR;
    if (!laned) g.drivewaySlope = (zPad - zSmid) / d1;
    if (hb !== null) g.basementFloor = g.ffe - hb;
    else if (minBasement !== null) g.notes.push('Basement floor not placed: give basementFloorToFirstFloor to apply the basement rule to the first-floor level.');
    plans.push({ f, type: model, typeSource, hasHouse, zPad, zWR, zRidge, vR, zRm, vRear, zSmid, rearMid, g, alt });
  }

  // Lots free to drain either way take the design that stands closer to the existing ground. The choice is
  // averaged with the lots that share a side lot line, so neighbours agree and the shared swales stay at the
  // minimum slope. Where it is back-and-side the rear yard drains to a rear catch basin.
  {
    const sideLots = new Map<string, number[]>();
    plans.forEach((pl, i) => {
      if (!pl.alt) return;
      for (const e of pl.f.edges) if (e.role === 'side') (sideLots.get(edgeKey(e.a, e.b)) ?? sideLots.set(edgeKey(e.a, e.b), []).get(edgeKey(e.a, e.b))!).push(i);
    });
    const raw = plans.map((pl) => pl.alt?.score ?? 0);
    let cur = raw;
    for (let pass = 0; pass < 2; pass++) {
      cur = plans.map((pl, i) => {
        if (!pl.alt) return 0;
        const vals = [cur[i]!];
        for (const e of pl.f.edges) if (e.role === 'side') for (const j of sideLots.get(edgeKey(e.a, e.b)) ?? []) if (j !== i && plans[j]!.alt) vals.push(cur[j]!);
        return vals.reduce((t, v) => t + v, 0) / vals.length;
      });
    }
    plans.forEach((pl, i) => {
      if (!pl.alt || cur[i]! <= 0) return;
      const L = pl.alt.BS;
      pl.type = 'BS'; pl.zWR = L.zWR; pl.zRidge = L.zRidge; pl.vR = L.vR; pl.zRm = L.zRm;
      pl.g.type = 'BS'; pl.g.rearWallGround = L.zWR;
      pl.g.notes.push('Graded back and side: the rear yard drains to a rear catch basin, which stands closer to the existing ground than draining it all to the street.');
    });
  }
  for (const pl of plans) {
    if (!pl.hasHouse) continue;
    const { f, vR } = pl;
    // Ridge requests on shared side edges.
    for (const e of f.edges) {
      if (e.role !== 'side') continue;
      const va = vOf(f, e.a), vb = vOf(f, e.b);
      const lo = Math.min(va, vb), hi = Math.max(va, vb);
      if (hi - lo > 0.5 && vR > lo + 0.25 && vR < hi - 0.25) {
        const fr = (vR - lo) / (hi - lo);
        const k = edgeKey(e.a, e.b);
        const fromLowEnd = fr;
        // Fraction measured from the end nearest the street, for a canonical orientation.
        const canonical = nodeKey(va <= vb ? e.a.x : e.b.x, va <= vb ? e.a.y : e.b.y) < nodeKey(va <= vb ? e.b.x : e.a.x, va <= vb ? e.b.y : e.a.y);
        const val = canonical ? fromLowEnd : 1 - fromLowEnd;
        (ridgeRequests.get(k) ?? ridgeRequests.set(k, []).get(k)!).push(val);
      }
    }
  }
  const ridgeFraction = new Map([...ridgeRequests].map(([k, v]) => [k, v.reduce((s, x) => s + x, 0) / v.length]));

  // ---- pass 2: nodes and lines ------------------------------------------------------------------
  const lots: DLot[] = [];
  for (const pl of plans) {
    const { f } = pl;
    const lotId = f.lot.id;
    const streetNodes: string[] = [];
    const rearNodes: string[] = [];
    const houseNodes: string[] = [];
    const N = f.ring.length;
    // Street edges: fixed street-line elevations.
    for (const e of f.edges) {
      if (e.role !== 'street' && e.role !== 'lane') continue;
      const na = reg.add(e.a.x, e.a.y, heldAt(f, e.ia)!, 'street', 'mean', true);
      const nb = reg.add(e.b.x, e.b.y, heldAt(f, e.ib)!, 'street', 'mean', true);
      if (e.role === 'lane') { lines.push({ id: `lane:${lotId}:${e.ia}`, kind: 'lotLine', nodes: [na.key, nb.key], closed: false, lotId }); continue; }
      lines.push({ id: `front:${lotId}:${e.ia}`, kind: 'front', nodes: [na.key, nb.key], closed: false, lotId });
      if (!streetNodes.includes(na.key)) streetNodes.push(na.key);
      if (!streetNodes.includes(nb.key)) streetNodes.push(nb.key);
    }
    if (!pl.hasHouse) {
      for (const e of f.edges) {
        if (e.role === 'street' || e.role === 'lane') continue;
        const ha = heldAt(f, e.ia), hb = heldAt(f, e.ib), za = ha ?? ctx.ground(e.a.x, e.a.y), zb = hb ?? ctx.ground(e.b.x, e.b.y);
        const na = ha !== null ? reg.add(e.a.x, e.a.y, za, 'street', 'mean', true) : reg.add(e.a.x, e.a.y, za, 'lotLine');
        const nb = hb !== null ? reg.add(e.b.x, e.b.y, zb, 'street', 'mean', true) : reg.add(e.b.x, e.b.y, zb, 'lotLine');
        lines.push({ id: `lotline:${lotId}:${e.ia}`, kind: 'lotLine', nodes: [na.key, nb.key], closed: false, lotId });
      }
      lots.push({ frame: f, grading: pl.g, houseNodes, streetNodes, rearNodes, type: pl.type, vRear: pl.vRear, zPad: null, zWR: null });
      continue;
    }
    const { zPad, zWR, zRidge, vR, zRm, vRear, zSmid } = pl;
    const swaleOk = f.sideClear >= clearGate;
    if (!swaleOk) pl.g.notes.push('House is at or close to the side lot lines: no side swale is modelled there.');
    const D = f.depth;

    // Ground level of the lot line at depth v on a side line.
    const sideGround = (v: number): number => {
      if (v <= vR) return lerp(zSmid, zRidge, vR > 0 ? v / vR : 1);
      const zC = pl.type === 'F' ? zRidge : zRm;
      return lerp(zRidge, zC, D > vR ? (v - vR) / (D - vR) : 1);
    };
    // Rear polyline chain with distances to the rear mid.
    const rearEdges = f.edges.filter((e) => e.role === 'rear');
    const chainPts: Pt[] = [];
    for (const e of rearEdges) { if (!chainPts.length || dist(chainPts[chainPts.length - 1]!, e.a) > 1e-6) chainPts.push(e.a); chainPts.push(e.b); }
    const rearGround = (p: Pt): number => {
      if (pl.type === 'F') return zRidge;
      // Distance along the rear chain from the mid point.
      let along = 0, midAt = 0;
      const longest = rearEdges.reduce<typeof rearEdges[number] | null>((b, e) => (!b || e.length > b.length ? e : b), null);
      if (!longest || !pl.rearMid) return zRm;
      // Position of the mid point along the chain.
      let acc = 0;
      for (let i = 0; i + 1 < chainPts.length; i++) {
        const a = chainPts[i]!, b = chainPts[i + 1]!;
        if (a === longest.a || dist(a, longest.a) < 1e-6) { midAt = acc + dist(a, b) / 2; break; }
        acc += dist(a, b);
      }
      acc = 0;
      for (let i = 0; i + 1 < chainPts.length; i++) {
        const a = chainPts[i]!, b = chainPts[i + 1]!;
        if (dist(p, a) < 1e-6) { along = acc; break; }
        if (dist(p, b) < 1e-6) { along = acc + dist(a, b); break; }
        acc += dist(a, b);
      }
      return zRm - sSw * Math.abs(along - midAt);
    };

    // Vertex claims on side and rear edges.
    const vertexNode = (i: number, kind: 'side' | 'rear'): string => {
      const p = f.ring[i]!;
      const held = heldAt(f, i);
      if (held !== null) return reg.add(p.x, p.y, held, 'street', 'mean', true).key;
      const isRearCorner = f.edges[i]!.role === 'rear' || f.edges[(i + N - 1) % N]!.role === 'rear';
      if (isRearCorner) {
        const g = pl.type === 'F' ? zRidge : rearGround(p);
        const n = reg.add(p.x, p.y, g - depth, pl.type === 'F' ? 'swaleInvert' : 'rearCorner', 'min');
        if (pl.type !== 'F') rearCorners.add(n.key);
        return n.key;
      }
      const g = sideGround(vOf(f, p));
      return reg.add(p.x, p.y, swaleOk && kind === 'side' ? g - depth : g, swaleOk ? 'swaleInvert' : 'lotLine').key;
    };

    // Side edges: front end to rear end, with a ridge node where one is due.
    for (const e of f.edges) {
      if (e.role !== 'side') continue;
      const va = vOf(f, e.a), vb = vOf(f, e.b);
      const lowIsA = va <= vb;
      const lo = lowIsA ? e.a : e.b, hi = lowIsA ? e.b : e.a;
      const loI = lowIsA ? e.ia : e.ib, hiI = lowIsA ? e.ib : e.ia;
      const nodes: string[] = [vertexNode(loI, 'side')];
      const k = edgeKey(e.a, e.b);
      const fr = ridgeFraction.get(k);
      if (fr !== undefined) {
        const canonical = nodeKey(lo.x, lo.y) < nodeKey(hi.x, hi.y);
        const t = canonical ? fr : 1 - fr;
        const rx = lo.x + t * (hi.x - lo.x), ry = lo.y + t * (hi.y - lo.y);
        const vRidge = lerp(Math.min(va, vb), Math.max(va, vb), t);
        const g = vRidge <= vR + 1e-6 ? zRidge : sideGround(vRidge);
        nodes.push(reg.add(rx, ry, swaleOk ? zRidge - depth : g, swaleOk ? 'ridge' : 'lotLine', 'min').key);
      }
      nodes.push(vertexNode(hiI, 'side'));
      const swId = `side:${k}`;
      let sw = swales.get(swId);
      if (swaleOk) {
        if (!sw) {
          sw = { id: swId, kind: 'side', lotIds: [], inv: nodes, banks: [], bankOffset };
          swales.set(swId, sw);
          lines.push({ id: swId, kind: 'swale', nodes, closed: false });
        }
        sw.lotIds.push(lotId);
        { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, l = Math.hypot(dx, dy) || 1; bankJobs.push({ sw, f, nodes, inward: { x: -dy / l, y: dx / l }, lotId }); }
      } else {
        lines.push({ id: `lotline:${lotId}:${e.ia}`, kind: 'lotLine', nodes, closed: false, lotId });
      }
    }

    // Rear edges.
    if (rearEdges.length) {
      const nodes: string[] = [];
      const longest = rearEdges.reduce((b, e) => (e.length > b.length ? e : b), rearEdges[0]!);
      for (const e of rearEdges) {
        if (!nodes.length) nodes.push(vertexNode(e.ia, 'rear'));
        if (e === longest && pl.type !== 'F' && pl.rearMid) {
          nodes.push(reg.add(pl.rearMid.x, pl.rearMid.y, zRm - depth, 'rearMid', 'max').key);
        }
        nodes.push(vertexNode(e.ib, 'rear'));
      }
      rearNodes.push(...nodes);
      if (pl.type === 'F') lines.push({ id: `lotline:${lotId}:rear`, kind: 'lotLine', nodes, closed: false, lotId });
      else {
        const swId = `rear:${edgeKey(longest.a, longest.b)}`;
        let sw = swales.get(swId);
        if (!sw) {
          sw = { id: swId, kind: 'rear', lotIds: [], inv: nodes, banks: [], bankOffset };
          swales.set(swId, sw);
          lines.push({ id: swId, kind: 'swale', nodes, closed: false });
        }
        sw.lotIds.push(lotId);
        { const e0 = rearEdges[0]!; const dx = e0.b.x - e0.a.x, dy = e0.b.y - e0.a.y, l = Math.hypot(dx, dy) || 1; bankJobs.push({ sw, f, nodes, inward: { x: -dy / l, y: dx / l }, lotId }); }
      }
    }

    // House pad: planar between the front and rear wall levels.
    const padZ = (p: Pt) => {
      const t = f.d2 - f.d1 > 1e-6 ? (vOf(f, p) - f.d1) / (f.d2 - f.d1) : 0;
      return lerp(zPad, zWR, Math.min(1, Math.max(0, t)));
    };
    const hn: string[] = [];
    f.house!.forEach((p, i) => {
      const q = f.house![(i + 1) % f.house!.length]!;
      const steps = Math.max(1, Math.ceil(dist(p, q) / NODE_SPACING));
      for (let k = 0; k < steps; k++) {
        const pt = { x: lerp(p.x, q.x, k / steps), y: lerp(p.y, q.y, k / steps) };
        hn.push(reg.add(pt.x, pt.y, padZ(pt), 'pad').key);
      }
    });
    houseNodes.push(...hn);
    lines.push({ id: `pad:${lotId}`, kind: 'pad', nodes: hn, closed: true, lotId });
    lots.push({ frame: f, grading: pl.g, houseNodes, streetNodes, rearNodes, type: pl.type, vRear, zPad, zWR });
  }

  // Bank lines along a swale, on the lot's own side. Banks stand a fixed distance from the invert at the
  // invert level plus the design depth, computed from the resolved inverts (before any user pin), so a pin
  // that moves an invert changes the depth the checks see. They give the TIN a swale with real side slopes.
  function placeBanks(sw: DSwale, f: LotFrame, nodes: string[], inward: Pt, lotId: string): void {
    const pts = nodes.map((k) => reg.nodes.get(k)!);
    // Chainage of each invert node.
    const chain = [0];
    for (let i = 1; i < pts.length; i++) chain.push(chain[i - 1]! + dist(pts[i - 1]!, pts[i]!));
    const claimZ = (n: DNode) => n.z;
    const samples: { s: number; p: Pt; z: number }[] = [];
    const at = (s: number) => {
      let i = 1;
      while (i < chain.length - 1 && chain[i]! < s) i++;
      const t = chain[i]! > chain[i - 1]! ? (s - chain[i - 1]!) / (chain[i]! - chain[i - 1]!) : 0;
      return { p: { x: lerp(pts[i - 1]!.x, pts[i]!.x, t), y: lerp(pts[i - 1]!.y, pts[i]!.y, t) }, z: lerp(claimZ(pts[i - 1]!), claimZ(pts[i]!), t) };
    };
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = chain[i]!, b = chain[i + 1]!;
      const n = Math.floor((b - a) / NODE_SPACING);
      if (b - a < 2 * bankOffset) continue;
      // Samples stay a bank offset away from the ends, so banks never reach the lot corners.
      for (let k = 1; k <= Math.max(1, n); k++) {
        const s = lerp(a, b, k / (Math.max(1, n) + 1));
        samples.push({ s, ...at(s) });
      }
    }
    for (let i = 1; i + 1 < pts.length; i++) samples.push({ s: chain[i]!, p: { x: pts[i]!.x, y: pts[i]!.y }, z: claimZ(pts[i]!) });
    samples.sort((p, q) => p.s - q.s);
    const bankNodes: string[] = [];
    for (const smp of samples) {
      const bp = { x: smp.p.x + inward.x * bankOffset, y: smp.p.y + inward.y * bankOffset };
      if (!pointInPolygon(bp, f.lot.polygon)) continue;
      const bn = reg.add(bp.x, bp.y, smp.z + (depth as number), 'bank', 'mean', true);
      bankNodes.push(bn.key);
      sw.banks.push({ node: bn.key, chain: smp.s, lotId });
    }
    if (bankNodes.length >= 2) lines.push({ id: `${sw.id}:bank:${lotId}`, kind: 'bank', nodes: bankNodes, closed: false, lotId });
  }

  reg.resolve();
  for (const job of bankJobs) placeBanks(job.sw, job.f, job.nodes, job.inward, job.lotId);
  // ---- pins on nodes ---------------------------------------------------------------------------
  for (const pin of ctx.pins) {
    if (pin.kind !== 'spot') continue;
    let best: DNode | null = null, bd = 0.05;
    for (const n of reg.nodes.values()) { const d = Math.hypot(n.x - pin.x, n.y - pin.y); if (d <= bd) { bd = d; best = n; } }
    if (best) best.pin = pin.z;
    else { const n = reg.add(pin.x, pin.y, pin.z, 'spot'); n.pin = pin.z; }
  }
  reg.resolve();
  return { registry: reg, lines, lots, swales: [...swales.values()], rearCorners, notes };
}
