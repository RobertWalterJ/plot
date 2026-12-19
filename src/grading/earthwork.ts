import type { Grid } from '../terrain/grid.ts';
import type { Earthwork } from './types.ts';

export interface EarthworkResult extends Earthwork {
  /** Proposed minus existing, per cell (m). NaN outside the mask. Positive is fill. */
  difference: Float64Array;
}

/**
 * Grid-method cut and fill between two grids with the same cells. Each cell
 * contributes (proposed - existing) x cell area; cut and fill are tallied
 * separately. `mask` limits the work to cells set to 1. Cells with no data in
 * either grid are skipped. An estimate: accuracy is limited by the cell size.
 *
 * `fillPerCut` is the compacted fill that a unit of cut yields (shrink and
 * swell); 1 means no adjustment. `excessSoilThreshold` is the O. Reg. 406/19
 * volume read from the ruleset, or null when the ruleset has none.
 */
export function earthwork(existing: Grid, proposed: Grid, mask?: Uint8Array, fillPerCut = 1, excessSoilThreshold: number | null = null): EarthworkResult {
  if (existing.nx !== proposed.nx || existing.ny !== proposed.ny || existing.cell !== proposed.cell) throw new Error('Cut and fill need grids with the same cells.');
  const a = existing.cell * existing.cell;
  const difference = new Float64Array(existing.z.length).fill(NaN);
  let cut = 0, fill = 0, area = 0;
  for (let c = 0; c < existing.z.length; c++) {
    if (mask && !mask[c]) continue;
    const e = existing.z[c]!, p = proposed.z[c]!;
    if (Number.isNaN(e) || Number.isNaN(p)) continue;
    const d = p - e;
    difference[c] = d;
    area += a;
    if (d > 0) fill += d * a; else cut -= d * a;
  }
  const available = cut * fillPerCut;
  const importVolume = Math.max(0, fill - available);
  const exportVolume = fillPerCut > 0 ? Math.max(0, (available - fill) / fillPerCut) : 0;
  const note = excessSoilThreshold === null
    ? 'No excess soil threshold is loaded. Soil taken off site is excess soil under O. Reg. 406/19: ask a qualified person.'
    : exportVolume >= excessSoilThreshold
      ? `Estimated export of ${Math.round(exportVolume)} m3 is at or above ${excessSoilThreshold} m3, the O. Reg. 406/19 Registry notice volume (it applies in an area of settlement unless the whole area is residential, institutional, parkland or agricultural). A qualified person must confirm which triggers apply.`
      : `Estimated export of ${Math.round(exportVolume)} m3 is below the ${excessSoilThreshold} m3 O. Reg. 406/19 Registry notice volume. Soil taken off site is still excess soil: tracking, testing and reuse-site rules apply. A qualified person must confirm.`;
  return { cut, fill, net: cut - fill, importVolume, exportVolume, area, excessSoilNote: note, estimate: true, difference };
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
  for (let c = 0; c < existing.z.length; c++) {
    const r = region[c]!;
    if (!mask[c] || r < 0) continue;
    const e = existing.z[c]!, p = proposed.z[c]!;
    if (Number.isNaN(e) || Number.isNaN(p)) continue;
    const d = p - e, t = out[r]!;
    t.area += a;
    if (d > 0) t.fill += d * a; else t.cut -= d * a;
  }
  return out;
}
