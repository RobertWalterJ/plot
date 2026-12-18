import type { ParkingParams } from '../generators/parking/types.ts';
import type { ParamsForm } from './defaults.ts';

/** Plain-data conversion from the form to the generator's parameters. */
export function toParkingParams(f: ParamsForm): ParkingParams {
  const p: ParkingParams = {
    stallAngles: [...f.stallAngles],
    perimeterStrip: f.perimeterStrip,
    islandEvery: f.islandEvery,
    islandWidth: f.islandWidth,
    typeAPolicy: f.typeA.kind === 'count' ? { kind: 'count', count: f.typeA.count } : { kind: f.typeA.kind },
    use: f.use,
    parkingZone: f.parkingZone,
    maxOptions: f.maxOptions,
  };
  if (f.requiredMin !== null || f.requiredMax !== null) {
    p.requiredParking = {};
    if (f.requiredMin !== null) p.requiredParking.min = f.requiredMin;
    if (f.requiredMax !== null) p.requiredParking.max = f.requiredMax;
  }
  return p;
}
