import { describe, expect, it } from 'vitest';
import {
  assertProjected, crsFromWkt, crsToLocal, fromWgs84, getCrs, georefProblem, gridScaleFactor, listCrs, localToCrs, localToLonLat,
  lonLatToLocal, scaleFactorNote, suggestCrs, toWgs84, transformPoint,
} from '../../src/geo/crs.ts';

/**
 * Control values come from PROJ 9.8.1 (pyproj), which carries the EPSG
 * registry, transforming a point within the same datum so no datum shift is
 * involved (lon/lat given in the CRS's own geographic system):
 *   NAD83      4269 -> 26917 and 32190
 *   NAD83(CSRS) 4617 -> 2958 and 2952
 *   NAD27(76)  4608 -> 2019 (pure projection, Clarke 1866)
 *   WGS 84     4326 -> 3857
 * The point is at -79.3841, 43.6534 (downtown Toronto, a public landmark area).
 */
const LL = { x: -79.3841, y: 43.6534 };
const mm = 1e-3;

describe('crs registry', () => {
  it('has the required systems with EPSG codes', () => {
    const ids = new Set(listCrs().map((d) => d.id));
    for (const c of [4326, 3857, 26915, 26916, 26917, 26918, 2958, 2959, 2952, 2019, 32188, 32189, 32190, 32191, 32192, 32193]) expect(ids.has(`EPSG:${c}`)).toBe(true);
    expect(ids.has('LOCAL')).toBe(true);
  });

  it('projects to UTM 17N and MTM 10 within 1 mm of PROJ', () => {
    const cases: [number, number, number][] = [
      [26917, 630305.9856362725, 4834646.499689087],
      [2958, 630305.9856362725, 4834646.499689087],
      [32190, 314148.9072493752, 4834835.035026477],
      [2952, 314148.9072493752, 4834835.035026477],
    ];
    for (const [code, x, y] of cases) {
      const p = fromWgs84(code, LL);
      expect(Math.abs(p.x - x), `x ${code}`).toBeLessThan(mm);
      expect(Math.abs(p.y - y), `y ${code}`).toBeLessThan(mm);
    }
  });

  it('projects to Web Mercator within 1 mm', () => {
    const p = fromWgs84(3857, LL);
    expect(Math.abs(p.x - -8836997.589082308)).toBeLessThan(mm);
    expect(Math.abs(p.y - 5411960.770289845)).toBeLessThan(mm);
  });

  it('round trips every projected system to 1 mm', () => {
    for (const d of listCrs()) {
      if (d.kind !== 'projected' || !d.zone) continue;
      const cm = d.zone.centralMeridian;
      const ll = { x: cm + 0.4, y: 44.2 };
      const back = toWgs84(d.id, fromWgs84(d.id, ll));
      expect(Math.abs(back.x - ll.x)).toBeLessThan(1e-8);
      expect(Math.abs(back.y - ll.y)).toBeLessThan(1e-8);
    }
  });

  it('converts between projected systems', () => {
    const utm = fromWgs84(26917, LL);
    const mtm = transformPoint(26917, 32190, utm);
    expect(Math.abs(mtm.x - 314148.9072493752)).toBeLessThan(mm);
    expect(Math.abs(mtm.y - 4834835.035026477)).toBeLessThan(mm);
  });

  it('flags NAD27(76) as approximate', () => {
    expect(getCrs(2019).approximate).toBeTruthy();
    // NAD27 grid northings sit about 200 m from NAD83 ones in southern Ontario (different ellipsoid), so
    // the two must not be mixed; check the offset is of that order rather than zero.
    const a = fromWgs84(2019, LL);
    const b = fromWgs84(2952, LL);
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    expect(d).toBeGreaterThan(100);
    expect(d).toBeLessThan(400);
  });

  it('rejects a geographic system for project geometry with a clear message', () => {
    expect(() => assertProjected(4326)).toThrow(/projected/i);
    expect(georefProblem({ crs: 'EPSG:4326' })).toMatch(/metres/);
    expect(georefProblem({ crs: 'EPSG:26917' })).toBeNull();
  });

  it('throws on an unknown code', () => {
    expect(() => getCrs('EPSG:1')).toThrow(/Unknown/);
  });
});

describe('WKT detection', () => {
  it('reads the EPSG authority of the registry WKT for every system', () => {
    for (const d of listCrs()) {
      if (!d.wkt) continue;
      const m = crsFromWkt(d.wkt);
      expect(m?.def.id).toBe(d.id);
      expect(m?.via).toBe('authority');
    }
  });

  it('reads an ESRI style prj by name', () => {
    const prj = 'PROJCS["NAD_1983_UTM_Zone_17N",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-81.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
    const m = crsFromWkt(prj);
    expect(m?.def.id).toBe('EPSG:26917');
    expect(m?.via).toBe('name');
  });

  it('matches by parameters when the name is unfamiliar', () => {
    const prj = 'PROJCS["Site grid",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",304800.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-79.5],PARAMETER["Scale_Factor",0.9999],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
    const m = crsFromWkt(prj);
    expect(m?.via).toBe('parameters');
    expect(m?.def.id).toBe('EPSG:32190');
  });

  it('registers an unknown projection as a custom system that transforms', () => {
    const prj = 'PROJCS["Odd grid",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",1000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-79.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]';
    const m = crsFromWkt(prj)!;
    expect(m.via).toBe('custom');
    expect(m.def.id).toMatch(/^WKT:/);
    const p = fromWgs84(m.def.id, { x: -79, y: 43 });
    expect(p.x).toBeCloseTo(1000, 3);
    expect(getCrs(m.def.id)).toBe(m.def);
  });

  it('returns null for text that is not a coordinate system', () => {
    expect(crsFromWkt('hello')).toBeNull();
    expect(crsFromWkt('')).toBeNull();
  });
});

describe('suggestions and scale', () => {
  it('suggests UTM 17N and MTM 10 for Toronto', () => {
    const ids = suggestCrs(-79.38, 43.65).map((s) => s.id);
    expect(ids[0]).toBe('EPSG:26917');
    expect(ids).toContain('EPSG:2952');
  });

  it('computes UTM scale factors', () => {
    expect(gridScaleFactor(26917, -81, 44)).toBeCloseTo(0.9996, 6);
    const k = gridScaleFactor(26917, -79.38, 43.65);
    expect(k).toBeGreaterThan(0.9996);
    expect(k).toBeLessThan(1.0);
    expect(scaleFactorNote(26917, -79.38, 43.65)).toMatch(/ppm/);
    expect(scaleFactorNote(4326, 0, 0)).toMatch(/no grid scale/);
  });
});

describe('project georeference', () => {
  const g = { crs: 'EPSG:26917', transform: { origin: { x: 630000, y: 4834000 }, rotation: Math.PI / 6, scale: 1.0004 } };
  it('round trips local metres through the similarity transform', () => {
    const p = { x: 123.456, y: -78.9 };
    const q = crsToLocal(g, localToCrs(g, p));
    expect(q.x).toBeCloseTo(p.x, 9);
    expect(q.y).toBeCloseTo(p.y, 9);
  });
  it('rotates counter-clockwise and scales', () => {
    const r = localToCrs({ crs: 'EPSG:26917', transform: { origin: { x: 10, y: 20 }, rotation: Math.PI / 2, scale: 2 } }, { x: 1, y: 0 });
    expect(r.x).toBeCloseTo(10, 9);
    expect(r.y).toBeCloseTo(22, 9);
  });
  it('goes to lon/lat and back, and is null when unreferenced', () => {
    const ll = localToLonLat(g, { x: 50, y: 50 })!;
    expect(ll.y).toBeGreaterThan(43);
    const back = lonLatToLocal(g, ll)!;
    expect(back.x).toBeCloseTo(50, 5);
    expect(localToLonLat({ crs: 'LOCAL' }, { x: 1, y: 1 })).toBeNull();
  });
});
