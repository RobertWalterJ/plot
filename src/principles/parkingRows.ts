/**
 * Rows of parking spaces along a line, shared by the shops, apartment and main street layouts: accessible spaces first,
 * planted islands at intervals and at ends that meet an aisle, and gaps kept clear for walks and drives. Pure functions.
 */
import type { RowStandards } from '../generators/parking/index.ts';

export type CellKind = 'space' | 'accessible' | 'access-aisle' | 'island';
export type Cell = { lo: number; hi: number; kind: CellKind };
/** One row: where it runs, what is kept clear in it, and an end that needs an island because an aisle passes it. */
export interface RowRun { lo: number; hi: number; gaps?: readonly { lo: number; hi: number }[]; endIsland?: boolean }

const HAIR = 1e-6;

/** Fill rows of parking, nearest the building first. Empty where the accessible spaces do not fit in the first row. */
export function fillRows(rows: readonly RowRun[], q: Omit<RowStandards, 'aisle' | 'length'>, wanted = Infinity): Cell[][] {
  const run = (groups: ReturnType<RowStandards['accessible']>) => rows.map(({ lo, hi: end, gaps = [], endIsland }, i) => {
    const out: Cell[] = [], hi = endIsland ? end - q.islandWidth : end;
    /** Where something this wide next stands clear of every gap. */
    const clear = (x: number, w: number) => { for (let k = 0; k <= gaps.length; k++) { const g = gaps.find((s) => x < s.hi - HAIR && x + w > s.lo + HAIR); if (!g) break; x = g.hi; } return x; };
    let x = lo, since = 0;
    if (!i) for (const g of groups) {
      const w = g.reduce((s, c) => s + c.w, 0);
      x = clear(x, w);
      if (x + w > hi + HAIR) return null;
      for (const c of g) { out.push({ lo: x, hi: x + c.w, kind: c.kind === 'access-aisle' ? c.kind : 'accessible' }); x += c.w; }
    }
    for (;;) {
      const next = clear(x, q.width);
      if (next !== x) { x = next; since = 0; }
      if (x + q.width > hi + HAIR) break;
      if (q.islandEvery > 0 && since >= q.islandEvery) {
        // An island with no space after it would only shorten the row.
        if (x + q.islandWidth + q.width > hi + HAIR) break;
        const at = clear(x, q.islandWidth);
        if (at === x) { out.push({ lo: x, hi: x + q.islandWidth, kind: 'island' }); x += q.islandWidth; } else x = at;
        since = 0;
        continue;
      }
      out.push({ lo: x, hi: x + q.width, kind: 'space' });
      x += q.width; since++;
    }
    if (endIsland) out.push({ lo: end - q.islandWidth, hi: end, kind: 'island' });
    return out;
  });
  const plain = run([]) as Cell[][], groups = q.accessible(Math.min(spacesIn(plain), wanted));
  if (!groups.length) return plain;
  const full = run(groups);
  return full.every((r) => r) ? (full as Cell[][]) : [];
}

export const spacesIn = (rows: readonly Cell[][]): number => rows.reduce((s, r) => s + r.filter((c) => c.kind === 'space' || c.kind === 'accessible').length, 0);
