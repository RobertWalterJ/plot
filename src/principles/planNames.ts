/**
 * The names and numbers of a plan (SPEC 26.1). Every drawing, table, card and file reads them from here, so a street or a
 * block goes by one name everywhere. A street keeps its letter when others come and go. Lots carry their own number; blocks
 * continue from the highest lot, planned blocks first.
 */
import type { Polygon } from '../geometry/index.ts';
import { isSliver } from './slivers.ts';

export interface Named { id: string; /** Its letter, as a number from 0. */ no?: number | undefined; /** The person's own name for it. */ name?: string | undefined }

/** 0 is A, 25 is Z, 26 is AA. */
export function letters(i: number): string {
  let n = i, s = '';
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
}

/** The letter of each street, as a number: its own, or the first one free. */
export function streetNumbers(streets: readonly Named[]): number[] {
  const taken = new Set<number>(), own = streets.map((s) => { const n = s.no; if (n === undefined || !Number.isInteger(n) || n < 0 || taken.has(n)) return undefined; taken.add(n); return n; });
  let next = 0;
  return own.map((n) => { if (n !== undefined) return n; while (taken.has(next)) next++; taken.add(next); return next; });
}
/** The same streets, each with its letter set. The list itself where nothing changes. */
export function numbered<T extends Named>(streets: readonly T[]): T[] {
  const n = streetNumbers(streets);
  return streets.every((s, i) => s.no === n[i]) ? (streets as T[]) : streets.map((s, i) => (s.no === n[i] ? s : { ...s, no: n[i]! }));
}
/** Streets after a change, each still with the letter it had before; new ones take the first letters free. The list itself where the same streets stand in the same order. */
export function renumbered<T extends Named>(next: readonly T[], before: readonly Named[]): T[] {
  if (next.length === before.length && next.every((s, i) => s.id === before[i]!.id)) return next as T[];
  const n = streetNumbers(before), was = new Map(before.map((s, i) => [s.id, n[i]!]));
  return numbered(next.map((s) => (s.no === undefined && was.has(s.id) ? { ...s, no: was.get(s.id)! } : s)));
}
/** The name of every street by its id: "Street A", or the person's own. */
export function streetNames(streets: readonly Named[]): Map<string, string> {
  const n = streetNumbers(streets);
  return new Map(streets.map((s, i) => [s.id, s.name?.trim() || `Street ${letters(n[i]!)}`]));
}

export interface PlanBlock {
  number: number;
  /** Which list of the layout it is in, and where: `remnant` is a piece of the lots' layout, `bit` one the streets left. */
  of: 'open' | 'walkway' | 'remnant' | 'bit'; at: number;
  /** Its use; none where the land is undecided. */
  use?: string;
  /** The id of the planned block it is. */
  planned?: string;
  polygon: Polygon;
}
interface Laid { lots: readonly { number: number }[]; remnants: readonly { polygon: Polygon; use?: string | undefined; planned?: string | undefined }[]; openSpace?: readonly Polygon[] | undefined; walkways?: readonly { polygon: readonly Polygon[] }[] | undefined }

/** The numbered blocks of a layout: planned blocks, parks and other land in use, walkways, then undecided land. Pieces too small to be blocks take no number (slivers.ts). */
export function planBlocks(f: Laid, bits: readonly Polygon[] = []): PlanBlock[] {
  const rem = f.remnants.map((r, at) => ({ of: 'remnant' as const, at, polygon: r.polygon, ...(r.use ? { use: r.use } : {}), ...(r.planned ? { planned: r.planned } : {}), whole: !isSliver(r) })).filter((r) => r.whole).map(({ whole: _, ...r }) => r);
  const all: Omit<PlanBlock, 'number'>[] = [
    ...rem.filter((r) => r.planned),
    ...(f.openSpace ?? []).map((polygon, at) => ({ of: 'open' as const, at, use: 'park', polygon })),
    ...rem.filter((r) => !r.planned && r.use),
    ...(f.walkways ?? []).flatMap((w, at) => w.polygon.map((polygon) => ({ of: 'walkway' as const, at, use: 'walkway', polygon }))),
    ...rem.filter((r) => !r.planned && !r.use),
    ...bits.map((polygon, at) => ({ of: 'bit' as const, at, polygon })).filter((b) => !isSliver(b)),
  ];
  const last = Math.max(0, ...f.lots.map((l) => l.number));
  return all.map((b, i) => ({ number: last + i + 1, ...b }));
}

/** Compress sorted integers to ranges: [1,2,3,5] gives "1-3, 5". */
export function ranges(ns: readonly number[]): string {
  const a = [...new Set(ns)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let i = 0; i < a.length; ) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j]! + 1) j++;
    out.push(j > i ? `${a[i]}-${a[j]}` : String(a[i]));
    i = j + 1;
  }
  return out.join(', ');
}
