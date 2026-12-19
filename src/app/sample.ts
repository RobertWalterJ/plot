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

/**
 * An invented irregular site of about 11 ha, the same outline as
 * fixtures/curvilinear-site.json (synthetic, not a real parcel).
 */
export const SAMPLE_SUBURB_SITE: Ring = [
  [0, 40], [150, 0], [330, 22], [450, 95], [445, 235], [310, 310], [125, 292], [25, 220], [-12, 120],
].map(([x, y]) => ({ x: x!, y: y! }));

/**
 * Sketched streets for the suburb sample on the Toronto road classes: a
 * collector through the long axis, one crescent and five courts. Corners are
 * rounded by the default radius unless a street sets its own.
 */
export const SAMPLE_SUBURB_STREETS: { id: string; roadClass: string; points: Pt[]; corner?: number; culDeSac?: boolean }[] = [
  { id: 'C', roadClass: 'major-local', points: line([-8, 125], [140, 175], [300, 132], [447, 180]), corner: 70 },
  { id: 'X', roadClass: 'minor-local', points: line([270, 140], [249, 61], [374, 70], [348, 148]), corner: 40 },
  { id: 'K1', roadClass: 'minor-local', points: line([30, 138], [56, 62]), culDeSac: true },
  { id: 'K2', roadClass: 'minor-local', points: line([198, 159], [219, 237]), culDeSac: true },
  { id: 'K3', roadClass: 'minor-local', points: line([212, 156], [192, 78]), culDeSac: true },
  { id: 'K4', roadClass: 'minor-local', points: line([280, 137], [298, 215]), culDeSac: true },
  { id: 'K5', roadClass: 'minor-local', points: line([377, 157], [352, 233]), culDeSac: true },
];
