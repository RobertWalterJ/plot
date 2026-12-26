/**
 * The street plan of the project: each street's cross-section from the road standards, the municipality's drawing for its
 * width or Plot's suggestion, and the parts drawn from it. Worked out when streets are first drawn at a scale that shows
 * them, and kept until the streets or the lots change.
 */
import { housesOf } from '../principles/houses.ts';
import { sectionOf, serviceRules } from '../principles/siteServices.ts';
import { streetPlan, type StreetPlan } from '../principles/streetPlan.ts';
import { curbRadius, STREET_DEFAULTS, streetRules, streetSection, withPath, type StreetSection } from '../principles/streetSection.ts';
import { roomAtCorner, roomInCircle, type Truck } from '../principles/truckTurns.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { closestOnSegment, type Polygon, type Pt } from '../geometry/index.ts';
import type { LandUse } from '../generators/lots/index.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { className, loadCombined, loadTown } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';
import { externalClassOf } from '../principles/mainStreets.ts';

type StreetDoc = Pick<Doc, 'streetDesign' | 'principles' | 'zoningId' | 'accessId' | 'engineeringId'>;
const BUSY: readonly LandUse[] = ['commercial', 'mixed_use', 'school', 'civic', 'park'], QUIET: readonly LandUse[] = ['park', 'landscape', 'conservation', 'stormwater'];

export function sectionFor(doc: StreetDoc, roadClass: string, width: number): StreetSection {
  const services = serviceRules(loadTown(doc.principles.planting, 'services'), doc.principles.services);
  return streetSection(loadCombined(defaultPresetIds(doc)), roadClass, width, sectionOf(services, width));
}

/** What a lay-by beside a street has to know: the narrower boulevard, and whether it is an arterial. */
export function curbOf(doc: StreetDoc, road: { roadClass: string; width: number }, existing = false): { boulevard: number; arterial: boolean | null } {
  const s = sectionFor(doc, road.roadClass, road.width);
  return { boulevard: Math.min(s.a.boulevard, s.b.boulevard), arterial: existing ? null : externalClassOf(road.roadClass) === 'arterial' };
}

/** A line a walking and cycling path should follow, and the street it runs along, if any. */
export interface StreetWay { points: readonly Pt[]; street?: string }
/** What a path finds on a street it should follow: room for a path, cycle tracks already in its cross-section, or too little width. */
export interface RouteStreet { id: string; roadClass: string; width: number; /** Metres of it the path should follow. */ length: number; kind: 'path' | 'cycle' | 'short'; /** Extra right-of-way needed (m). */ short: number; section: StreetSection }
export interface RouteStreets { streets: Map<string, RouteStreet>; /** Path width (m) and whose it is. */ width: number; source: { text: string; url?: string; basis: 'guideline' | 'set' | 'suggestion' } }

let found: { key: unknown[]; out: RouteStreets } | null = null;
/** The streets a path should follow, and which of them take it within their right-of-way. */
export function routeStreets(doc: StreetDoc, roads: RoadResult, fabric: FabricResult | null, ways: readonly StreetWay[] | null | undefined): RouteStreets | null {
  if (!ways?.length || !doc.streetDesign.paths) return null;
  const rules = loadCombined(defaultPresetIds(doc)), key = [roads, fabric, ways, doc.streetDesign, doc.principles.planting, doc.principles.services, rules];
  if (found && key.every((k, i) => k === found!.key[i])) return found.out;
  const { value, source } = streetRules(rules, doc.streetDesign.values), streets = new Map<string, RouteStreet>(), near = (p: Pt, line: readonly Pt[], d: number) => line.some((a, i) => i > 0 && closestOnSegment(p, line[i - 1]!, a).dist < d);
  const bays = (fabric?.placed ?? []).flatMap((b) => (b.flats?.pickup?.street ? [b.flats.pickup.aisle.outer[0]!] : []));
  for (const p of ways) {
    const road = p.street === undefined ? undefined : roads.roads.find((r) => r.id === p.street);
    if (!road) continue;
    const had = streets.get(road.id), length = p.points.reduce((s, q, i) => s + (i ? Math.hypot(q.x - p.points[i - 1]!.x, q.y - p.points[i - 1]!.y) : 0), 0);
    if (had) { had.length = Math.min(road.length, had.length + length); continue; }
    const own = sectionFor(doc, road.roadClass, road.width), base = { id: road.id, roadClass: road.roadClass, width: road.width, length };
    if (own.a.cycle || own.b.cycle) { streets.set(road.id, { ...base, kind: 'cycle', short: 0, section: own }); continue; }
    // The curb a lay-by is built against stays where it is.
    const fit = withPath(own, value['path.width'], value['path.strip'], !bays.some((q) => near(q, road.centreline, road.width / 2 + 6)));
    streets.set(road.id, 'section' in fit ? { ...base, kind: 'path', short: 0, section: fit.section } : { ...base, kind: 'short', short: fit.short, section: own });
  }
  found = { key, out: { streets, width: value['path.width'], source: source['path.width'] } };
  return found.out;
}

let kept: { key: unknown[]; plan: StreetPlan } | null = null;
export function streetPlanOf(doc: StreetDoc, roads: RoadResult, fabric: FabricResult | null, ways: readonly StreetWay[] | null = null): StreetPlan {
  const rules = loadCombined(defaultPresetIds(doc)), key = [roads, fabric, ways, doc.streetDesign, doc.principles.planting, doc.principles.services, rules];
  if (kept && key.every((k, i) => k === kept!.key[i])) return kept.plan;
  const lots = fabric?.lots ?? [], land = [...(fabric?.remnants ?? []), ...(fabric?.placed ?? [])], of = (uses: readonly LandUse[]): Polygon[] => land.filter((r) => r.use && uses.includes(r.use)).map((r) => r.polygon);
  const drives = [...housesOf(lots).houses.flatMap((h) => (h.driveway ? [h.driveway] : [])), ...(fabric?.lanes ?? []).flatMap((l) => l.polygon), ...(fabric?.placed ?? []).flatMap((b) => [b.town, b.plan, b.shops, b.flats].flatMap((x) => x?.parking ?? []))];
  const homes = lots.flatMap((l): Pt[] => { const f = l.lines.find((x) => x.role === 'front'); return f ? [{ x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 }] : []; });
  const shoulder = rules.rules.has('road.culdesac.transition.radius.curb') ? resolveIfApplicable(rules, 'road.culdesac.transition.radius.curb')?.value : undefined;
  const along = routeStreets(doc, roads, fabric, ways)?.streets, section = (r: { id: string; roadClass: string; width: number }) => { const s = along?.get(r.id); return s?.kind === 'path' ? s.section : sectionFor(doc, r.roadClass, r.width); };
  const plan = streetPlan({
    streets: roads.roads.map((r) => ({ id: r.id, roadClass: r.roadClass, centreline: r.centreline, section: section(r), flip: !!doc.streetDesign.flip[r.id] })),
    row: roads.row, bulbs: roads.bulbs, junctions: roads.junctions, curb: (a, b) => curbRadius(rules, a, b).value,
    shoulder: shoulder ?? resolveIfApplicable(STREET_DEFAULTS, 'design.street.corner.radius')!.value,
    laybys: (fabric?.placed ?? []).flatMap((b) => { const k = b.flats?.pickup; return k?.street ? [{ ...k.street, aisle: k.aisle }] : []; }),
    drives, homes, busy: of(BUSY), quiet: of(QUIET), value: streetRules(rules, doc.streetDesign.values).value,
    ...(along ? { route: ways! } : {}),
  });
  kept = { key, plan };
  return plan;
}

export interface StreetCheck { id: string; label: string; status: 'meets' | 'below' | 'note'; text: string; source: string; url?: string }
const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
const cite = (rules: LoadedRuleset, id: string) => { const c = rules.rules.get(id)!.rule.citation; return { source: `${c.document}, ${c.clause}`, ...(c.url ? { url: c.url } : {}) }; };

/** What the municipality's street standards ask of one street, as guidance: curves, homes on a cul-de-sac, and whether its trucks get round. */
export function streetChecks(doc: StreetDoc, roads: RoadResult, fabric: FabricResult | null, id: string): StreetCheck[] {
  const rules = loadCombined(defaultPresetIds(doc)), road = roads.roads.find((r) => r.id === id), out: StreetCheck[] = [];
  if (!road) return out;
  const curve = rules.rules.has('street.curve.radius') ? resolveIfApplicable(rules, 'street.curve.radius', { roadClass: road.roadClass }) : null;
  if (curve && road.minRadius !== null) {
    const older = rules.rules.get('street.curve.radius')!.rule.notes;
    out.push({ id: 'curve', label: 'Curve radius', status: road.minRadius >= curve.value - 0.05 ? 'meets' : 'below', text: `${n1(road.minRadius)} m along the centreline at the tightest curve, ${n1(curve.value)} m asked for.${older ? ` ${older}` : ''}`, ...cite(rules, 'street.curve.radius') });
  }
  if (road.bendRadius !== undefined) {
    const theirs = rules.rules.has('street.bend.radius.outside') ? resolveIfApplicable(rules, 'street.bend.radius.outside', { roadClass: road.roadClass }) : null;
    out.push(theirs
      ? { id: 'bend', label: 'Bend', status: road.bendRadius >= theirs.value - 0.05 ? 'meets' : 'below', text: `${n1(road.bendRadius)} m outside radius at the street line, ${n1(theirs.value)} m asked for.`, ...cite(rules, 'street.bend.radius.outside') }
      : { id: 'bend', label: 'Bend', status: 'note', text: `${n1(road.bendRadius)} m outside radius at the street line. No standard was found for this municipality.`, ...cite(STREET_DEFAULTS, 'design.street.bend.outside') });
  }
  const bulb = roads.bulbs.find((b) => b.roadId === id && !b.temporary);
  if (bulb && fabric && rules.rules.has('street.culdesac.homes')) {
    // Homes whose front is nearest this street.
    const off = (p: Pt, line: readonly Pt[]) => line.reduce((best, a, i) => { const b = line[i + 1]; if (!b) return best; const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)); }, Infinity);
    const homes = fabric.lots.filter((l) => { const f = l.lines.find((x) => x.role === 'front'); if (!f) return false; const p = { x: (f.a.x + f.b.x) / 2, y: (f.a.y + f.b.y) / 2 }, d = off(p, road.centreline); return d < bulb.streetLineRadius + 1 && roads.roads.every((r) => r.id === id || off(p, r.centreline) >= d); }).length, most = resolveIfApplicable(rules, 'street.culdesac.homes')!.value;
    out.push({ id: 'homes', label: 'Homes on the cul-de-sac', status: homes <= most ? 'meets' : 'below', text: `${homes} homes, ${most} at most.`, ...cite(rules, 'street.culdesac.homes') });
  }
  for (const [t, name] of [['fire', 'Fire truck'], ['waste', 'Garbage truck']] as const) {
    const g = (k: string) => (rules.rules.has(`street.truck.${t}.${k}`) ? resolveIfApplicable(rules, `street.truck.${t}.${k}`)?.value : undefined), length = g('length'), width = g('width'), steer = g('steer');
    if (length === undefined || width === undefined || steer === undefined) continue;
    const wheelbase = doc.streetDesign.values[`${t}.wheelbase`], front = doc.streetDesign.values[`${t}.front`], source = cite(rules, `street.truck.${t}.length`);
    if (!wheelbase || !front) { out.push({ id: `turn-${t}`, label: `${name} turns`, status: 'note', text: `Not checked. The City gives a truck ${n1(length)} m long and ${n1(width)} m wide, but not its wheelbase. Enter the wheelbase and front overhang under Street design.`, ...source }); continue; }
    const truck: Truck = { length, width, steer, wheelbase, front }, tight: string[] = [];
    for (const j of roads.junctions) {
      const other = j.ids.includes(id) ? roads.roads.find((r) => r.id !== id && j.ids.includes(r.id)) : undefined;
      if (!other) continue;
      const mine = sectionFor(doc, road.roadClass, road.width).pavement, its = sectionFor(doc, other.roadClass, other.width).pavement, radius = curbRadius(rules, road.roadClass, other.roadClass).value;
      // The tighter of the two corners a street makes with the one it meets.
      if (Math.min(roomAtCorner(truck, mine, its, j.angle, radius), roomAtCorner(truck, mine, its, 180 - j.angle, radius)) < 0) tight.push(`the corner with ${className(other.roadClass).toLowerCase()} ${other.id}`);
    }
    if (bulb && roomInCircle(truck, bulb.curbRadius) < 0) tight.push('the turning circle');
    out.push({ id: `turn-${t}`, label: `${name} turns`, status: tight.length ? 'below' : 'meets', text: tight.length ? `Needs more room than the pavement gives at ${tight.join(', ')}.` : 'Gets round every corner and turning circle on this street, using the whole pavement.', ...source });
  }
  return out;
}

/** The drawing scale from which street parts show, the same as buildings on lots. */
export const STREET_SCALE = DEFAULTS.houseScale;
