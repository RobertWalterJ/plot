/** The building and parking a person set on a block, read back from a saved project. */
import { describe, expect, it } from 'vitest';
import { cleanBuilding, cleanParking } from '../../src/app/brief.ts';

describe('saved building and parking settings', () => {
  it('reads the walkway parking of older projects as the parking level', () => {
    expect(cleanParking({ walkwayRows: 'underground' })).toEqual({ level: 'underground' });
    expect(cleanParking({ walkwayRows: 'surface' })).toBeUndefined();
    expect(cleanParking({ level: 'surface', walkwayRows: 'underground' })).toEqual({ level: 'surface' });
    expect(cleanParking({ level: 'sideways' })).toBeUndefined();
  });
  it('keeps whole storeys and drops what is not a number of them', () => {
    expect(cleanBuilding({ storeys: 8, zone: 'RM2' })).toEqual({ storeys: 8, zone: 'RM2' });
    for (const storeys of [0, -3, Number.NaN, 'six']) expect(cleanBuilding({ storeys })).toBeUndefined();
    expect(cleanBuilding(null)).toBeUndefined();
  });
});
