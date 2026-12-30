/**
 * One street block drawn again a few ways without drawing the neighbourhood again (SPEC 26.4, 26.5). Land left over is what
 * the person picks; the whole street block it is in is what is designed again, so every generated lot, row and lane there
 * can go. Plot tries a small number of different arrangements with the plan's own layout and rules, and says what each
 * would do with all of the land. Everything the person fixed stays. Nothing changes until one is taken up.
 */
import { centroid, closestOnSegment, difference, intersection, labelPoint, lineLength, pointInPolygon, polygon, polygonArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { isLine } from '../geometry/width.ts';
import { undecided } from '../generators/lots/hand.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { landOf, landOfTown, type BlockUseOfLand } from '../principles/blockWings.ts';
import { townhouseParams } from '../principles/townhouseBlock.ts';
import { streetShifts, strip } from '../principles/streetShift.ts';
import { streetLabel } from './streetFaults.ts';
import { crossSections, developmentPlans, rowPlans, sectionText, type CompositionInput } from '../principles/blockComposition.ts';
import { laneLimit } from '../principles/lanes.ts';
import { drivewaysOnMain, rowDrivesOnMain } from './measures.ts';
import { localStreets, type LocalStreetKind } from '../principles/localStreets.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { BLOCK_SEARCH, type BlockUse } from '../principles/blocks.ts';
import { BLOCK_LABELS, blockHomes, LATER_USES, type PlannedBlock } from './brief.ts';
import { exactly, SHAPE_FREE } from './decisionMarks.ts';
import { AREA_SLACK } from './decisions.ts';
import { BLOCK_FIT, blockFits, fills, staysPut, type BlockFitInput } from '../principles/blockFit.ts';
import { DEFAULTS } from './defaults.ts';
import { askedMark, laidOf, plain, recordOf, rulesMark, type AcceptedDesign, type Laid } from './acceptedDesigns.ts';
import { boundsOverlap, compose, inside, SAME } from './heldDesigns.ts';
import { against, departs, programmeFit, type Fit, type FitCounts } from './programmeFit.ts';
import { defaultPresetIds, heldMixes, syncBlocks, type AreaMix, type Doc, type Street } from './docmodel.ts';
import { LANE_CLASSES, loadCombined, roadClasses } from './rulesets.ts';
import { streetFaults } from './streetFaults.ts';
import { rowOfStreet, streetWidth } from './streetWidths.ts';
import { holed } from './drawnBlocks.ts';
import { landOf as landOfPlan } from './landAccount.ts';
import { gapsFilled, worsened, wrongsOf } from '../geometry/landCheck.ts';
import { blockJobsOf, computeFabric, layoutRequest, type FabricResult, type PlacedBrief } from './subdivide.ts';

/** What stands on the land looked at, before or after. */
export interface LocalFigures { lots: number; homes: number; /** m2, over the land compared and in the gap itself. */ undecided: number; gap: number; street: number; /** Street length (m). */ length: number; /** Lots short of a rule, and lots no house plan fits. */ relief: number; poor: number; /** Lots that meet every rule and have a house plan that fits. */ sound: number; /** Lots with a driveway on a street above a local one. */ driveways: number;
  /** The rest of the account of the land (m2): in lots, in lanes and walkways, and in a development block, with the homes its layout fits. */ inLots: number; lanes: number; development: number; developmentHomes: number; /** Homes land of that size usually takes in that form: an estimate from its area, not a design. */ developmentUsual: number;
  /** Inside development blocks (m2): under buildings, shared open space up to what the homes need, and open land no building or lane is beside. */ buildings: number; common: number; unplanned: number;
  /** The block that adapts, as drawn on the plan (m2). */ block: number;
  /** Homes with their garage on a rear or private lane, and walkways. */ laneHomes: number; walkways: number;
  /** Land in lots past the depth the plan asks for (m2): it is in a lot, and it is not used. */ deep: number }
export type LocalKind = LocalStreetKind | 'homes' | 'rows' | 'lanes' | 'development' | 'shift' | 'adapt';
export interface LocalOption {
  kind: LocalKind; title: string; change: string;
  now: LocalFigures; then: LocalFigures;
  /** The land every figure is over (m2). */
  over: number;
  /** Outlines to show on the plan. */
  show: { label: string; ring: Ring; /** Open land of the block inside a drive that runs round it. */ hole?: true }[];
  patch: Partial<Doc>;
  /** The lots now and after it, by type. */
  was: { typology: string; lots: number }[]; mix: { typology: string; lots: number }[];
  /** The land laid out again, and all that was laid out on it: taken up, the plan is this, not another run of the generator. */
  land: Polygon[]; laid: Laid;
  /** The block already on the plan whose outline it changes. */ adapts?: string;
  /** How it stands to what the plan is for (programmeFit.ts). */
  fit: Fit[];
}

/** Search limits, not standards: the smallest gap looked at (m2), the least a change must take out of the undecided land (share of the gap), the most types of home tried, and the smallest undecided piece drawn (m2). */
export const LEAST = 250;
const GAIN = 0.25, TYPES = 3, SEEN = 20;
/** An arrangement that leaves no more of the block than this undecided or past the wanted depth uses the whole block (share). A search setting. */
const WHOLE = 0.02;
/** Development blocks tried: forms the layout can draw homes for, on up to this many outlines. */
const FORMS: readonly BlockUse[] = ['condo_townhouse', 'stacked_townhouse', 'back_to_back_townhouse', 'apartment'], OUTLINES = 4;
/** Forms tried on the whole block only. */
const WHOLE_ONLY: readonly BlockUse[] = ['back_to_back_townhouse', 'apartment'];
/** The largest single block of apartments tried (m²): a search setting. A larger one is a site plan with streets in it, and one row of buildings round a yard does not answer it. */
const FLATS = 20_000;
/** The shallowest row tried, as a share of the usual lot depth: whether a house fits one is for the lot layout to say. A search setting. */
const SHALLOW = 0.8;
const TITLE: Record<LocalStreetKind, string> = { edge: 'Street round the block', side: 'Street beside the block', court: 'Court beside the block', middle: 'Street through the land' };

/** Street blocks of `a` that are not, to within a hair, also in `b`. */
const changed = (a: readonly Polygon[], b: readonly Polygon[]) => a.filter((x) => { const own = polygonArea(x); return !b.some((y) => boundsOverlap(x, y) && Math.abs(polygonArea(y) - own) < SAME && Math.abs(totalArea(intersection([x], [y])) - own) < SAME); });

/** The land lots are cut from, in the pieces the streets and the blocks that stay leave: no row reaches from one into another, so a change to one leaves the rest alone. */
function piecesOf({ roads, request }: ReturnType<typeof layoutRequest>) {
  const kept = (request.principles?.reserved ?? []).map((r) => r.polygon);
  const pieces = request.blocks.filter((b) => b.program === 'lot_fabric').flatMap((b) => { const near = kept.filter((k) => boundsOverlap(k, b.polygon)); return near.length ? difference([b.polygon], near).map((polygon, i) => ({ ...b, id: i ? `${b.id}~${i}` : b.id, polygon })) : [b]; });
  return { roads, request, pieces };
}

/** Where the land with no use is, in words. */
const useless = (f: LocalFigures, m: (v: number) => string): string => [f.undecided >= SAME && `${m(f.undecided)} undecided`, f.deep >= SAME && `${m(f.deep)} in lots past the depth wanted`, f.unplanned >= SAME && `${m(f.unplanned)} in the development block with nothing planned on it`].filter(Boolean).join(', ') || 'all of it is in use';
const sumOf = (u: readonly BlockUseOfLand[], k: 'buildings' | 'common' | 'unplanned') => u.reduce((n, x) => n + x[k], 0);
/** What the land of a laid-out development block is for. A block with no layout has none of it planned. */
function usesOf(b: PlacedBrief): BlockUseOfLand[] {
  const p = townhouseParams(), reach = { yard: p['setback.rear'], strip: p.strip };
  if (b.town) return [landOfTown(b.polygon, b.town, p)];
  return b.use === 'park' || b.use === 'stormwater' ? [] : [landOf(b.polygon, { bodies: (b.flats?.buildings ?? []).map((x) => x.polygon), paved: b.flats?.parking ?? [], walks: b.flats?.walkways ?? [], green: b.flats?.yard ?? [], needs: b.flats?.amenity?.need.aim.outdoor ?? 0 }, reach)];
}

/** Homes a development block's own layout draws. With no layout Plot estimates homes from the size of a block: that is not a design, and counts as none here. */
const drawn = (b: PlacedBrief): number => (b.town || b.flats ? b.homes : 0);
function figures(doc: Doc, f: Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways' | 'placed'>, roads: RoadResult, land: readonly Polygon[], gap: Polygon, most: number, made: readonly string[] = []): LocalFigures {
  const lots = f.lots.filter((l) => inside(l.polygon, land) > l.area / 2), uses = (f.placed ?? []).filter((b) => made.includes(b.id)).flatMap((b) => usesOf(b)), blocks = (f.placed ?? []).filter((b) => made.includes(b.id)), developmentHomes = blocks.reduce((n, b) => n + drawn(b), 0);
  return {
    inLots: lots.reduce((s, l) => s + l.area, 0), lanes: [...f.lanes, ...f.walkways].flatMap((x) => x.polygon).reduce((s, p) => s + inside(p, land), 0), development: blocks.reduce((s, b) => s + inside(b.polygon, land), 0), developmentHomes, developmentUsual: blocks.reduce((s, b) => s + blockHomes(b.use, polygonArea(b.polygon)), 0),
    deep: lots.reduce((s, l) => s + (l.depth > most ? (l.area * (l.depth - most)) / l.depth : 0), 0),
    block: 0, lots: lots.length, homes: lots.reduce((n, l) => n + l.units, developmentHomes), undecided: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, land), 0), gap: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, [gap]), 0),
    street: totalArea(intersection(roads.row, [...land])), length: roads.roads.reduce((s, r) => s + along(r.centreline, land), 0),
    relief: lots.filter((l) => l.status !== 'pass').length, poor: lots.filter((l) => l.review).length, sound: lots.filter((l) => l.status === 'pass' && !l.review).length, driveways: (drivewaysOnMain(doc, lots) ?? 0) + blocks.reduce((n, b) => n + rowDrivesOnMain(doc, b.town?.rows ?? []), 0),
    buildings: sumOf(uses, 'buildings'), common: sumOf(uses, 'common'), unplanned: sumOf(uses, 'unplanned'), walkways: f.walkways.filter((w) => w.polygon.some((p) => inside(p, land) > SAME)).length,
    laneHomes: lots.reduce((n, l) => n + (l.lane ? l.units : 0), 0) + blocks.reduce((n, b) => n + (b.town?.rows ?? []).reduce((m, r) => m + r.homes - (r.drives ? r.homes / 2 : 0), 0), 0),
  };
}
/** Length of a line on the land, read every metre. */
function along(line: readonly Pt[], land: readonly Polygon[]): number {
  let n = 0;
  const strip = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1e-6) return 0; const nx = -(b.y - a.y) / l / 2, ny = (b.x - a.x) / l / 2; return totalArea(intersection([polygon([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }])], [...land])); };
  for (let i = 0; i + 1 < line.length; i++) n += strip(line[i]!, line[i + 1]!);
  return n;
}

/** What draws attention to a block: a piece of land left over, by its place in the plan, a lot that does not work, by its id, or a block for one use whose outline may adapt, by its. */
export type Trigger = number | string;
type Sub = { roads: RoadResult; fabric: FabricResult };
/** One change to try: what it is, and the change to the project it stands for. */
export interface LocalTry { kind: LocalKind; title: string; change: string; patch: Partial<Doc>; /** The one type of home asked for. */ only?: string; /** Rear lanes there, and the depth its rows are held to. */ lanes?: AreaMix['lanes']; rows?: number; /** The development block it adds. */ made?: string; /** The block on the plan it gives another outline. */ adapts?: string; /** The new street's outline. */ line: Ring[] }
export interface LocalPlan { piece: Trigger; area: number; /** The street block that is designed again (m2, its fixed land left out), and what its depth allows. */ block: number; reading: string[]; tries: LocalTry[]; /** Changes ruled out before any lots were laid, and why. */ refused: LocalRefusal[] }
export interface LocalRefusal { title: string; why: string }

/** The gap, the piece of land between streets and fixed blocks that it is in, and the whole street block: `unit` is all of its land that is not fixed. */
function where(doc: Doc, sub: Sub, piece: Trigger) {
  const own = typeof piece === 'string' ? doc.planned.find((b) => b.id === piece) : undefined; if (own) return around(doc, own.ring);
  const left = typeof piece === 'number' ? sub.fabric.remnants[piece] : undefined, gap = typeof piece === 'string' ? sub.fabric.lots.find((l) => l.id === piece) : left && undecided(left) ? left : undefined; if (!gap) return null;
  const area = polygonArea(gap.polygon), base = piecesOf(layoutRequest(doc)), host = base.pieces.find((b) => inside(gap.polygon, [b.polygon]) > area / 2);
  const block = base.roads.blocks.find((b) => inside(gap.polygon, [b]) > area / 2), unit = block ? base.pieces.map((b) => b.polygon).filter((p) => inside(p, [block]) > polygonArea(p) / 2) : [];
  return { gap: gap.polygon, area, base, host, block, unit };
}

/** The same, where it is the block itself that is picked: the street block it stands in. */
function around(doc: Doc, ring: Ring) {
  const gap = polygon([...ring]), area = polygonArea(gap), base = piecesOf(layoutRequest(doc)), block = base.roads.blocks.find((b) => inside(gap, [b]) > area / 2), unit = block ? base.pieces.map((b) => b.polygon).filter((p) => inside(p, [block]) > polygonArea(p) / 2) : [];
  return { gap, area, base, host: undefined, block, unit };
}

/** Uses whose buildings can be laid out part by part (SPEC 26.7). */
const WING_USES: readonly BlockUse[] = ['condo_townhouse', 'back_to_back_townhouse', 'stacked_townhouse'];
/** Whether a redesign may give a block another outline: not one the person fixed exactly or has yet to settle. */
export const adaptable = (b: PlannedBlock): boolean => !exactly(b) && b.mark !== 'unknown';
/** The land a block has on the plan as drawn: what its outline comes to once the streets beside it are laid. */
export const landOnPlan = (sub: { fabric: Pick<FabricResult, 'remnants'> }, id: string): Polygon[] => sub.fabric.remnants.filter((r) => r.planned === id).map((r) => r.polygon);

/**
 * Blocks already on the plan that may take another shape, designed with the street block they stand in (SPEC 26.11). What the
 * person holds is kept: the place always, the area to 1% where it is fixed, and the sizes given in the block list.
 */
function adaptTries(doc: Doc, sub: Sub, w: NonNullable<ReturnType<typeof where>>): { tries: LocalTry[]; refused: LocalRefusal[] } {
  const tries: LocalTry[] = [], refused: LocalRefusal[] = [], cell = w.block; if (!cell) return { tries, refused };
  const land = doc.planned.map((b) => ({ b, land: landOnPlan(sub, b.id) })), mine = land.filter((x) => adaptable(x.b) && x.land.length === 1 && inside(x.land[0]!, [cell]) > polygonArea(x.land[0]!) / 2), n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
  const rules = loadCombined(defaultPresetIds(doc)), others = [...sub.fabric.remnants.filter((r) => !undecided(r) && r.use), ...sub.fabric.openSpace.map((p) => ({ polygon: p, planned: undefined }))].filter((r) => boundsOverlap(r.polygon, cell, 1));
  for (const { b, land: [now] } of mine) {
    const size = polygonArea(now!), item = doc.brief.find((x) => x.id === b.item), label = BLOCK_LABELS[b.use], held = b.hold?.includes('size');
    const least = held ? size * (1 - AREA_SLACK) : item?.least ?? 0, most = held ? size * (1 + AREA_SLACK) : item?.most ?? Infinity;
    const q: BlockFitInput = { block: cell, own: now!, shut: others.filter((r) => r.planned !== b.id).map((r) => r.polygon), row: sub.roads.row, streets: doc.streets.map((s) => ({ id: s.id, points: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius) })), width: 0, lane: null, fixed: [], main: doc.streets.filter((s) => roadRank(s.roadClass) > 0).map((s) => ({ points: s.points, half: (streetWidth(rules, s) ?? 0) / 2 + 1 })), depth: depthsOf(doc) };
    for (const f of blockFits(q)) {
      if (b.whole && f.kind !== 'whole') continue;
      const area = polygonArea(f.land), title = f.kind === 'whole' ? `${label}: the whole street block` : f.kind === 'strips' ? `${label}: up to the streets and lots beside it` : `${label}: lots on ${f.kept === f.sides - 1 ? 'every side but one' : f.kept === 1 ? 'the longest side' : `${NUMBER[f.kept] ?? f.kept} sides`}`;
      if (area < least - SAME || area > most + SAME) { refused.push({ title, why: `It would be ${n0(area)} m\u00b2. ${held ? `You fixed its area at ${n0(size)} m\u00b2.` : area < least ? `You asked for no less than ${n0(least)} m\u00b2.` : `You asked for no more than ${n0(most)} m\u00b2.`}` }); continue; }
      if (f.land.holes.length) { refused.push({ title, why: holed('This shape', []) }); continue; }
      tries.push({ kind: 'adapt', title, change: ((p) => `${p.share > 0.995 ? 'All of the land it has now stays in it' : `${Math.round(100 * p.share)}% of the land it has now stays in it, and its middle moves ${n0(p.moves)} m`}. Its use is the same.`)(staysPut(now!, f.land)), adapts: b.id, line: [], ...(doc.principles.lanes.on ? { lanes: 'whole' as const } : {}),
        patch: { planned: doc.planned.map((x) => (x === b ? { ...x, ring: f.land.outer, keep: true, ...(WING_USES.includes(x.use) ? { wings: true as const } : {}), ...(x.keep || x.hold ? {} : { hold: [...SHAPE_FREE] }) } : x)) } });
    }
  }
  return { tries, refused };
}

const COMPASS = ['east', 'north', 'west', 'south'] as const;
/** The side of a block a line runs along. */
function sideOf(p: Polygon, line: readonly Pt[]): string {
  const c = centroid(p.outer), a = line[0]!, b = line[line.length - 1]!, at = closestOnSegment(c, a, b).pt;
  return COMPASS[(Math.round(Math.atan2(at.y - c.y, at.x - c.x) / (Math.PI / 2)) + 4) % 4]!;
}

/** Depths of a lot the arrangements are held to (m). */
const depthsOf = (doc: Doc): CompositionInput['depth'] => ({ least: SHALLOW * DEFAULTS.lotDepth, onLane: laneLimit('lotDepth.min'), target: DEFAULTS.lotDepth, most: doc.maxLotDepth ?? DEFAULTS.maxLotDepth });

/** The changes worth trying for one gap: quick, since no lots are laid. */
export function localTries(doc: Doc, sub: Sub, piece: Trigger, id: () => string = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`): LocalPlan {
  const w = where(doc, sub, piece), none: LocalPlan = { piece, area: w?.area ?? 0, block: w?.unit.reduce((n, p) => n + polygonArea(p), 0) ?? 0, reading: [], tries: [], refused: [] }, title = 'Other layouts for this block';
  if (!w) return none;
  // Too little to lay out again by itself, but a block beside it may be meant to come up to the street or the lots.
  const shaped = adaptTries(doc, sub, w);
  const picked = doc.planned.find((b) => b.id === piece);
  if (picked) return { ...none, ...shaped, refused: shaped.tries.length || shaped.refused.length ? shaped.refused : [{ title, why: adaptable(picked) ? 'It already fills its street block, or no other outline for it was found.' : 'Its outline is fixed as it is.' }] };
  if (typeof piece === 'number' && w.area < LEAST) return shaped.tries.length ? { ...none, ...shaped } : { ...none, refused: [{ title, why: `This land is under ${LEAST} m\u00b2, too small for another layout. Join it to a lot or a block, or leave it.` }] };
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
      // A street round a block turns as tightly as the block's own corner does, so that it takes none of the block. Its curve is
      // drawn in short straight pieces, which lie a few centimetres inside the curve: it turns a little tighter until they clear the block.
      const made = (corner?: number): Street => ({ id: 'try', roadClass, points: l.points, mark: 'preferred', why: 'Local redesign', ...(corner !== undefined ? { corner } : {}), ...(l.culDeSac ? { culDeSac: true } : {}) }), takes = (s: Street) => { const row = rowOfStreet(s, width); return stay.find((b) => intersection(row, [b.polygon]).some((p) => !isLine(p))); };
      let turn = l.kind === 'edge' ? width / 2 : undefined; while (turn !== undefined && turn > width / 8 && takes(made(turn))) turn *= 0.95;
      const street: Street = { ...made(turn), id: id() }, streets = [...doc.streets, street], row = rowOfStreet(street, width), hit = takes(street);
      if (hit) { refused.push({ title: name, why: `It would cross the ${hit.label.toLowerCase()}, which stays where it is.` }); continue; }
      const bad = streetFaults({ ...doc, streets }).find((f) => f.ids.includes(street.id) || !had.includes(f.ids.join() + f.cause));
      if (bad) { refused.push({ title: name, why: bad.cause }); continue; }
      tries.push({ kind: l.kind, title: name, change: `Add a ${Math.round(lineLength(l.points))} m street, ${width} m wide${l.culDeSac ? ', ending in a turning circle' : ''}.`, patch: { streets }, line: difference(row, sub.roads.row).map((p) => p.outer) });
    }
  }
  // Whole arrangements of the street block come first. Lots shaped by hand are the person's, so a block with some is not designed again.
  const byHand = doc.handLots.cells.some((c) => inside(polygon(c.ring), w.unit) > SAME), reading: string[] = [];
  if (byHand) refused.push({ title, why: 'Lots in this block were shaped by hand, and stay. Remove those edits to have the whole block laid out again.' });
  else if (w.block) {
    const lane = doc.principles.lanes.on ? doc.principles.lanes.width : null, width = roadClass ? widthOf(roadClass)! : 0;
    const q: CompositionInput = { block: w.block, land: w.unit, row: sub.roads.row, streets: doc.streets.map((s) => ({ id: s.id, points: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius) })), width, lane, fixed: stay.map((b) => b.polygon), main: doc.streets.filter((s) => roadRank(s.roadClass) > 0).map((s) => ({ points: s.points, half: (streetWidth(rules, s) ?? 0) / 2 + 1 })), depth: depthsOf(doc) };
    const sections = crossSections(q), first: LocalTry[] = []; reading.push(...sections.map((s) => sectionText(s, q.depth)));
    const called = (p: { rows: number; lanes: boolean }, n: number) => `${sentence(count(p.rows, 'row', 'rows'))}${n ? `, ${count(n, 'new street', 'new streets')}` : ''}${p.lanes ? ', with lanes' : lane ? ', no lanes' : ''}`, count = (v: number, one: string, many: string) => `${NUMBER[v] ?? v} ${v === 1 ? one : many}`;
    const across = roadClass ? rowPlans(q, sections) : { plans: [], unreached: [] };
    for (const u of across.unreached) refused.push({ title: called(u, 0), why: `Rows ${Math.round(u.depth)} m deep would fill the block, but the new street they need would reach no other street, or be too short to serve lots.` });
    for (const p of across.plans) {
      const n = p.lines.length, name = called(p, n);
      const added = p.lines.map((l): Street => ({ id: id(), roadClass: roadClass!, points: l.points, mark: 'preferred', why: 'Block redesign', ...(l.court ? { culDeSac: true } : {}) })), streets = [...doc.streets, ...added];
      const change = `Rows about ${Math.round(p.depth)} m deep across the whole block${n ? `, on ${n === 1 ? 'a street' : 'streets'} ${width} m wide` : ''}.`;
      const rows = added.map((s) => rowOfStreet(s, width)), hit = stay.find((b) => rows.some((x) => totalArea(intersection(x, [b.polygon])) > SAME));
      if (hit) { refused.push({ title: name, why: `A street would cross the ${hit.label.toLowerCase()}, which stays where it is.` }); continue; }
      const bad = n ? streetFaults({ ...doc, streets }).find((f) => added.some((s) => f.ids.includes(s.id)) || !had.includes(f.ids.join() + f.cause)) : undefined;
      if (bad) { refused.push({ title: name, why: bad.cause }); continue; }
      first.push({ kind: 'rows', title: n ? name : `${name}, laid out again`, change, patch: n ? { streets } : {}, ...(lane ? { lanes: p.lanes ? 'whole' as const : 'none' as const } : {}), line: rows.flatMap((x) => difference(x, sub.roads.row).map((o) => o.outer)) });
    }
    const outlines = developmentPlans(q); if (outlines.length > OUTLINES) outlines.splice(OUTLINES - 1, outlines.length - OUTLINES);
    for (const use of FORMS) for (const p of WHOLE_ONLY.includes(use) ? outlines.slice(-1) : outlines) {
      if (use === 'apartment' && polygonArea(p.land) > FLATS) { refused.push({ title: BLOCK_LABELS[use], why: `A block of ${(polygonArea(p.land) / 10_000).toFixed(1)} ha needs streets of its own inside it, which Plot does not lay out for apartments yet.` }); continue; }
      if (p.land.holes.length) { refused.push({ title: BLOCK_LABELS[use], why: holed('This shape', []) }); continue; }
      const item = id(), block = id(), label = BLOCK_LABELS[use], where = p.open ? ', facing the main street, lots on the others' : p.kept ? `, lots on ${p.sides === 1 ? 'the rest of the street' : p.kept === 1 ? 'the longest side' : p.kept === p.sides - 1 ? 'every side but one' : `${NUMBER[p.kept] ?? p.kept} sides`}` : ', the whole block';
      first.push({ kind: 'development', title: `${label}${where}`, change: `One ${label.toLowerCase()} block of ${(polygonArea(p.land) / 10_000).toFixed(2)} ha, on its own private lanes${p.kept ? ', with rows of lots on the streets round it' : ' in place of the lots'}.${doc.brief.some((x) => x.use === use) ? '' : ' Your programme has none of these yet.'}`, made: block, line: [], ...(lane ? { lanes: 'whole' as const } : {}),
        patch: { brief: [...doc.brief, { id: item, use, count: 1, area: Math.round(polygonArea(p.land)) }], planned: [...doc.planned, { id: block, item, use, ring: p.land.outer, keep: true, why: 'Block redesign', ...(use === 'apartment' ? {} : { wings: true as const }) }] } });
    }
    // Rows on the streets alone leave land with no use: tried so that a block nothing fills still has the lots it can hold.
    first.push({ kind: 'homes', title: 'Rows on the streets, the rest undecided', change: `Lots up to ${Math.round(q.depth.target)} m deep on each street. The land behind them is left for a later decision.`, patch: {}, rows: q.depth.target, line: [], ...(lane ? { lanes: 'none' as const } : {}) });
    tries.unshift(...shaped.tries, ...first); refused.push(...shaped.refused);
  }
  // The same streets with one type of home in the block, for each type the plan uses. Not where lots were shaped by hand.
  if (!byHand) for (const t of [...doc.lotMix.typologies].filter((x) => x.share > 0).slice(0, TYPES)) {
    const name = (t.label ?? t.id).toLowerCase();
    tries.push({ kind: 'homes', title: `Only ${name} homes here`, change: `Lay the block out again with ${name} homes only. The streets stay as they are.`, patch: {}, only: t.id, line: [] });
  }
  return { ...none, reading, tries, refused };
}
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'], sentence = (t: string) => t[0]!.toUpperCase() + t.slice(1);

/**
 * Land left behind lots can join a pond or a park beside it when a whole plan is laid out. In a redesign nobody asked for that,
 * so what such a block has gained is undecided, and is counted so.
 */
function unclaimed(sub: Sub, made: string | undefined, f: FabricResult, adapted?: { id: string; land: Polygon }): FabricResult {
  const remnants = f.remnants.flatMap((r) => {
    if (undecided(r) || (made && r.planned === made)) return [r];
    // A block whose new outline is the proposal has that outline, and nothing more.
    const had = (adapted && r.planned === adapted.id ? [adapted.land] : [...sub.fabric.remnants.filter((x) => !undecided(x) && x.use === r.use).map((x) => x.polygon), ...sub.fabric.openSpace]).filter((p) => boundsOverlap(p, r.polygon)), more = had.length ? difference([r.polygon], had).filter((p) => polygonArea(p) > SAME) : [];
    if (!more.length) return [r];
    const { use: _u, planned: _p, ...bare } = r;
    return [...difference([r.polygon], more).map((polygon) => ({ ...r, polygon })), ...more.map((polygon) => ({ ...bare, polygon, reason: 'Land behind the rows of lots, beside a block that stays.' }))];
  });
  return { ...f, remnants };
}

/**
 * The same block with a street beside it moved a little (SPEC 26.10): a trial, asked for by itself. Both blocks on the street are
 * laid out again. A street the person fixed is offered only as a decision to set aside, and one that would reach a fixed block is not.
 */
export function shiftTries(doc: Doc, sub: Sub, piece: Trigger): LocalPlan {
  const w = where(doc, sub, piece), none: LocalPlan = { piece, area: w?.area ?? 0, block: w?.unit.reduce((n, p) => n + polygonArea(p), 0) ?? 0, reading: [], tries: [], refused: [] }, title = 'A street moved';
  if (!w?.block) return none;
  const rules = loadCombined(defaultPresetIds(doc)), streets = doc.streets.map((s) => ({ id: s.id, points: s.points, half: (streetWidth(rules, s) ?? 0) / 2 })), had = streetFaults(doc).map((f) => f.ids.join() + f.cause), tries: LocalTry[] = [], refused: LocalRefusal[] = [];
  for (const m of streetShifts({ block: w.block, row: sub.roads.row, depth: depthsOf(doc) }, sub.roads.blocks, streets, doc.boundary)) {
    const street = doc.streets.find((s) => s.id === m.id)!, name = streetLabel(doc.streets, m.id), called = `${name} moved ${m.by} m ${COMPASS[(Math.round(Math.atan2(m.toward.y, m.toward.x) / (Math.PI / 2)) + 4) % 4]!}`, n0 = Math.round;
    const lines = strip(m.lines.get(m.id)!, streets.find((s) => s.id === m.id)!.half), hit = [...doc.planned.map((b) => ({ ring: polygon([...b.ring]), label: BLOCK_LABELS[b.use] })), ...sub.fabric.openSpace.map((ring) => ({ ring, label: 'Park' }))].find((b) => totalArea(intersection([lines], [b.ring])) > SAME);
    if (hit) { refused.push({ title: called, why: `It would cross the ${hit.label.toLowerCase()}, which stays where it is.` }); continue; }
    if (doc.handLots.cells.some((c) => totalArea(intersection([lines], [polygon(c.ring)])) > SAME)) { refused.push({ title: called, why: 'It would cross lots shaped by hand, which stay.' }); continue; }
    const next = doc.streets.map((s) => (m.lines.has(s.id) ? { ...s, points: m.lines.get(s.id)! } : s)), bad = streetFaults({ ...doc, streets: next }).find((f) => !had.includes(f.ids.join() + f.cause));
    if (bad) { refused.push({ title: called, why: bad.cause }); continue; }
    tries.push({ kind: 'shift', title: called, change: `This block goes from ${n0(m.depth[0])} to ${n0(m.depth[1])} m deep and the one across the street from ${n0(m.across[0])} to ${n0(m.across[1])} m. No street is added.${street.keep ? ' You fixed this street where it is.' : ''}`, patch: { streets: next }, line: [lines.outer] });
  }
  if (!tries.length && !refused.length) refused.push({ title, why: 'No street beside this block can move up to 30 m and leave both blocks a whole number of rows deep.' });
  return { ...none, tries, refused };
}

/** Lay out the land one change reaches, and read it against the plan as it stands. A change that uses little of the land is refused with its figures; one that leaves a lot short of a rule is offered, and says so. */
export function tryLocal(doc: Doc, sub: Sub, piece: Trigger, t: LocalTry): LocalOption | LocalRefusal {
  const w = where(doc, sub, piece); if (!w) return { title: t.title, why: 'The land has changed.' };
  const { gap, area, base, block, unit } = w, r = piecesOf(layoutRequest({ ...doc, ...t.patch }, !!t.patch.streets)), all = r.pieces.map((p) => p.polygon), old = base.pieces.map((p) => p.polygon);
  // A street takes no land from a block that stays, and it is the street as built that counts: where it meets another, its corner is
  // cut wider than the line it was tried as.
  const fixed = [...(t.patch.planned ?? doc.planned).map((b) => ({ polygon: polygon([...b.ring]), label: BLOCK_LABELS[b.use] })), ...sub.fabric.openSpace.map((polygon) => ({ polygon, label: 'Park' }))], taken = t.patch.streets ? difference(r.roads.row, sub.roads.row) : [];
  const crossed = taken.length ? fixed.find((b) => intersection(taken, [b.polygon]).some((p) => !isLine(p))) : undefined;
  if (crossed) return { title: t.title, why: `A street, or its corner where it meets another, would take land from the ${crossed.label.toLowerCase()}, which stays where it is.` };
  // The whole street block, with any other block the change reaches.
  const mine0 = (p: Polygon) => !!block && inside(p, [block]) > polygonArea(p) / 2, other = t.patch.streets ? changed(all, old) : [];
  const moved = all.filter((p) => mine0(p) || other.includes(p)), was = [...unit, ...(t.patch.streets ? changed(old, all).filter((p) => !unit.includes(p)) : [])], adapts = t.adapts ? { id: t.adapts, land: polygon([...t.patch.planned!.find((b) => b.id === t.adapts)!.ring]), had: landOnPlan(sub, t.adapts), use: doc.planned.find((b) => b.id === t.adapts)!.use } : undefined, land = union([...was, ...moved, ...(adapts ? [adapts.land, ...adapts.had, ...intersection([polygon([...doc.planned.find((b) => b.id === t.adapts)!.ring])], [block ?? adapts.land])] : [])]), most = doc.maxLotDepth ?? DEFAULTS.maxLotDepth;
  const pr = r.request.principles, touches = (p: Polygon) => land.some((b) => boundsOverlap(b, p, 1));
  // The types of home this land is asked for are what the whole plan still wants, given the lots that stay.
  const weigh = (l: FabricResult['lots'][number]) => (doc.lotMix.mixBasis === 'frontage' ? l.frontage : doc.lotMix.mixBasis === 'units' ? l.units : 1), here = sub.fabric.lots.filter((l) => inside(l.polygon, land) > l.area / 2), out = sub.fabric.lots.filter((l) => !here.includes(l));
  const all0 = sub.fabric.lots.reduce((n, l) => n + weigh(l), 0), parts = r.request.typologies.reduce((n, t) => n + t.share, 0) || 1, wants = r.request.typologies.map((t) => Math.max(0, (t.share / parts) * all0 - out.filter((l) => l.typology === t.id).reduce((n, l) => n + weigh(l), 0)));
  // The land holds that mix as its own, so the plan laid out again gives what was looked at and does not share the types out afresh.
  if (!wants.some((v) => v > 0)) r.request.typologies.forEach((x, i) => { wants[i] = x.share; });
  const sum = wants.reduce((n, v) => n + v, 0), basis = doc.lotMix.mixBasis === 'frontage' ? 'frontage' as const : 'homes' as const, parts100 = t.only ? { [t.only]: 100 } : Object.fromEntries(r.request.typologies.flatMap((x, i) => { const v = Math.round((100 * wants[i]!) / (sum || 1)); return v > 0 ? [[x.id, v] as const] : []; }));
  const mid = labelPoint(gap), old0 = doc.streets.map((s) => ({ id: s.id, d: Math.min(...s.points.slice(1).map((p, i) => closestOnSegment(mid, s.points[i]!, p).dist)) })).sort((a, b) => a.d - b.d)[0]?.id ?? '', tied = t.patch.streets?.find((s) => !doc.streets.some((x) => x.id === s.id))?.id ?? old0;
  const mine = moved.filter((p) => polygonArea(p) >= LEAST).map((p) => ({ at: labelPoint(p), mix: { basis, parts: parts100 }, street: tied, ...(t.lanes ? { lanes: t.lanes } : {}), ...(t.rows ? { rows: t.rows } : {}) })), areaMixes = [...heldMixes(doc).filter((m) => !moved.some((p) => pointInPolygon(m.at, p))), ...(Object.keys(parts100).length ? mine : [])];
  const patch: Partial<Doc> = { ...t.patch, areaMixes };
  // The land with the fixed blocks beside it, as the plan has them: a lane is routed by what stands next to it.
  const beside = (pr?.reserved ?? []).filter((x) => touches(x.polygon)), scope = union([...moved, ...beside.map((x) => x.polygon)]);
  const blocks = r.request.blocks.filter((b) => b.program === 'lot_fabric').flatMap((b) => (land.some((p) => inside(p, [b.polygon]) > SAME) ? intersection([b.polygon], scope).filter((p) => land.some((q) => inside(q, [p]) > SAME)).map((polygon) => ({ ...b, polygon })) : []));
  const fabric = unclaimed(sub, t.made, computeFabric({ ...r.request, areaMixes, blocks, ...(pr ? { principles: { ...pr, ...(pr.reserved ? { reserved: beside } : {}) } } : {}) }), adapts);
  // A block with a layout of its own is read on both plans; a park, a pond or land held for later has none.
  const built = adapts && !['park', 'stormwater', 'school', 'civic', ...LATER_USES].includes(adapts.use) ? [adapts.id] : [];
  const now = figures(doc, sub.fabric, sub.roads, land, gap, most, built), then = figures({ ...doc, ...t.patch }, fabric, r.roads, land, gap, most, [...built, ...(t.made ? [t.made] : [])]);
  if (adapts) {
    const own = (f: Pick<FabricResult, 'remnants'>) => totalArea(landOnPlan({ fabric: f }, adapts.id)); now.block = own(sub.fabric); then.block = own(fabric);
    // The project keeps the outline the plan has, corners and all, so that every area of it is read from the one shape.
    const [as, more] = landOnPlan({ fabric }, adapts.id); if (as && !more && !as.holes.length) patch.planned = t.patch.planned!.map((b) => (b.id === adapts.id ? { ...b, ring: as.outer } : b));
    // Land held for a later decision is no use found for it: a reserve that grows leaves as much undecided as before.
    if (LATER_USES.includes(adapts.use)) then.undecided += Math.max(0, then.block - now.block);
  }
  const m = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;
  const whole = typeof piece === 'number' ? area : Math.max(LEAST, unused(now)), better = typeof piece === 'string' && then.poor + then.relief < now.poor + now.relief && unused(then) <= unused(now) + LEAST;
  // The person says a block is to fill its street block: doing so is what was asked for, however little land it settles.
  const asked = !!adapts && !!doc.planned.find((b) => b.id === adapts.id)?.whole, idle = adapts && !asked && unused(now) - unused(then) < SAME && then.lots <= now.lots;
  const why = adapts ? (idle ? `It changes the block and finds no use for land that has none now (${useless(now, m)}).` : hollow(now, then) ? `${worse({ now, then })} more lots than now are short of a rule or have no house plan that fits.` : built.length && now.developmentHomes && !then.developmentHomes ? 'No arrangement of buildings was found for the block in this shape.' : null)
    : typeof piece === 'number' && now.gap - then.gap < GAIN * area ? `${m(then.gap)} of this piece's ${m(now.gap)} would still have no use.` : !better && unused(now) - unused(then) < GAIN * whole ? `${m(unused(then))} of the whole block would still have no use (${useless(then, m)}), where ${m(unused(now))} has none now (${useless(now, m)}).`
    : t.made && !then.developmentHomes ? 'No arrangement of buildings was found for a development block of this shape.'
    : hollow(now, then) ? `It adds ${then.lots - now.lots} lots, and ${worse({ now, then })} more than now are short of a rule or have no house plan that fits.` : null;
  if (why) return { title: t.title, why };
  // The whole plan with this block as it would be, for what is read over more than the block.
  const off = (p: Polygon) => inside(p, land) <= polygonArea(p) / 2, count = (f: LocalFigures): FitCounts => ({ homes: f.homes, laneHomes: f.laneHomes, driveways: f.driveways, walkways: f.walkways }), made = (fabric.placed ?? []).find((b) => b.id === t.made);
  const fit = programmeFit({ doc, next: { ...doc, ...t.patch }, roads: sub.roads, nextRoads: r.roads, fabric: sub.fabric, then: { lots: [...out, ...fabric.lots], lanes: [...sub.fabric.lanes.filter((l) => l.polygon.every(off)), ...fabric.lanes] }, land, counts: { now: count(now), then: count(then) }, designs: doc.designs, ...(made && !doc.brief.some((x) => x.use === made.use) ? { added: { label: BLOCK_LABELS[made.use as BlockUse], homes: then.developmentHomes } } : {}), ...(adapts && block ? { adapts: shapeFit(doc, sub, adapts, block, now.block, then.block) } : {}) });
  const kinds = (lots: readonly { typology: string }[]) => { const by = new Map<string, number>(); for (const l of lots) by.set(l.typology, (by.get(l.typology) ?? 0) + 1); return [...by].map(([typology, n]) => ({ typology, lots: n })).sort((a, b) => b.lots - a.lots); };
  return { kind: t.kind, title: t.title, change: adapts ? `Its area goes from ${m(now.block)} to ${m(then.block)}. ${t.change}` : t.change, now, then, patch, ...(adapts ? { adapts: adapts.id } : {}), over: totalArea(land), was: kinds(here), mix: kinds(fabric.lots), fit, land, laid: { lots: fabric.lots, remnants: fabric.remnants, lanes: fabric.lanes, walkways: fabric.walkways },
    show: [...(adapts ? landOnPlan({ fabric }, adapts.id).map((p) => ({ label: `${BLOCK_LABELS[adapts.use]}: ${m(polygonArea(p))}`, ring: p.outer })) : []), ...(t.line.length ? difference(intersection(r.roads.row, land), sub.roads.row).filter((p) => polygonArea(p) > SAME).map((p) => ({ label: t.kind === 'shift' ? 'Street, moved' : 'New street', ring: p.outer })) : []), ...(fabric.placed ?? []).filter((b) => b.id === t.made || built.includes(b.id)).flatMap((b) => [{ label: `${b.label}: ${drawn(b)} homes`, ring: b.polygon.outer }, ...[...(b.town?.parking ?? []), ...(b.flats?.parking ?? [])].flatMap((p) => [{ label: '', ring: p.outer }, ...p.holes.map((ring) => ({ label: '', ring, hole: true as const }))]), ...[...(b.town?.rows ?? []), ...(b.town?.hall ? [b.town.hall] : []), ...(b.flats?.buildings ?? [])].map((x) => ({ label: '', ring: x.polygon.outer }))]), ...fabric.lots.map((l) => ({ label: '', ring: l.polygon.outer })), ...[...fabric.lanes, ...fabric.walkways].flatMap((x) => x.polygon.map((p) => ({ label: 'centreline' in x && 'zone' in x ? 'Lane' : 'Walkway', ring: p.outer }))), ...fabric.remnants.filter(undecided).filter((x) => polygonArea(x.polygon) > SEEN).map((x) => ({ label: 'Undecided', ring: x.polygon.outer }))] };
}

/** What a new outline does to the block itself: its size against what was asked for, and whether it fills its street block where that is wanted. */
function shapeFit(doc: Doc, sub: Sub, a: { id: string; land: Polygon; had: Polygon[] }, block: Polygon, now: number, then: number): Fit[] {
  const b = doc.planned.find((x) => x.id === a.id)!, item = doc.brief.find((x) => x.id === b.item), label = BLOCK_LABELS[b.use], n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), part = now ? (then - now) / now : 0, sized = !!b.hold?.includes('size') || item?.least !== undefined || item?.most !== undefined;
  // Smaller by more than rounding, or larger by more than a block may be on a first plan, is a change to the programme; the person says whether it is wanted.
  const away = part < -AREA_SLACK || (!b.whole && !sized && part > BLOCK_SEARCH.flex), out: Fit[] = [{ id: `size:${b.id}`, firm: away ? 'prefer' : 'open', what: `${label}: ${n0(now)} m\u00b2 now, ${n0(then)} m\u00b2 with it`, said: `${part < 0 ? 'Smaller' : 'Larger'} by ${n0(Math.abs(then - now))} m\u00b2 (${(100 * Math.abs(part)).toFixed(1)}%).${item?.area ? ` The programme asks for ${n0(item.area)} m\u00b2.` : ''}`, now, then, away, toward: false }];
  const put = staysPut(a.had[0]!, a.land);
  if (put.share < BLOCK_FIT.place) out.push({ id: `place:${b.id}`, firm: b.hold?.includes('place') ? 'decided' : 'prefer', what: `Moves the ${label.toLowerCase()} off most of the land it is on`, said: `${Math.round(100 * put.share)}% of that land stays in it.`, now: 1, then: put.share, away: true, toward: false });
  if (b.mark === 'preferred') out.push({ id: `shape:${b.id}`, firm: 'prefer', what: `Changes the ${label.toLowerCase()}, which you preferred as it is`, said: '', now: 1, then: 0, away: true, toward: false });
  if (b.whole) { const shut = sub.fabric.remnants.filter((r) => !undecided(r) && r.use && r.planned !== b.id).map((r) => r.polygon), f = (own: Polygon) => fills({ block, own, shut }), f0 = f(a.had[0]!), f1 = f(a.land); out.push({ id: `fills:${b.id}`, firm: 'decided', what: `${label} fills its street block`, said: `${(100 * f0).toFixed(1)}% now, ${(100 * f1).toFixed(1)}% with it.`, now: f0, then: f1, away: f1 < f0 - 0.001, toward: f1 > f0 + 0.001 }); }
  return out;
}

export interface Accepted { patch: Partial<Doc>; roads: RoadResult; fabric: FabricResult }
/**
 * The plan with an arrangement taken up (SPEC 26.6): what was looked at, inside the land it was laid out on, and everything
 * else as it stands. No lot is cut again. What depends on the lots (totals, blocks, traffic, planting) is worked out from them.
 * The choice is kept with the project, so later edits leave it be or say that they reach it (heldDesigns.ts).
 * Null where the two do not make up the whole of the land between them: the plan is then laid out again, and says so.
 */
export function acceptLocal(doc: Doc, sub: Sub, o: Pick<LocalOption, 'patch' | 'land' | 'laid'> & Partial<Pick<LocalOption, 'title' | 'then' | 'fit'>>, chosen: { id: string; date: string } = { id: 'chosen', date: '' }): Accepted | null {
  const next = { ...doc, ...o.patch }, { roads, request, zones } = layoutRequest(next, !!o.patch.streets), had = { ...doc, zones: syncBlocks(doc.zones, doc.boundary, sub.roads.blocks) }, as = compose(request, sub.fabric, o, false, blockJobsOf(had));
  if (!as) return null;
  const { lots, remnants, lanes, walkways, openSpace } = plain(as), set = against(o.fit ?? []);
  // A choice this one lies over is replaced by it.
  const over = new Set((sub.fabric.designs ?? []).filter((d) => d.land.some((p) => inside(p as Polygon, o.land) > SAME)).map((d) => d.id)), gone = (d: AcceptedDesign) => over.has(d.id) || d.land.some((r) => inside(polygon([...r]), o.land) > SAME);
  const design: AcceptedDesign = { id: chosen.id, title: o.title ?? 'Block laid out again', date: chosen.date, land: o.land.map((p) => p.outer), rules: rulesMark(next), asked: askedMark({ ...next, zones }, o.land.map((p) => p.outer)), lots: o.then?.lots ?? 0, homes: o.then?.homes ?? 0, ...(set.length ? { aside: set.map((f) => `${f.what}${f.said ? `: ${f.said}` : ''}`) } : {}) };
  const fabric = computeFabric({ ...request, as: { lots, remnants, lanes, walkways, openSpace } });
  // The whole plan as it will be shown, streets and all, against the whole plan as it is now.
  const site = [polygon([...next.boundary])], wrongs = (d: Doc, r: RoadResult, f: FabricResult) => wrongsOf(site, landOfPlan(d, r, f));
  if (worsened(wrongs({ ...next, zones }, roads, fabric), gapsFilled(wrongs(had, sub.roads, sub.fabric), o.land)).length) return null;
  // The lots go into the project, so the choice does not hang on the finished plan being found again.
  const record = recordOf(next, o.land, { ...o.laid, lots: lots.filter((l) => inside(l.polygon, o.land) > l.area / 2) });
  return { patch: { ...o.patch, zones, designs: [...doc.designs.filter((d) => !gone(d)), { ...design, record }] }, roads, fabric: { ...fabric, designs: [...(sub.fabric.designs ?? []).filter((d) => !over.has(d.id)), { id: design.id, land: record.land, laid: laidOf(record), types: record.types }] } };
}

/** Land of the block with no use (m2): undecided, in a lot past the depth of one, or in a development block with nothing planned on it. */
export const unused = (f: LocalFigures): number => f.undecided + f.deep + f.unplanned;
/** Whether an arrangement gives the whole block a use, but for a hand's breadth. */
export const complete = (o: Pick<LocalOption, 'then' | 'over'>): boolean => unused(o.then) <= Math.max(LEAST, WHOLE * o.over);
/** More lots than now short of a rule, or that no house plan fits. */
export const worse = (o: Pick<LocalOption, 'now' | 'then'>): number => Math.max(0, o.then.relief - o.now.relief) + Math.max(0, o.then.poor - o.now.poor);
/** Land filled with lots that do not work: at least two more with a fault, and as many as the lots gained. */
export const hollow = (now: LocalFigures, then: LocalFigures): boolean => { const bad = worse({ now, then }); return bad > 1 && bad >= then.lots - now.lots; };
/** How much an arrangement changes: the lots alone, then the form of housing, then new streets, then a street drawn for one fixed block. */
const REACH: Record<LocalKind, number> = { lanes: 0, homes: 0, development: 1, rows: 2, middle: 2, side: 3, court: 3, edge: 3, shift: 3, adapt: 1 };
/** One that takes out every lot changes what the block is for, so it comes after those that keep some. */
const step = (o: LocalOption): number => (o.now.lots && !o.then.lots ? 4 : REACH[o.kind]);
/** Whether it goes against a requirement or a decision already made: not Plot's to recommend. */
export const setsAside = (o: Pick<LocalOption, 'fit'>): boolean => against(o.fit).length > 0;
/** One step for land without a use, one for a preference left behind: neither stands in for the other. */
const tier = (o: LocalOption): number => Number(!complete(o)) + Number(departs(o.fit).length > 0);
/** Those that keep every requirement and decision first, then those that leave no more lots short of a rule, then those that use the whole block and keep to the preferences, then the least change, the least land without a use and the least new street. Homes are shown, and decide nothing. */
export const inOrder = (o: readonly LocalOption[]): LocalOption[] => [...o].sort((a, b) => Number(setsAside(a)) - Number(setsAside(b)) || Number(worse(a) > 0) - Number(worse(b) > 0) || tier(a) - tier(b) || departs(a.fit).length - departs(b.fit).length || Number(complete(b)) - Number(complete(a)) || (complete(a) ? step(a) - step(b) || unused(a.then) - unused(b.then) || a.then.street - b.then.street : unused(a.then) - unused(b.then) || a.then.street - b.then.street));
