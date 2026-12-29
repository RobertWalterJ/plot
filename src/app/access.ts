/**
 * Access points (SPEC 4.4): where traffic may enter the site, stored on the boundary.
 * Points in the project are confirmed by the person; suggestions are worked out from
 * reference streets and kept rights-of-way that abut the boundary, and never reach a
 * generator until the person uses one. Pure: no browser APIs.
 */
import { streetLabel } from './streetFaults.ts';
import { polygon, type Polygon, type Pt } from '../geometry/index.ts';
import type { AccessPoint } from '../principles/curvilinear.ts';
import { estimateTraffic, type TrafficEstimate } from '../principles/traffic.ts';
import { externalClassOf, type ExternalClass } from '../principles/mainStreets.ts';
import { TRAFFIC_DEFAULTS } from '../principles/trafficDefaults.ts';
import type { NetLine } from '../principles/network.ts';
import { constraintRegion } from '../survey/geom.ts';
import { effectiveChoice } from '../survey/state.ts';
import type { SurveyReviewState } from '../survey/types.ts';
import type { Surroundings } from '../geo/surroundings.ts';
import { cleanMark, type Marked } from './decisionMarks.ts';
import { connections } from './surroundings.ts';
import type { RefLayer, ReservedOpenSpace } from './docmodel.ts';
import { resolve, resolveIfApplicable, type LoadedRuleset, type Violation } from '../rules/index.ts';

/** How a point is used. A pedestrian point carries no vehicles: streets ignore it and a walkway runs in from it. */
export type AccessMovement = AccessPoint['movement'] | 'pedestrian';

/** The points vehicles use, today or later. */
export const vehicular = <T extends { movement: AccessMovement; approval?: Approval }>(points: readonly T[]) => usable(points).filter((p): p is T & { movement: AccessPoint['movement'] } => p.movement !== 'pedestrian');

/**
 * What the authority for the road outside has said about an opening. That the person wants a point is their decision;
 * this is somebody else's, so Plot never sets it, and a point with neither answer is not confirmed.
 */
export type Approval = 'approved' | 'refused';
export const APPROVAL_LABEL: Record<Approval | 'none', string> = { none: 'Permission not confirmed', approved: 'Permission given', refused: 'Permission refused' };
/** The points streets, walkways and checks may use: all but those refused. */
export const usable = <T extends { approval?: Approval }>(points: readonly T[]): T[] => points.filter((p) => p.approval !== 'refused');

/** A confirmed access point in the project. */
export interface SiteAccess extends Marked {
  id: string;
  at: Pt;
  /** Road class of the external street it meets: local, collector or arterial (`externalClassOf` reads older names). */
  externalClass: string;
  movement: AccessMovement;
  /** Least distance to the next access and to the first internal junction (m), when the person sets one (SPEC 4.4). */
  minSpacing?: number;
  /** What the road authority has said, and the letter, drawing or meeting it was said in. */
  approval?: Approval;
  approvalFrom?: string;
}

/** A proposed access point: shown to the person, never used until confirmed. */
export interface AccessSuggestion { key: string; at: Pt; from: string; /** Class of the street outside, where the surroundings give it. */ externalClass?: ExternalClass }

export const MOVEMENT_LABEL: Record<AccessMovement, string> = { full: 'Full movement', 'right-in-right-out': 'Right-in, right-out', 'future-connection': 'Future connection', pedestrian: 'Pedestrian only' };

/** What the menu calls each class of outside road. */
export const EXTERNAL_LABEL: Record<ExternalClass, string> = { local: 'Local road', collector: 'Collector', arterial: 'Arterial' };

/** How near a street must run to the boundary to count as abutting it (m): a drawing tolerance, not a standard. */
const ABUT = 1.0;
/** Suggestions closer than this to a confirmed point are already covered (m): a drawing tolerance. */
const COVERED = 5;
/** The same for a street read from the map, whose line is less exact (m). */
const SAME_STREET = 20;

/** Nearest point on a closed ring, with the edge index. */
export function snapToBoundary(p: Pt, ring: readonly Pt[]): { at: Pt; edge: number; dist: number } {
  let best = { at: ring[0] ?? p, edge: 0, dist: Infinity };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best.dist) best = { at: q, edge: i, dist: d };
  });
  return best;
}

/** Clean saved access points: drop malformed ones and keep known movements. */
export function sanitiseAccessPoints(raw: unknown): SiteAccess[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x): SiteAccess[] => {
    if (!x || typeof x !== 'object') return [];
    const a = x as Partial<SiteAccess>;
    if (!a.at || !Number.isFinite(a.at.x) || !Number.isFinite(a.at.y)) return [];
    return [{
      id: typeof a.id === 'string' ? a.id : `a${Math.round(a.at.x)}_${Math.round(a.at.y)}`,
      at: { x: a.at.x, y: a.at.y },
      externalClass: externalClassOf(typeof a.externalClass === 'string' ? a.externalClass : ''),
      movement: a.movement === 'right-in-right-out' || a.movement === 'future-connection' || a.movement === 'pedestrian' ? a.movement : 'full',
      ...(typeof a.minSpacing === 'number' && a.minSpacing > 0 ? { minSpacing: a.minSpacing } : {}),
      ...(a.approval === 'approved' || a.approval === 'refused' ? { approval: a.approval, ...(typeof a.approvalFrom === 'string' && a.approvalFrom.trim() ? { approvalFrom: a.approvalFrom.trim().slice(0, 200) } : {}) } : {}),
      ...cleanMark(a),
    }];
  });
}

/** What the street solver takes: the confirmed points, snapped to the boundary. */
export function solverAccess(points: readonly SiteAccess[], ring: readonly Pt[]): AccessPoint[] {
  return vehicular(points).map((p) => ({ id: p.id, at: ring.length >= 3 ? snapToBoundary(p.at, ring).at : p.at, externalClass: p.externalClass, movement: p.movement, ...(p.minSpacing ? { minSpacing: p.minSpacing } : {}) }));
}

/** A place where a street of the plan meets the edge of the site, with the access point there, if there is one. */
export interface Opening { street: string; label: string; /** Which end of the street, by compass. */ end: string; at: Pt; access: SiteAccess | null }
/** How near a street end must be to the edge to meet it, and to a point to be that point (m). Drawing tolerances: a street end farther from the edge is not an opening. */
const ENDS = { edge: 2, point: 10 } as const;
const COMPASS = ['east', 'northeast', 'north', 'northwest', 'west', 'southwest', 'south', 'southeast'] as const;
const endOf = (at: Pt, other: Pt) => `${COMPASS[(Math.round(Math.atan2(at.y - other.y, at.x - other.x) / (Math.PI / 4)) + 8) % 8]} end`;
/** Every place a street meets the edge of the site, whoever drew it, in the order of the streets. */
export function openingsOf(ring: readonly Pt[], streets: readonly { id: string; points: readonly Pt[] }[], access: readonly SiteAccess[]): Opening[] {
  if (ring.length < 3) return [];
  return streets.flatMap((s) => [s.points[0]!, s.points[s.points.length - 1]!].flatMap((at, k, ends): Opening[] => {
    if (snapToBoundary(at, ring).dist > ENDS.edge) return [];
    const near = access.map((a) => ({ a, d: Math.hypot(a.at.x - at.x, a.at.y - at.y) })).filter((x) => x.d <= ENDS.point).sort((x, y) => x.d - y.d)[0];
    return [{ street: s.id, label: streetLabel(streets, s.id), end: endOf(at, ends[1 - k]!), at, access: near?.a ?? null }];
  }));
}
/** Streets drawn to a point that has been refused: they stay where they are until the person moves them. */
export const refusedInUse = (o: readonly Opening[]): Opening[] => o.filter((x) => x.access?.approval === 'refused');

/** The single-access flag (SPEC 4.4): exactly one confirmed access point. No threshold or rule is applied (OPEN_QUESTIONS D11). */
export function singleAccess(points: readonly SiteAccess[]): boolean {
  return vehicular(points).filter((p) => p.movement !== 'future-connection').length === 1;
}

export const SINGLE_ACCESS_SHEET_NOTE = 'SINGLE ACCESS: THE SITE HAS ONE CONFIRMED ACCESS POINT.';
export const SINGLE_ACCESS_NOTE = 'Single access: the site has one confirmed access point. Some municipalities and fire access rules treat this specially; no rule is applied until a ruleset supplies one.';

/**
 * The right-in, right-out only flag (SPEC 4.4), subdivision mode only: no confirmed full-movement point, but at least
 * one right-in, right-out point. The network is still proposed. In site plan mode a single right-in, right-out access
 * is allowed and only the single-access note applies.
 */
export function riroOnly(all: readonly SiteAccess[]): boolean {
  const points = usable(all);
  return !points.some((p) => p.movement === 'full') && points.some((p) => p.movement === 'right-in-right-out');
}

export const RIRO_ONLY_SHEET_NOTE = 'RIGHT-IN, RIGHT-OUT ONLY: THE SITE HAS NO FULL-MOVEMENT ACCESS POINT.';
export const RIRO_ONLY_NOTE = 'Right-in, right-out only: the site has no full-movement access point. The street network is proposed; whether this is acceptable for a subdivision is for review. No threshold is applied until a ruleset supplies one.';

export const RIRO_ONLY_CITATION = {
  document: 'Plot SPEC.md',
  clause: '4.4',
  text: 'In subdivision mode, where the only access, or the only full-movement access, is right-in, right-out, the network is still proposed and the condition is flagged for review. A threshold applies only where a ruleset supplies one (OPEN_QUESTIONS D11, Y10).',
};

/** Ruleset id for a unit count above which a right-in, right-out only subdivision is flagged; no shipped ruleset has one. */
export const RIRO_ONLY_RULE = 'access.riroOnly.units.max';

/**
 * The `design.access.riroOnly` check for a subdivision: one advisory per right-in, right-out point when no point is
 * full movement. With a ruleset threshold (RIRO_ONLY_RULE) it is raised only above that many units, with its citation.
 */
export function checkRiroOnly(points: readonly SiteAccess[], units: number, rules?: LoadedRuleset): Violation[] {
  if (!riroOnly(points)) return [];
  const rule = rules?.rules.has(RIRO_ONLY_RULE) ? resolveIfApplicable(rules, RIRO_ONLY_RULE, {}) : null;
  if (rule && units <= rule.value) return [];
  return points.filter((p) => p.movement === 'right-in-right-out').map((p) => ({
    ruleId: rule?.ruleId ?? 'design.access.riroOnly',
    title: rule ? `Right-in, right-out only access for ${units} units` : 'Right-in, right-out only: no full-movement access point (advisory)',
    citation: rule?.citation ?? RIRO_ONLY_CITATION,
    comparator: rule ? 'max' as const : 'min' as const,
    unit: 'count' as const,
    required: rule ? rule.value : 1,
    provided: rule ? units : 0,
    delta: rule ? units - rule.value : -1,
    geometryRef: p.id,
  }));
}

/** Ruleset id for the most vehicles a day a local street should carry. */
export const LOCAL_VOLUME_RULE = 'road.traffic.volume.local.max';

/** The estimated traffic on the streets, from the homes on them, with an advisory for each street over the ruleset's volume. */
export function checkTraffic(points: readonly SiteAccess[], streets: readonly NetLine[], homes: readonly { at: Pt; units: number; trips?: number }[], rules?: LoadedRuleset): { traffic: TrafficEstimate; violations: Violation[] } {
  const traffic = estimateTraffic({ streets, homes, access: vehicular(points), tripsPerHome: resolve(TRAFFIC_DEFAULTS, 'design.traffic.tripsPerHome').value });
  const rule = rules?.rules.has(LOCAL_VOLUME_RULE) ? resolveIfApplicable(rules, LOCAL_VOLUME_RULE, {}) : null;
  const violations = !rule ? [] : traffic.streets.filter((s) => s.volume > rule.value).map((s) => ({
    ruleId: rule.ruleId, title: 'Estimated traffic is that of a collector, not a local street: confirm its class and width with the municipality, or add an access point (advisory)',
    citation: rule.citation, comparator: 'max' as const, unit: 'count' as const, required: rule.value, provided: Math.round(s.volume), delta: Math.round(s.volume) - rule.value, geometryRef: s.id,
  }));
  return { traffic, violations };
}

/** Middle of the stretch of boundary that runs within ABUT of the given lines, or null. */
function abutment(ring: readonly Pt[], lines: readonly Pt[][]): Pt | null {
  const hits: Pt[] = [];
  const near = (q: Pt) => lines.some((l) => l.length >= 2 && snapToBoundary(q, l).dist <= ABUT);
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!, n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k < n; k++) {
      const q = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
      if (near(q)) hits.push(q);
    }
  });
  if (!hits.length) return null;
  const mid = hits[Math.floor(hits.length / 2)]!;
  return snapToBoundary(mid, ring).at;
}

/** Natural land the person keeps: no way in is proposed on it. */
export const keptLand = (open: readonly ReservedOpenSpace[] | undefined): Polygon[] => (open ?? []).filter((o) => o.source === 'user' && o.use === 'conservation').map((o) => polygon([...o.ring]));

/** Proposed access points: one per reference street or kept right-of-way that abuts the boundary, and where streets round the site end at it or across from it, less those already confirmed. */
export function suggestAccess(ring: readonly Pt[], reference: readonly RefLayer[], survey: SurveyReviewState | null, confirmed: readonly SiteAccess[], around: Surroundings | null = null, kept: readonly Polygon[] = []): AccessSuggestion[] {
  if (ring.length < 3) return [];
  const sources: { key: string; from: string; lines: Pt[][] }[] = [];
  reference.filter((l) => l.role === 'road').forEach((l, li) => {
    l.lines.forEach((line, i) => sources.push({ key: `ref-${li}-${i}`, from: l.name, lines: [line] }));
    l.polygons.forEach((p, i) => sources.push({ key: `refp-${li}-${i}`, from: l.name, lines: [[...p.outer, p.outer[0]!]] }));
  });
  for (const c of survey?.constraints ?? []) {
    if (c.kind !== 'right-of-way' || !c.geometry || effectiveChoice(survey!, c).status !== 'respect') continue;
    const outline = constraintRegion(c.geometry).map((p) => [...p.outer, p.outer[0]!]);
    sources.push({ key: `row-${c.id}`, from: c.label, lines: outline });
  }
  const out: AccessSuggestion[] = [];
  for (const s of sources) {
    const at = abutment(ring, s.lines);
    if (!at) continue;
    if (confirmed.some((c) => Math.hypot(c.at.x - at.x, c.at.y - at.y) < COVERED)) continue;
    if (out.some((o) => Math.hypot(o.at.x - at.x, o.at.y - at.y) < COVERED)) continue;
    out.push({ key: s.key, at, from: `where ${s.from} meets the boundary` });
  }
  (around ? connections(ring, around, kept) : []).forEach((c, i) => {
    if ([...confirmed, ...out].some((o) => Math.hypot(o.at.x - c.at.x, o.at.y - c.at.y) < SAME_STREET)) return;
    out.push({ key: `near-${i}`, at: c.at, from: c.from, externalClass: c.kind });
  });
  return out;
}
