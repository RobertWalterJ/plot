/**
 * An invented ground surface used by the synthetic topographic fixtures and
 * their tests: a 400 m by 300 m (12 ha) site sloping gently south, with a
 * swale running north-south, a closed depression, and a low hill in the
 * north-east. Coordinates are made up (they sit in an MTM zone 10 style
 * range) and describe no real place.
 */
export const SITE = { x0: 300800, y0: 4834600, width: 400, height: 300 } as const;

/** The swale axis x position at a given y. */
export const swaleX = (y: number) => SITE.x0 + 230 + 0.1 * (y - SITE.y0);
export const PIT = { x: SITE.x0 + 110, y: SITE.y0 + 60 } as const;
export const HILL = { x: SITE.x0 + 300, y: SITE.y0 + 215 } as const;

export function terrainZ(x: number, y: number): number {
  const dx = x - SITE.x0, dy = y - SITE.y0;
  let z = 131 + 0.012 * dy - 0.003 * dx;
  z -= 0.6 * Math.exp(-(((x - swaleX(y)) / 8) ** 2));
  z -= 0.7 * Math.exp(-(((x - PIT.x) ** 2 + (y - PIT.y) ** 2) / 100));
  z += 2.5 * Math.exp(-(((x - HILL.x) ** 2 + (y - HILL.y) ** 2) / 900));
  return z;
}
