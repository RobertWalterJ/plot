/**
 * A store of finished blocks for the lot generator (SPEC Phase 14): when a block, the mix tally it starts from and the
 * street edges near it are as they were, its lots and leftover land are taken from the store rather than cut again.
 * The generator stays a pure function: the store only ever returns what the same inputs would compute.
 *
 * "Near" means the street edges a block's cut can read: those touching the block (every frontage, front line and
 * strip reading), and those within the distance the gate measured from a point to the nearest street, around that point
 * (validity.ts withRowReads): an edge farther than that took no part in the measure, and moving it cannot make it nearer
 * without crossing into the recorded region.
 */
import type { LoadedRuleset } from '../../rules/index.ts';
import { textHash } from '../../core/textHash.ts';
import type { Polygon, Pt } from '../../geometry/index.ts';

/** Reach (m) around a block within which a street edge counts as touching it: a margin, not a standard. */
export const NEAR_REACH = 10;

interface Box { x0: number; y0: number; x1: number; y1: number }

export interface PieceEntry<B, R> {
  /** Where the block's street edges were recorded: boxes, each with a reach. */
  zones: { box: Box; reach: number }[];
  rowSig: string;
  dropped: number;
  achievedOut: [string, number][];
  built: B[];
  remnants: R[];
}

export interface StoredBlock { key: string; entry: PieceEntry<unknown, unknown> }

/** A run held to the store came to a block that is not in it. */
export class NotStored extends Error {}

/** Bounded store, oldest out first. One per worker, passed to generateLots through LotInput.cache. */
export class LotCache {
  private map = new Map<string, PieceEntry<unknown, unknown>[]>();
  private count = 0;
  hits = 0;
  misses = 0;
  /** Misses where the block and its history matched but a street edge near it had changed. */
  streetMisses = 0;
  /** Told of each block as it is stored, so a worker can pass it on. */
  onPut?: (key: string, e: PieceEntry<unknown, unknown>) => void;
  /** Set on a view of the store for a run that may only use what is stored: a block to finish that is not here stops it with NotStored. */
  storedOnly = false;
  constructor(readonly limit = 1000) {}
  /** This store, for a run that uses finished blocks and finishes none itself. */
  view(): LotCache { const v = Object.create(this) as LotCache; v.storedOnly = true; v.put = (k, e) => this.put(k, e); return v; }
  /** Everything held, as plain data for another worker's store. */
  all(): StoredBlock[] { return [...this.map].flatMap(([key, list]) => list.map((entry) => ({ key, entry }))); }
  get<B, R>(key: string): PieceEntry<B, R>[] { return (this.map.get(key) ?? []) as PieceEntry<B, R>[]; }
  put<B, R>(key: string, e: PieceEntry<B, R>) {
    const list = this.map.get(key) ?? [];
    list.push(e as PieceEntry<unknown, unknown>);
    this.map.set(key, list);
    this.use(key, e);
    this.onPut?.(key, e as PieceEntry<unknown, unknown>);
    if (++this.count > this.limit) {
      const first = this.map.keys().next().value as string;
      this.count -= this.map.get(first)!.length;
      this.map.delete(first);
    }
  }
  /**
   * A step before the blocks are cut (lanes, walkways, park paths), kept by everything it was given: an edit of one lot
   * leaves these as they were. The caller gets its own copy, since the plan is put together by changing it.
   */
  once<I, O>(name: string, input: I, make: (i: I) => O): O {
    const key = `${name}#${textHash(JSON.stringify(input))}`, had = this.get<never, O>(key)[0];
    if (had) { this.use(key, had); return structuredClone(had.remnants[0]!); }
    const out = make(input);
    this.put<never, O>(key, { zones: [], rowSig: '', dropped: 0, achievedOut: [], built: [], remnants: [structuredClone(out)] });
    return out;
  }
  /** The blocks taken from the store or put in it since `begin`: what the last run was put together from. */
  private used = new Map<PieceEntry<unknown, unknown>, string>();
  begin() { this.used.clear(); }
  use(key: string, e: unknown) { this.used.set(e as PieceEntry<unknown, unknown>, key); }
  usedNow(): StoredBlock[] { return [...this.used].map(([entry, key]) => ({ key, entry })); }
  /** Take in blocks finished earlier. One already held is left as it is. */
  seed(blocks: readonly StoredBlock[]) { for (const b of blocks) if (!this.map.get(b.key)?.some((e) => e.rowSig === b.entry.rowSig)) this.put(b.key, b.entry); }
  clear() { this.map.clear(); this.used.clear(); this.count = 0; }
}

const rulesKeys = new WeakMap<LoadedRuleset, string>();
/** A ruleset's content as text, once per loaded ruleset. */
export function rulesKey(r: LoadedRuleset): string {
  let k = rulesKeys.get(r);
  if (k === undefined) { k = JSON.stringify(r.rulesets); rulesKeys.set(r, k); }
  return k;
}

export const ringText = (ring: readonly Pt[]) => ring.map((v) => `${v.x},${v.y}`).join(';');
export const polyText = (p: Polygon) => [ringText(p.outer), ...p.holes.map(ringText)].join('|');

export function boxOf(polys: readonly Polygon[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const v of p.outer) { if (v.x < x0) x0 = v.x; if (v.y < y0) y0 = v.y; if (v.x > x1) x1 = v.x; if (v.y > y1) y1 = v.y; }
  return { x0, y0, x1, y1 };
}
export const diagonal = (b: Box) => Math.hypot(b.x1 - b.x0, b.y1 - b.y0);

/** The street edges, for reading the ones near a block. */
export function rowEdges(row: readonly Polygon[]): { box: Box; text: string }[] {
  const out: { box: Box; text: string }[] = [];
  for (const p of row) for (const ring of [p.outer, ...p.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    // Written from the lesser end, so an edge reads the same whichever way its ring runs.
    const [s, t] = a.x < b.x || (a.x === b.x && a.y <= b.y) ? [a, b] : [b, a];
    out.push({ box: { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) }, text: `${s.x},${s.y},${t.x},${t.y}` });
  }
  return out;
}

/** The street edges within reach of any of the zones, as one text. */
export function nearEdges(edges: readonly { box: Box; text: string }[], zones: readonly { box: Box; reach: number }[]): string {
  const near = (e: { box: Box }) => zones.some(({ box, reach }) => e.box.x1 >= box.x0 - reach && e.box.x0 <= box.x1 + reach && e.box.y1 >= box.y0 - reach && e.box.y0 <= box.y1 + reach);
  return edges.filter(near).map((e) => e.text).sort().join('/');
}

/** The zones for a block: the block itself (edges touching it), and each recorded distance reading (x, y, d). */
export function blockZones(poly: Polygon, reads: readonly number[]): { box: Box; reach: number }[] {
  const zones = [{ box: boxOf([poly]), reach: NEAR_REACH }];
  const seen = new Set<string>();
  for (let i = 0; i < reads.length; i += 3) {
    const k = `${reads[i]},${reads[i + 1]}`;
    if (seen.has(k)) continue;
    seen.add(k);
    zones.push({ box: { x0: reads[i]!, y0: reads[i + 1]!, x1: reads[i]!, y1: reads[i + 1]! }, reach: reads[i + 2]! + NEAR_REACH });
  }
  return zones;
}
