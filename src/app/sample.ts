import type { Pt, Ring } from '../geometry/index.ts';

/** An invented irregular lot of about one hectare, in metres. */
export const SAMPLE_SITE: Ring = [
  { x: 0, y: 0 },
  { x: 118, y: 6 },
  { x: 126, y: 58 },
  { x: 104, y: 104 },
  { x: 52, y: 96 },
  { x: 14, y: 82 },
  { x: -4, y: 40 },
];

/**
 * An invented 10 ha rectangular parcel (400 m by 250 m) with sketched local
 * streets, mirroring fixtures/subdivision-10ha.json. Streets A to C run east
 * to west and D runs north to south, one metre short of each edge so the
 * generator's snapping is exercised.
 */
export const SAMPLE_SUBDIVISION_SITE: Ring = [
  { x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 250 }, { x: 0, y: 250 },
];

const line = (...c: [number, number][]): Pt[] => c.map(([x, y]) => ({ x, y }));

export const SAMPLE_SUBDIVISION_STREETS: { id: string; roadClass: string; points: Pt[] }[] = [
  { id: 'A', roadClass: 'local', points: line([0, 40], [400, 40]) },
  { id: 'B', roadClass: 'local', points: line([0, 125], [400, 125]) },
  { id: 'C', roadClass: 'local', points: line([0, 210], [400, 210]) },
  { id: 'D', roadClass: 'local', points: line([200, 1], [200, 249]) },
];
