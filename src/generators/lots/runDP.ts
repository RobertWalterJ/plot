/**
 * The whole-run division of a frontage strip as a shortest path (docs/proposals/decision.md, Step 1): Knuth-Plass line
 * breaking over stations along the setback line. Nodes are stations; an edge is one lot (or a group of lots that stand
 * together, as semis and townhouse rows do) or a stretch of open land. A lot depends only on its two end stations, so
 * whether it passes the gate is a property of the edge alone: the search validates only the edges on its best path,
 * forbids those that fail and searches again, so the expensive gate runs on a handful of lots, not every candidate.
 * Pure: geometry and rules come in through the callbacks.
 */

/** A kind of lot edge: `lots` lots of one typology side by side, each between `minWidth` and `maxWidth` wide (m). */
export interface RunKind {
  id: string;
  lots: number;
  minWidth: number;
  maxWidth: number;
}

export interface RunEdge {
  a: number;
  b: number;
  /** Null for open land. */
  kind: RunKind | null;
}

export interface RunProblem {
  /** Length of the run (m, along the setback line). */
  length: number;
  /** Candidate stations, besides 0 and `length` (m). Sorted or not; duplicates are merged. */
  stations: readonly number[];
  kinds: readonly RunKind[];
  /** Stations every division must use (hand-pinned side lot lines): no edge may span one. */
  pinned?: readonly number[];
  /** Cost of an edge; Infinity forbids it. Lower is better; costs may be negative. */
  cost: (a: number, b: number, kind: RunKind | null) => number;
  /** Extra cost where one lot edge follows another of a different kind id (a change of lot width along a face). */
  switchCost?: number;
  /** The expensive check, made only for edges on a best path; its answer is cached. */
  validate: (a: number, b: number, kind: RunKind) => boolean;
  /** Most searches before giving up. */
  maxRounds: number;
  /**
   * A lot that fails also rules out lots of its kind whose ends both lie within this distance of its own (m): lot shape
   * changes smoothly with its stations, so a lot shifted by one station step nearly always fails for the same reason.
   * 0 (the default) forbids only the edge itself, which keeps the search exact.
   */
  failRadius?: number;
  /**
   * The best path found, checked as a whole (for rules between neighbours): edges to forbid, or none if it passes.
   * Called once every edge on it has passed `validate`.
   */
  check?: (edges: readonly RunEdge[]) => readonly RunEdge[];
}

export interface RunResult {
  edges: RunEdge[];
  cost: number;
  /** Searches made. */
  rounds: number;
  /** Edges validated. */
  validated: number;
}

const EPS = 1e-6;
const keyOf = (a: number, b: number, kind: RunKind | null) => `${a.toFixed(6)}|${b.toFixed(6)}|${kind ? `${kind.id}#${kind.lots}` : '-'}`;

/** The station lattice: the given stations, 0 and the length, merged within EPS and sorted. */
export function lattice(length: number, stations: readonly number[]): number[] {
  const all = [0, length, ...stations.filter((s) => s > EPS && s < length - EPS)].sort((x, y) => x - y);
  const out: number[] = [];
  for (const s of all) if (!out.length || s - out[out.length - 1]! > EPS) out.push(s);
  out[out.length - 1] = length;
  return out;
}

/**
 * The cheapest division of the run whose lot edges all pass `validate` and whose path passes `check`, or null if
 * there is none within `maxRounds` searches (open land always fits where the cost allows it).
 */
export function solveRun(p: RunProblem): RunResult | null {
  const S = lattice(p.length, [...p.stations, ...(p.pinned ?? [])]);
  const n = S.length;
  const pinnedIdx = new Set((p.pinned ?? []).map((x) => S.findIndex((s) => Math.abs(s - x) <= EPS)).filter((i) => i > 0 && i < n - 1));
  // Kind slots for the state "last edge's kind": 0 is open land or the start, then one per kind id.
  const ids = [...new Set(p.kinds.map((k) => k.id))];
  const slotOf = (k: RunKind | null) => (k ? 1 + ids.indexOf(k.id) : 0);
  const m = ids.length + 1;
  const sw = p.switchCost ?? 0;
  // Edges are numbered by their stations and kind, so the forbidden set and the cost table need no string keys; costs
  // do not change between searches, so each is computed once.
  const K = p.kinds.length + 1;
  const edgeId = (i: number, j: number, ki: number) => (i * n + j) * K + ki;
  const known = new Map<string, boolean>();
  let validated = 0;
  // Edges into each station j: from i < j with no pinned station strictly between.
  const lastPinBefore: number[] = new Array(n).fill(0);
  for (let j = 1, last = 0; j < n; j++) { lastPinBefore[j] = last; if (pinnedIdx.has(j)) last = j; }
  // No edge is longer than the widest lot group; longer open land is a chain of open edges (its cost should add up
  // along its length, as a cost per metre does).
  const maxSpan = p.kinds.length ? Math.max(...p.kinds.map((k) => k.lots * k.maxWidth)) + EPS : p.length;
  const slots = p.kinds.map((k) => slotOf(k));
  // The edge table, built once: for each station j, the edges into it (start station, kind, cost), in flat arrays, so a
  // search is a pass over numbers. Costs do not change between searches; a forbidden edge is only flagged.
  const into: number[] = new Array(n + 1).fill(0);
  const eI: number[] = [], eK: number[] = [], eC: number[] = [];
  const index = new Map<number, number>();
  for (let j = 1; j < n; j++) {
    into[j] = eI.length;
    const lo = lastPinBefore[j]!;
    for (let i = j - 1; i >= lo; i--) {
      const span = S[j]! - S[i]!;
      if (span > maxSpan) break;
      for (let ki = 0; ki < K; ki++) {
        const kind = ki ? p.kinds[ki - 1]! : null;
        if (kind) { const w = span / kind.lots; if (w < kind.minWidth - EPS || w > kind.maxWidth + EPS) continue; }
        const c = p.cost(S[i]!, S[j]!, kind);
        if (!Number.isFinite(c)) continue;
        index.set(edgeId(i, j, ki), eI.length);
        eI.push(i); eK.push(ki); eC.push(c);
      }
    }
  }
  into[n] = eI.length;
  const dead = new Uint8Array(eI.length);
  const kill = (id: number) => { const e = index.get(id); if (e !== undefined) dead[e] = 1; };
  const R = p.failRadius ?? 0;
  // Returns the lowest end station of the edges forbidden, so the next search starts there.
  const forbidNear = (i: number, j: number, ki: number): number => {
    let low = j;
    kill(edgeId(i, j, ki));
    if (R <= 0) return low;
    for (let a = i; a >= 0 && S[i]! - S[a]! <= R + EPS; a--) for (const da of [a, 2 * i - a]) {
      if (da < 0 || da >= n || Math.abs(S[da]! - S[i]!) > R + EPS) continue;
      for (let b = j; b < n && S[b]! - S[j]! <= R + EPS; b++) for (const db of [b, 2 * j - b]) {
        if (db <= da || db >= n || Math.abs(S[db]! - S[j]!) > R + EPS) continue;
        kill(edgeId(da, db, ki));
        if (db < low) low = db;
      }
    }
    return low;
  };
  const best = new Float64Array(n * m).fill(Infinity);
  const fromI = new Int32Array(n * m), fromS = new Int32Array(n * m), fromK = new Int32Array(n * m);
  best[0] = 0;
  // Best costs at stations before `start` are unchanged by edges forbidden at or after it.
  let start = 1;

  for (let round = 1; round <= p.maxRounds; round++) {
    best.fill(Infinity, start * m);
    for (let j = start; j < n; j++) {
      for (let e = into[j]!, stop = into[j + 1]!; e < stop; e++) {
        if (dead[e]) continue;
        const i = eI[e]!, ki = eK[e]!, c = eC[e]!;
        const to = ki ? slots[ki - 1]! : 0;
        for (let s2 = 0; s2 < m; s2++) {
          const base = best[i * m + s2]!;
          if (base === Infinity) continue;
          const v = base + c + (ki && s2 > 0 && s2 !== to ? sw : 0);
          if (v < best[j * m + to]! - 1e-12) { best[j * m + to] = v; fromI[j * m + to] = i; fromS[j * m + to] = s2; fromK[j * m + to] = ki; }
        }
      }
    }
    start = n;
    let end = -1;
    for (let s = 0; s < m; s++) if (Number.isFinite(best[(n - 1) * m + s]!) && (end < 0 || best[(n - 1) * m + s]! < best[(n - 1) * m + end]! - 1e-12)) end = s;
    if (end < 0) return null;
    const path: { i: number; j: number; ki: number }[] = [];
    for (let j = n - 1, s = end; j > 0;) {
      const x = j * m + s, i = fromI[x]!;
      path.push({ i, j, ki: fromK[x]! });
      j = i; s = fromS[x]!;
    }
    path.reverse();
    const edges: RunEdge[] = path.map((e) => ({ a: S[e.i]!, b: S[e.j]!, kind: e.ki ? p.kinds[e.ki - 1]! : null }));
    let ok = true;
    path.forEach((e, q) => {
      const ed = edges[q]!;
      if (!ed.kind) return;
      const k = keyOf(ed.a, ed.b, ed.kind);
      let v = known.get(k);
      if (v === undefined) { v = p.validate(ed.a, ed.b, ed.kind); validated++; known.set(k, v); }
      if (!v) { start = Math.min(start, forbidNear(e.i, e.j, e.ki)); ok = false; }
    });
    if (ok && p.check) for (const bad of p.check(edges)) {
      const q = edges.findIndex((x) => x === bad || (Math.abs(x.a - bad.a) <= EPS && Math.abs(x.b - bad.b) <= EPS && x.kind === bad.kind));
      if (q >= 0) { const e = path[q]!; kill(edgeId(e.i, e.j, e.ki)); start = Math.min(start, e.j); ok = false; }
    }
    if (ok) return { edges, cost: best[(n - 1) * m + end]!, rounds: round, validated };
  }
  return null;
}
