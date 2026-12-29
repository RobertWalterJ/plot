/**
 * One gap in the plan, drawn again a few ways without drawing the neighbourhood again (SPEC 26.4). The person picks the
 * land; Plot tries a small number of different changes, lays out only the street blocks each one reaches with the plan's
 * own layout and rules, and says what each would do. Everything the person fixed stays. Nothing changes until one is taken up.
 */
import { bounds, centroid, closestOnSegment, difference, intersection, labelPoint, lineLength, pointInPolygon, polygon, polygonArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { undecided } from '../generators/lots/hand.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { localStreets, type LocalStreetKind } from '../principles/localStreets.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { BLOCK_LABELS } from './brief.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, heldMixes, type Doc, type Street } from './docmodel.ts';
import { LANE_CLASSES, loadCombined, roadClasses } from './rulesets.ts';
import { streetFaults } from './streetFaults.ts';
import { rowOfStreet, streetWidth } from './streetWidths.ts';
import { computeFabric, layoutRequest, type FabricResult } from './subdivide.ts';

/** What stands on the land looked at, before or after. */
export interface LocalFigures { lots: number; homes: number; /** m2, over the land compared and in the gap itself. */ undecided: number; gap: number; street: number; /** Street length (m). */ length: number; /** Lots short of a rule, and lots no house plan fits. */ relief: number; poor: number }
export type LocalKind = LocalStreetKind | 'homes';
export interface LocalOption {
  kind: LocalKind; title: string; change: string;
  now: LocalFigures; then: LocalFigures;
  /** The land every figure is over (m2). */
  over: number;
  /** Outlines to show on the plan. */
  show: { label: string; ring: Ring }[];
  patch: Partial<Doc>;
  /** The lots after it, by type. */
  mix: { typology: string; lots: number }[];
}

/** Search limits, not standards: land that changes less than this is the same land (m2), the smallest gap looked at (m2), the least a change must take out of the undecided land (share of the gap), the most types of home tried, and the smallest undecided piece drawn (m2). */
export const LEAST = 250;
const SAME = 2, GAIN = 0.25, TYPES = 3, SEEN = 20;
const TITLE: Record<LocalStreetKind, string> = { edge: 'Street round the block', side: 'Street beside the block', court: 'Court beside the block', middle: 'Street through the land' };

/** Whether the boxes round two shapes come within `by` metres. */
const boundsOverlap = (a: Polygon, b: Polygon, by = 0): boolean => { const p = bounds(a.outer), q = bounds(b.outer); return p.minX <= q.maxX + by && p.maxX >= q.minX - by && p.minY <= q.maxY + by && p.maxY >= q.minY - by; };
/** Street blocks of `a` that are not, to within a hair, also in `b`. */
const changed = (a: readonly Polygon[], b: readonly Polygon[]) => a.filter((x) => { const own = polygonArea(x); return !b.some((y) => boundsOverlap(x, y) && Math.abs(polygonArea(y) - own) < SAME && Math.abs(totalArea(intersection([x], [y])) - own) < SAME); });
const inside = (p: Polygon, land: readonly Polygon[]) => { const near = land.filter((l) => boundsOverlap(p, l)); return near.length ? totalArea(intersection([p], near)) : 0; };

/** The land lots are cut from, in the pieces the streets and the blocks that stay leave: no row reaches from one into another, so a change to one leaves the rest alone. */
function piecesOf({ roads, request }: ReturnType<typeof layoutRequest>) {
  const kept = (request.principles?.reserved ?? []).map((r) => r.polygon);
  const pieces = request.blocks.filter((b) => b.program === 'lot_fabric').flatMap((b) => { const near = kept.filter((k) => boundsOverlap(k, b.polygon)); return near.length ? difference([b.polygon], near).map((polygon, i) => ({ ...b, id: i ? `${b.id}~${i}` : b.id, polygon })) : [b]; });
  return { roads, request, pieces };
}

function figures(f: Pick<FabricResult, 'lots' | 'remnants'>, roads: RoadResult, land: readonly Polygon[], gap: Polygon): LocalFigures {
  const lots = f.lots.filter((l) => inside(l.polygon, land) > l.area / 2);
  return {
    lots: lots.length, homes: lots.reduce((n, l) => n + l.units, 0), undecided: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, land), 0), gap: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, [gap]), 0),
    street: totalArea(intersection(roads.row, [...land])), length: roads.roads.reduce((s, r) => s + along(r.centreline, land), 0),
    relief: lots.filter((l) => l.status !== 'pass').length, poor: lots.filter((l) => l.review).length,
  };
}
/** Length of a line on the land, read every metre. */
function along(line: readonly Pt[], land: readonly Polygon[]): number {
  let n = 0;
  const strip = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1e-6) return 0; const nx = -(b.y - a.y) / l / 2, ny = (b.x - a.x) / l / 2; return totalArea(intersection([polygon([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }])], [...land])); };
  for (let i = 0; i + 1 < line.length; i++) n += strip(line[i]!, line[i + 1]!);
  return n;
}

type Sub = { roads: RoadResult; fabric: FabricResult };
/** One change to try: what it is, and the change to the project it stands for. */
export interface LocalTry { kind: LocalKind; title: string; change: string; patch: Partial<Doc>; /** The one type of home asked for. */ only?: string; /** The new street's outline. */ line: Ring[] }
export interface LocalPlan { piece: number; area: number; tries: LocalTry[]; /** Changes ruled out before any lots were laid, and why. */ refused: LocalRefusal[] }
export interface LocalRefusal { title: string; why: string }

/** The gap, and the piece of land between streets and fixed blocks that it is in. */
function where(doc: Doc, sub: Sub, piece: number) {
  const gap = sub.fabric.remnants[piece]; if (!gap || !undecided(gap)) return null;
  const area = polygonArea(gap.polygon), base = piecesOf(layoutRequest(doc)), host = base.pieces.find((b) => inside(gap.polygon, [b.polygon]) > area / 2);
  return { gap: gap.polygon, area, base, host };
}

const COMPASS = ['east', 'north', 'west', 'south'] as const;
/** The side of a block a line runs along. */
function sideOf(p: Polygon, line: readonly Pt[]): string {
  const c = centroid(p.outer), a = line[0]!, b = line[line.length - 1]!, at = closestOnSegment(c, a, b).pt;
  return COMPASS[(Math.round(Math.atan2(at.y - c.y, at.x - c.x) / (Math.PI / 2)) + 4) % 4]!;
}

/** The changes worth trying for one gap: quick, since no lots are laid. */
export function localTries(doc: Doc, sub: Sub, piece: number, id: () => string = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`): LocalPlan {
  const w = where(doc, sub, piece), none: LocalPlan = { piece, area: w?.area ?? 0, tries: [], refused: [] }, title = 'New streets and other homes';
  if (!w) return none;
  if (w.area < LEAST) return { ...none, refused: [{ title, why: `This land is under ${LEAST} m\u00b2, too small for another layout. Join it to a lot or a block, or leave it.` }] };
  if (!w.host) return { ...none, refused: [{ title, why: 'This land is not in a block between streets.' }] };
  const rules = loadCombined(defaultPresetIds(doc)), { gap } = w, host = w.host.polygon, tries: LocalTry[] = [], refused: LocalRefusal[] = [], faults = (d: Doc) => streetFaults(d).map((f) => f.ids.join() + f.cause), had = faults(doc);
  const stay = [
    ...sub.fabric.remnants.filter((r) => !undecided(r) && r.use).map((r, i) => ({ id: r.planned ?? `kept${i}`, polygon: r.polygon, label: r.use && r.use in BLOCK_LABELS ? BLOCK_LABELS[r.use as keyof typeof BLOCK_LABELS] : 'Kept land' })),
    ...sub.fabric.openSpace.map((p, i) => ({ id: `park${i}`, polygon: p, label: 'Park' })),
  ].filter((b) => boundsOverlap(b.polygon, host, 1));
  // Streets, of the lowest class that is not a lane.
  const widthOf = (roadClass: string) => streetWidth(rules, { roadClass }), roadClass = [...new Set([...doc.streets.map((s) => s.roadClass), ...roadClasses(defaultPresetIds(doc))])].filter((c) => !LANE_CLASSES.includes(c) && widthOf(c) !== null).sort((a, b) => roadRank(a) - roadRank(b) || widthOf(a)! - widthOf(b)!)[0];
  if (roadClass) {
    const width = widthOf(roadClass)!;
    for (const l of localStreets({ land: host, gap, fixed: stay, streets: doc.streets.map((s) => ({ id: s.id, points: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius) })), width, depth: DEFAULTS.lotDepth })) {
      const own = stay.find((s) => s.id === l.along), name = `${TITLE[l.kind].replace('the block', `the ${own?.label.toLowerCase() ?? 'block'}`)}${own && l.kind !== 'edge' ? `, ${sideOf(own.polygon, l.points)} side` : ''}`;
      // A street round a block turns as tightly as the block's own corner does, so that it takes none of the block.
      const street: Street = { id: id(), roadClass, points: l.points, mark: 'preferred', why: 'Local redesign', ...(l.kind === 'edge' ? { corner: width / 2 } : {}), ...(l.culDeSac ? { culDeSac: true } : {}) }, streets = [...doc.streets, street], row = rowOfStreet(street, width);
      const hit = stay.find((b) => totalArea(intersection(row, [b.polygon])) > SAME);
      if (hit) { refused.push({ title: name, why: `It would cross the ${hit.label.toLowerCase()}, which stays where it is.` }); continue; }
      const bad = streetFaults({ ...doc, streets }).find((f) => f.ids.includes(street.id) || !had.includes(f.ids.join() + f.cause));
      if (bad) { refused.push({ title: name, why: bad.cause }); continue; }
      tries.push({ kind: l.kind, title: name, change: `Add a ${Math.round(lineLength(l.points))} m street, ${width} m wide${l.culDeSac ? ', ending in a turning circle' : ''}.`, patch: { streets }, line: difference(row, sub.roads.row).map((p) => p.outer) });
    }
  }
  // The same streets with one type of home in the block, for each type the plan uses. Not where lots were shaped by hand.
  if (!doc.handLots.cells.some((c) => inside(polygon(c.ring), [host]) > SAME)) for (const t of [...doc.lotMix.typologies].filter((x) => x.share > 0).slice(0, TYPES)) {
    const name = (t.label ?? t.id).toLowerCase();
    tries.push({ kind: 'homes', title: `Only ${name} homes here`, change: `Lay the block out again with ${name} homes only. The streets stay as they are.`, patch: {}, only: t.id, line: [] });
  }
  return { ...none, tries, refused };
}

/** Lay out the land one change reaches, and read it against the plan as it stands. A change that uses little of the land is refused with its figures; one that leaves a lot short of a rule is offered, and says so. */
export function tryLocal(doc: Doc, sub: Sub, piece: number, t: LocalTry): LocalOption | LocalRefusal {
  const w = where(doc, sub, piece); if (!w) return { title: t.title, why: 'The land has changed.' };
  const { gap, area, base } = w, r = piecesOf(layoutRequest({ ...doc, ...t.patch }, !!t.patch.streets)), all = r.pieces.map((p) => p.polygon), old = base.pieces.map((p) => p.polygon);
  const moved = t.patch.streets ? changed(all, old) : all.filter((b) => inside(gap, [b]) > area / 2), was = t.patch.streets ? changed(old, all) : moved, land = union([...was, ...moved]);
  const pr = r.request.principles, touches = (p: Polygon) => moved.some((b) => boundsOverlap(b, p, 1));
  // The types of home this land is asked for are what the whole plan still wants, given the lots that stay.
  const weigh = (l: FabricResult['lots'][number]) => (doc.lotMix.mixBasis === 'frontage' ? l.frontage : doc.lotMix.mixBasis === 'units' ? l.units : 1), here = sub.fabric.lots.filter((l) => inside(l.polygon, land) > l.area / 2), out = sub.fabric.lots.filter((l) => !here.includes(l));
  const all0 = sub.fabric.lots.reduce((n, l) => n + weigh(l), 0), parts = r.request.typologies.reduce((n, t) => n + t.share, 0) || 1, wants = r.request.typologies.map((t) => Math.max(0, (t.share / parts) * all0 - out.filter((l) => l.typology === t.id).reduce((n, l) => n + weigh(l), 0)));
  // The land holds that mix as its own, so the plan laid out again gives what was looked at and does not share the types out afresh.
  const sum = wants.reduce((n, v) => n + v, 0), basis = doc.lotMix.mixBasis === 'frontage' ? 'frontage' as const : 'homes' as const, parts100 = t.only ? { [t.only]: 100 } : Object.fromEntries(r.request.typologies.flatMap((x, i) => { const v = Math.round((100 * wants[i]!) / (sum || 1)); return v > 0 ? [[x.id, v] as const] : []; }));
  const mid = labelPoint(gap), old0 = doc.streets.map((s) => ({ id: s.id, d: Math.min(...s.points.slice(1).map((p, i) => closestOnSegment(mid, s.points[i]!, p).dist)) })).sort((a, b) => a.d - b.d)[0]?.id ?? '', tied = t.patch.streets?.find((s) => !doc.streets.some((x) => x.id === s.id))?.id ?? old0;
  const mine = moved.filter((p) => polygonArea(p) >= LEAST).map((p) => ({ at: labelPoint(p), mix: { basis, parts: parts100 }, street: tied })), areaMixes = [...heldMixes(doc).filter((m) => !moved.some((p) => pointInPolygon(m.at, p))), ...(Object.keys(parts100).length ? mine : [])];
  const patch = { ...t.patch, areaMixes };
  // The land with the fixed blocks beside it, as the plan has them: a lane is routed by what stands next to it.
  const beside = (pr?.reserved ?? []).filter((x) => touches(x.polygon)), scope = union([...moved, ...beside.map((x) => x.polygon)]);
  const blocks = r.request.blocks.filter((b) => b.program === 'lot_fabric').flatMap((b) => (moved.some((p) => inside(p, [b.polygon]) > SAME) ? intersection([b.polygon], scope).filter((p) => moved.some((q) => inside(q, [p]) > SAME)).map((polygon) => ({ ...b, polygon })) : []));
  const fabric = computeFabric({ ...r.request, areaMixes, blocks, ...(pr ? { principles: { ...pr, ...(pr.reserved ? { reserved: beside } : {}) } } : {}) });
  const now = figures(sub.fabric, sub.roads, land, gap), then = figures(fabric, r.roads, land, gap), m = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;
  const why = now.gap - then.gap < GAIN * area ? `${m(then.gap)} of this piece's ${m(now.gap)} would still have no use.` : now.undecided - then.undecided < GAIN * area ? `It leaves ${m(then.undecided)} undecided where ${m(now.undecided)} is now.`
    : hollow(now, then) ? `It adds ${then.lots - now.lots} lots, and ${worse({ now, then })} more than now are short of a rule or have no house plan that fits.` : null;
  if (why) return { title: t.title, why };
  const by = new Map<string, number>(); for (const l of fabric.lots) by.set(l.typology, (by.get(l.typology) ?? 0) + 1);
  return { kind: t.kind, title: t.title, change: t.change, now, then, patch, over: totalArea(land), mix: [...by].map(([typology, lots]) => ({ typology, lots })).sort((a, b) => b.lots - a.lots),
    show: [...t.line.map((ring) => ({ label: 'New street', ring })), ...fabric.lots.map((l) => ({ label: '', ring: l.polygon.outer })), ...[...fabric.lanes, ...fabric.walkways].flatMap((x) => x.polygon.map((p) => ({ label: 'centreline' in x && 'zone' in x ? 'Lane' : 'Walkway', ring: p.outer }))), ...fabric.remnants.filter(undecided).filter((x) => polygonArea(x.polygon) > SEEN).map((x) => ({ label: 'Undecided', ring: x.polygon.outer }))] };
}

/** More lots than now short of a rule, or that no house plan fits. */
export const worse = (o: Pick<LocalOption, 'now' | 'then'>): number => Math.max(0, o.then.relief - o.now.relief) + Math.max(0, o.then.poor - o.now.poor);
/** Land filled with lots that do not work: at least two more with a fault, and as many as the lots gained. */
export const hollow = (now: LocalFigures, then: LocalFigures): boolean => { const bad = worse({ now, then }); return bad > 1 && bad >= then.lots - now.lots; };
/** Changes that leave no more lots short of a rule first, then least undecided land, then least new street. Homes are shown, and decide nothing. */
export const inOrder = (o: readonly LocalOption[]): LocalOption[] => [...o].sort((a, b) => Number(worse(a) > 0) - Number(worse(b) > 0) || a.then.undecided - b.then.undecided || a.then.street - b.then.street);
