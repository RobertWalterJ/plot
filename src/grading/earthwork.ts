import type { Grid } from '../terrain/grid.ts';
import { WITHIN, cellMeans } from '../terrain/tin.ts';
import type { Earthwork } from './types.ts';

export interface EarthworkResult extends Earthwork {
  /** Proposed minus existing, per cell (m). NaN outside the mask. Positive is fill. */
  difference: Float64Array;
}

interface Change { /** Net change in level (m), up is positive. NaN with no data. */ d: number; /** Mean depth of fill and of cut over the cell (m). */ up: number; down: number; /** Share of the cell measured, and asked for. */ share: number; asked: number }
/**
 * The change in level of each cell. Where both grids were read from surfaces the net change is the exact mean over the cell,
 * so a wall or curb counts by the ground on each side of it wherever it falls in the cell, and points within the cell tell
 * cut from fill; otherwise it is the change at the middle. With a mask the mask decides the land and each of its cells counts
 * whole; without one a cell at the edge counts for the part of it the surfaces cover.
 */
function changes(existing: Grid, proposed: Grid, masked: boolean): (c: number) => Change {
  const a = cellMeans(existing), b = cellMeans(proposed), wide = existing.nx * WITHIN;
  return (c) => {
    const e = existing.z[c]!, p = proposed.z[c]!;
    const sa = a ? a.share[c]! : Number.isNaN(e) ? 0 : 1, sb = b ? b.share[c]! : Number.isNaN(p) ? 0 : 1, asked = masked ? 1 : Math.max(sa, sb);
    // Means over different parts of a cell are not compared: the middle is used there.
    const mean = a && b && Math.abs(sa - sb) < 1e-6 && (!masked || sa === 1) ? b.mean[c]! - a.mean[c]! : NaN;
    if (Number.isNaN(mean)) return { d: p - e, up: Math.max(0, p - e), down: Math.max(0, e - p), share: masked ? 1 : Math.min(sa, sb), asked };
    let up = 0, down = 0, n = 0;
    const i = (c % existing.nx) * WITHIN, j = Math.floor(c / existing.nx) * WITHIN;
    for (let y = j; y < j + WITHIN; y++) for (let x = i; x < i + WITHIN; x++) { const v = b!.within[y * wide + x]! - a!.within[y * wide + x]!; if (Number.isNaN(v)) continue; n++; if (v > 0) up += v; else down -= v; }
    // The points only split the cell; the exact mean sets the net, shared between the two by size.
    if (!(up > 0) || !(down > 0)) { up = Math.max(0, mean); down = Math.max(0, -mean); } else { up /= n; down /= n; const by = (mean - (up - down)) / (up + down); up *= 1 + by; down *= 1 - by; if (up < 0 || down < 0) { up = Math.max(0, mean); down = Math.max(0, -mean); } }
    return { d: mean, up, down, share: masked ? 1 : sa, asked };
  };
}

/**
 * Grid-method cut and fill between two grids with the same cells. Each cell
 * contributes (proposed - existing) x cell area; cut and fill are tallied
 * separately. `mask` limits the work to cells set to 1. Cells with no data in
 * either grid are left out, and the result says how much land that is. An
 * estimate: accuracy is limited by the cell size.
 *
 * `fillPerCut` is the compacted fill that a unit of cut yields (shrink and
 * swell); 1 means no adjustment. `excessSoilThreshold` is the O. Reg. 406/19
 * volume read from the ruleset, or null when the ruleset has none.
 */
export function earthwork(existing: Grid, proposed: Grid, mask?: Uint8Array, fillPerCut = 1, excessSoilThreshold: number | null = null): EarthworkResult {
  if (existing.nx !== proposed.nx || existing.ny !== proposed.ny || existing.cell !== proposed.cell) throw new Error('Cut and fill need grids with the same cells.');
  const a = existing.cell * existing.cell;
  const difference = new Float64Array(existing.z.length).fill(NaN);
  const change = changes(existing, proposed, !!mask);
  let cut = 0, fill = 0, area = 0, asked = 0;
  for (let c = 0; c < existing.z.length; c++) {
    if (mask && !mask[c]) continue;
    const { d, up, down, share, asked: of } = change(c);
    asked += of * a;
    if (Number.isNaN(d) || !share) continue;
    difference[c] = d;
    area += share * a;
    fill += up * share * a; cut += down * share * a;
  }
  const missing = asked - area;
  const noData = missing > asked * 1e-6 ? `No data for ${Math.round(missing)} m2 of the ${Math.round(asked)} m2: cut and fill there are not counted, so the true volumes differ.` : null;
  const available = cut * fillPerCut;
  const importVolume = Math.max(0, fill - available);
  const exportVolume = fillPerCut > 0 ? Math.max(0, (available - fill) / fillPerCut) : 0;
  const note = excessSoilThreshold === null
    ? 'No excess soil threshold is loaded. Soil taken off site is excess soil under O. Reg. 406/19: ask a qualified person.'
    : exportVolume >= excessSoilThreshold
      ? `Estimated export of ${Math.round(exportVolume)} m3 is at or above ${excessSoilThreshold} m3, the O. Reg. 406/19 Registry notice volume (it applies in an area of settlement unless the whole area is residential, institutional, parkland or agricultural). A qualified person must confirm which triggers apply.`
      : `Estimated export of ${Math.round(exportVolume)} m3 is below the ${excessSoilThreshold} m3 O. Reg. 406/19 Registry notice volume. Soil taken off site is still excess soil: tracking, testing and reuse-site rules apply. A qualified person must confirm.`;
  return { cut, fill, net: cut - fill, importVolume, exportVolume, area, asked, noData, excessSoilNote: note, estimate: true, difference };
}

export interface RegionTally { cut: number; fill: number; area: number }

/**
 * Cut and fill per region over the cells of a mask. `region[c]` is the region
 * index of cell c (or -1). Same method as `earthwork`, kept light so a
 * balancing loop can call it for each trial.
 */
export function earthworkByRegion(existing: Grid, proposed: Grid, mask: Uint8Array, region: Int16Array, regions: number): RegionTally[] {
  const a = existing.cell * existing.cell;
  const out: RegionTally[] = Array.from({ length: regions }, () => ({ cut: 0, fill: 0, area: 0 }));
  const change = changes(existing, proposed, true);
  for (let c = 0; c < existing.z.length; c++) {
    const r = region[c]!;
    if (!mask[c] || r < 0) continue;
    const { d, up, down } = change(c), t = out[r]!;
    if (Number.isNaN(d)) continue;
    t.area += a;
    t.fill += up * a; t.cut += down * a;
  }
  return out;
}
