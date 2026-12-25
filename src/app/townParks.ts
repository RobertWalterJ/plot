/** The park types and path width of a project's municipality, or another's with a note saying so where its own were not found. */
import { resolve } from '../rules/index.ts';
import { parkTypes, type ParkType } from '../principles/parkTypes.ts';
import { loadTown, townOf } from './rulesets.ts';

/** Whose park sizes stand in where a town's own were not found: the fullest table read. */
const STAND_IN = 'ottawa';
export interface TownParks { town: string; types: ParkType[]; /** Why another town's table is used. */ note: string | null; path: number }

export function townParks(id: string | null | undefined): TownParks {
  const own = loadTown(id, 'parks'), mine = own ? parkTypes(own) : [], other = loadTown(STAND_IN, 'parks')!, name = townOf(id)?.name ?? null, stand = townOf(STAND_IN)!.name;
  return {
    town: mine.length ? name! : stand, types: mine.length ? mine : parkTypes(other), path: resolve(own?.rules.has('park.path.width') ? own : other, 'park.path.width').value,
    note: mine.length ? null : name ? `Park sizes in force for ${name} were not found, so ${stand}'s are shown. Ask the municipality.` : `No municipality is chosen, so ${stand}'s park sizes are shown.`,
  };
}
export const pathWidth = (id: string | null | undefined): number => townParks(id).path;
