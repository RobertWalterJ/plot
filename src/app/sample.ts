import type { Pt, Ring } from '../geometry/index.ts';
import type { SiteAccess } from './access.ts';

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
 * Streets for the suburb sample on the Toronto road classes, as the
 * curvilinear proposer lays them out for this site (fixtures/curvilinear-site.json):
 * a collector through the long axis and straight, parallel courts a court
 * spacing apart (two lot depths plus the local right-of-way), so the lots
 * between them back onto one shared rear line. Courts across the collector line up as four-way crossings. Corners are rounded by the
 * default radius unless a street sets its own.
 */
export const SAMPLE_SUBURB_STREETS: { id: string; roadClass: string; points: Pt[]; corner?: number; culDeSac?: boolean }[] = [
  { id: 'C1', roadClass: 'major-local', points: line([-11.02, 113.47], [146.103, 108.183], [304.292, 135.026], [446.567, 191.12]), corner: 70 },
  { id: 'K1', roadClass: 'minor-local', points: line([76.487, 110.525], [61.012, 201.721]), culDeSac: true },
  { id: 'K2', roadClass: 'minor-local', points: line([158.188, 110.233], [133.343, 256.64]), culDeSac: true },
  { id: 'K3', roadClass: 'minor-local', points: line([237.553, 123.701], [213.043, 268.136]), culDeSac: true },
  { id: 'K4', roadClass: 'minor-local', points: line([316.468, 139.827], [293.463, 275.389]), culDeSac: true },
  { id: 'K5', roadClass: 'minor-local', points: line([392.998, 170], [383.044, 228.661]), culDeSac: true },
  { id: 'K6', roadClass: 'minor-local', points: line([76.487, 110.525], [86.442, 51.864]), culDeSac: true },
  { id: 'K7', roadClass: 'minor-local', points: line([158.188, 110.233], [170.819, 35.797]), culDeSac: true },
  { id: 'K8', roadClass: 'minor-local', points: line([237.553, 123.701], [250.854, 45.322]), culDeSac: true },
  { id: 'K9', roadClass: 'minor-local', points: line([316.468, 139.827], [329.768, 61.447]), culDeSac: true },
  { id: 'K10', roadClass: 'minor-local', points: line([392.998, 170], [403.789, 106.409]), culDeSac: true },
];

/**
 * Invented confirmed access points for the samples (SPEC 4.4): two full-movement points each, where the boundary
 * abuts an invented external street. The suburb's are at the ends of its collector; the 10 ha parcel's at the
 * middle of its west and east edges. Synthetic, like the outlines.
 */
export const SAMPLE_SUBURB_ACCESS: SiteAccess[] = [
  { id: 'a1', at: { x: -11.02, y: 113.47 }, externalClass: 'major-local', movement: 'full' },
  { id: 'a2', at: { x: 446.57, y: 191.12 }, externalClass: 'major-local', movement: 'full' },
];

export const SAMPLE_SUBDIVISION_ACCESS: SiteAccess[] = [
  { id: 'a1', at: { x: 0, y: 125 }, externalClass: 'major-local', movement: 'full' },
  { id: 'a2', at: { x: 400, y: 125 }, externalClass: 'major-local', movement: 'full' },
];
