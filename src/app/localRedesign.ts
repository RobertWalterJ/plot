/**
 * One street block drawn again a few ways without drawing the neighbourhood again (SPEC 26.4, 26.5). Land left over is what
 * the person picks; the whole street block it is in is what is designed again, so every generated lot, row and lane there
 * can go. Plot tries a small number of different arrangements with the plan's own layout and rules, and says what each
 * would do with all of the land. Everything the person fixed stays. Nothing changes until one is taken up.
 */
import { bounds, centroid, closestOnSegment, difference, intersection, labelPoint, lineLength, pointInPolygon, polygon, polygonArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { undecided } from '../generators/lots/hand.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { crossSections, developmentPlans, rowPlans, sectionText, type CompositionInput } from '../principles/blockComposition.ts';
import { laneLimit } from '../principles/lanes.ts';
import { drivewaysOnMain } from './measures.ts';
import { localStreets, type LocalStreetKind } from '../principles/localStreets.ts';
import { roadRank } from '../principles/mainStreets.ts';
import type { BlockUse } from '../principles/blocks.ts';
import { BLOCK_LABELS, blockHomes } from './brief.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, heldMixes, type AreaMix, type Doc, type Street } from './docmodel.ts';
import { LANE_CLASSES, loadCombined, roadClasses } from './rulesets.ts';
import { streetFaults } from './streetFaults.ts';
import { rowOfStreet, streetWidth } from './streetWidths.ts';
import { computeFabric, layoutRequest, type FabricResult, type PlacedBrief } from './subdivide.ts';

/** What stands on the land looked at, before or after. */
export interface LocalFigures { lots: number; homes: number; /** m2, over the land compared and in the gap itself. */ undecided: number; gap: number; street: number; /** Street length (m). */ length: number; /** Lots short of a rule, and lots no house plan fits. */ relief: number; poor: number; /** Lots that meet every rule and have a house plan that fits. */ sound: number; /** Lots with a driveway on a street above a local one. */ driveways: number;
  /** The rest of the account of the land (m2): in lots, in lanes and walkways, and in a development block, with the homes its layout fits. */ inLots: number; lanes: number; development: number; developmentHomes: number; /** Homes land of that size usually takes in that form. */ developmentUsual: number;
  /** Land in lots past the depth the plan asks for (m2): it is in a lot, and it is not used. */ deep: number }
export type LocalKind = LocalStreetKind | 'homes' | 'rows' | 'lanes' | 'development';
export interface LocalOption {
  kind: LocalKind; title: string; change: string;
  now: LocalFigures; then: LocalFigures;
  /** The land every figure is over (m2). */
  over: number;
  /** Outlines to show on the plan. */
  show: { label: string; ring: Ring }[];
  patch: Partial<Doc>;
  /** The lots now and after it, by type. */
  was: { typology: string; lots: number }[]; mix: { typology: string; lots: number }[];
  /** The land laid out again, and all that was laid out on it: taken up, the plan is this, not another run of the generator. */
  land: Polygon[]; laid: Laid;
}
type Laid = Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways'>;

/** Search limits, not standards: land that changes less than this is the same land (m2), the smallest gap looked at (m2), the least a change must take out of the undecided land (share of the gap), the most types of home tried, and the smallest undecided piece drawn (m2). */
export const LEAST = 250;
const SAME = 2, GAIN = 0.25, TYPES = 3, SEEN = 20;
/** An arrangement that leaves no more of the block than this undecided or past the wanted depth uses the whole block (share). A search setting. */
const WHOLE = 0.02;
/** Development blocks tried: forms the layout can draw homes for, on up to this many outlines. */
const FORMS: readonly BlockUse[] = ['condo_townhouse', 'stacked_townhouse', 'apartment'], OUTLINES = 3;
/** A development block that fits under this share of the homes its size usually takes is not using its land. A search setting. */
const USED = 0.6;
/** The largest single block of apartments tried (m²): a search setting. A larger one is a site plan with streets in it, and one row of buildings round a yard does not answer it. */
const FLATS = 20_000;
/** The shallowest row tried, as a share of the usual lot depth: whether a house fits one is for the lot layout to say. A search setting. */
const SHALLOW = 0.8;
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

/** Homes a development block's own layout draws. With no layout Plot estimates homes from the size of a block: that is not a design, and counts as none here. */
const drawn = (b: PlacedBrief): number => (b.town || b.flats ? b.homes : 0);
function figures(doc: Doc, f: Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways' | 'placed'>, roads: RoadResult, land: readonly Polygon[], gap: Polygon, most: number, made: readonly string[] = []): LocalFigures {
  const lots = f.lots.filter((l) => inside(l.polygon, land) > l.area / 2), blocks = (f.placed ?? []).filter((b) => made.includes(b.id)), developmentHomes = blocks.reduce((n, b) => n + drawn(b), 0);
  return {
    inLots: lots.reduce((s, l) => s + l.area, 0), lanes: [...f.lanes, ...f.walkways].flatMap((x) => x.polygon).reduce((s, p) => s + inside(p, land), 0), development: blocks.reduce((s, b) => s + inside(b.polygon, land), 0), developmentHomes, developmentUsual: blocks.reduce((s, b) => s + blockHomes(b.use, polygonArea(b.polygon)), 0),
    deep: lots.reduce((s, l) => s + (l.depth > most ? (l.area * (l.depth - most)) / l.depth : 0), 0),
    lots: lots.length, homes: lots.reduce((n, l) => n + l.units, developmentHomes), undecided: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, land), 0), gap: f.remnants.filter(undecided).reduce((s, r) => s + inside(r.polygon, [gap]), 0),
    street: totalArea(intersection(roads.row, [...land])), length: roads.roads.reduce((s, r) => s + along(r.centreline, land), 0),
    relief: lots.filter((l) => l.status !== 'pass').length, poor: lots.filter((l) => l.review).length, sound: lots.filter((l) => l.status === 'pass' && !l.review).length, driveways: drivewaysOnMain(doc, lots) ?? 0,
  };
}
/** Length of a line on the land, read every metre. */
function along(line: readonly Pt[], land: readonly Polygon[]): number {
  let n = 0;
  const strip = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y); if (l < 1e-6) return 0; const nx = -(b.y - a.y) / l / 2, ny = (b.x - a.x) / l / 2; return totalArea(intersection([polygon([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }])], [...land])); };
  for (let i = 0; i + 1 < line.length; i++) n += strip(line[i]!, line[i + 1]!);
  return n;
}

/** What draws attention to a block: a piece of land left over, by its place in the plan, or a lot that does not work, by its id. */
export type Trigger = number | string;
type Sub = { roads: RoadResult; fabric: FabricResult };
/** One change to try: what it is, and the change to the project it stands for. */
export interface LocalTry { kind: LocalKind; title: string; change: string; patch: Partial<Doc>; /** The one type of home asked for. */ only?: string; /** Rear lanes there, and the depth its rows are held to. */ lanes?: AreaMix['lanes']; rows?: number; /** The development block it adds. */ made?: string; /** The new street's outline. */ line: Ring[] }
export interface LocalPlan { piece: Trigger; area: number; /** The street block that is designed again (m2, its fixed land left out), and what its depth allows. */ block: number; reading: string[]; tries: LocalTry[]; /** Changes ruled out before any lots were laid, and why. */ refused: LocalRefusal[] }
export interface LocalRefusal { title: string; why: string }

/** The gap, the piece of land between streets and fixed blocks that it is in, and the whole street block: `unit` is all of its land that is not fixed. */
function where(doc: Doc, sub: Sub, piece: Trigger) {
  const left = typeof piece === 'number' ? sub.fabric.remnants[piece] : undefined, gap = typeof piece === 'string' ? sub.fabric.lots.find((l) => l.id === piece) : left && undecided(left) ? left : undefined; if (!gap) return null;
  const area = polygonArea(gap.polygon), base = piecesOf(layoutRequest(doc)), host = base.pieces.find((b) => inside(gap.polygon, [b.polygon]) > area / 2);
  const block = base.roads.blocks.find((b) => inside(gap.polygon, [b]) > area / 2), unit = block ? base.pieces.map((b) => b.polygon).filter((p) => inside(p, [block]) > polygonArea(p) / 2) : [];
  return { gap: gap.polygon, area, base, host, block, unit };
}

const COMPASS = ['east', 'north', 'west', 'south'] as const;
/** The side of a block a line runs along. */
function sideOf(p: Polygon, line: readonly Pt[]): string {
  const c = centroid(p.outer), a = line[0]!, b = line[line.length - 1]!, at = closestOnSegment(c, a, b).pt;
  return COMPASS[(Math.round(Math.atan2(at.y - c.y, at.x - c.x) / (Math.PI / 2)) + 4) % 4]!;
}

/** The changes worth trying for one gap: quick, since no lots are laid. */
export function localTries(doc: Doc, sub: Sub, piece: Trigger, id: () => string = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`): LocalPlan {
  const w = where(doc, sub, piece), none: LocalPlan = { piece, area: w?.area ?? 0, block: w?.unit.reduce((n, p) => n + polygonArea(p), 0) ?? 0, reading: [], tries: [], refused: [] }, title = 'Other layouts for this block';
  if (!w) return none;
  if (typeof piece === 'number' && w.area < LEAST) return { ...none, refused: [{ title, why: `This land is under ${LEAST} m\u00b2, too small for another layout. Join it to a lot or a block, or leave it.` }] };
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
  // Whole arrangements of the street block come first. Lots shaped by hand are the person's, so a block with some is not designed again.
  const byHand = doc.handLots.cells.some((c) => inside(polygon(c.ring), w.unit) > SAME), reading: string[] = [];
  if (byHand) refused.push({ title, why: 'Lots in this block were shaped by hand, and stay. Remove those edits to have the whole block laid out again.' });
  else if (w.block) {
    const lane = doc.principles.lanes.on ? doc.principles.lanes.width : null, width = roadClass ? widthOf(roadClass)! : 0;
    const q: CompositionInput = { block: w.block, land: w.unit, row: sub.roads.row, streets: doc.streets.map((s) => ({ id: s.id, points: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius) })), width, lane, fixed: stay.map((b) => b.polygon), depth: { least: SHALLOW * DEFAULTS.lotDepth, onLane: laneLimit('lotDepth.min'), target: DEFAULTS.lotDepth, most: doc.maxLotDepth ?? DEFAULTS.maxLotDepth } };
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
    const outlines = developmentPlans(q).slice(0, OUTLINES);
    for (const use of FORMS) for (const p of use === 'apartment' ? outlines.slice(-1) : outlines) {
      if (use === 'apartment' && polygonArea(p.land) > FLATS) { refused.push({ title: BLOCK_LABELS[use], why: `A block of ${(polygonArea(p.land) / 10_000).toFixed(1)} ha needs streets of its own inside it, which Plot does not lay out for apartments yet.` }); continue; }
      const item = id(), block = id(), label = BLOCK_LABELS[use], where = p.kept ? `, lots on ${p.sides === 1 ? 'the rest of the street' : p.kept === 1 ? 'the longest side' : p.kept === p.sides - 1 ? 'every side but one' : `${NUMBER[p.kept] ?? p.kept} sides`}` : ', the whole block';
      first.push({ kind: 'development', title: `${label}${where}`, change: `One ${label.toLowerCase()} block of ${(polygonArea(p.land) / 10_000).toFixed(2)} ha, on its own private lanes${p.kept ? ', with rows of lots on the streets round it' : ' in place of the lots'}.${doc.brief.some((x) => x.use === use) ? '' : ' Your programme has none of these yet.'}`, made: block, line: [], ...(lane ? { lanes: 'whole' as const } : {}),
        patch: { brief: [...doc.brief, { id: item, use, count: 1, area: Math.round(polygonArea(p.land)) }], planned: [...doc.planned, { id: block, item, use, ring: p.land.outer, keep: true, why: 'Block redesign' }] } });
    }
    // Rows on the streets alone leave land with no use: tried so that a block nothing fills still has the lots it can hold.
    first.push({ kind: 'homes', title: 'Rows on the streets, the rest undecided', change: `Lots up to ${Math.round(q.depth.target)} m deep on each street. The land behind them is left for a later decision.`, patch: {}, rows: q.depth.target, line: [], ...(lane ? { lanes: 'none' as const } : {}) });
    tries.unshift(...first);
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
function unclaimed(sub: Sub, made: string | undefined, f: FabricResult): FabricResult {
  const remnants = f.remnants.flatMap((r) => {
    if (undecided(r) || (made && r.planned === made)) return [r];
    const had = [...sub.fabric.remnants.filter((x) => !undecided(x) && x.use === r.use).map((x) => x.polygon), ...sub.fabric.openSpace].filter((p) => boundsOverlap(p, r.polygon)), more = had.length ? difference([r.polygon], had).filter((p) => polygonArea(p) > SAME) : [];
    if (!more.length) return [r];
    const { use: _u, planned: _p, ...bare } = r;
    return [...difference([r.polygon], more).map((polygon) => ({ ...r, polygon })), ...more.map((polygon) => ({ ...bare, polygon, reason: 'Land behind the rows of lots, beside a block that stays.' }))];
  });
  return { ...f, remnants };
}

/** Lay out the land one change reaches, and read it against the plan as it stands. A change that uses little of the land is refused with its figures; one that leaves a lot short of a rule is offered, and says so. */
export function tryLocal(doc: Doc, sub: Sub, piece: Trigger, t: LocalTry): LocalOption | LocalRefusal {
  const w = where(doc, sub, piece); if (!w) return { title: t.title, why: 'The land has changed.' };
  const { gap, area, base, block, unit } = w, r = piecesOf(layoutRequest({ ...doc, ...t.patch }, !!t.patch.streets)), all = r.pieces.map((p) => p.polygon), old = base.pieces.map((p) => p.polygon);
  // The whole street block, with any other block the change reaches.
  const mine0 = (p: Polygon) => !!block && inside(p, [block]) > polygonArea(p) / 2, other = t.patch.streets ? changed(all, old) : [];
  const moved = all.filter((p) => mine0(p) || other.includes(p)), was = [...unit, ...(t.patch.streets ? changed(old, all).filter((p) => !unit.includes(p)) : [])], land = union([...was, ...moved]), most = doc.maxLotDepth ?? DEFAULTS.maxLotDepth;
  const pr = r.request.principles, touches = (p: Polygon) => land.some((b) => boundsOverlap(b, p, 1));
  // The types of home this land is asked for are what the whole plan still wants, given the lots that stay.
  const weigh = (l: FabricResult['lots'][number]) => (doc.lotMix.mixBasis === 'frontage' ? l.frontage : doc.lotMix.mixBasis === 'units' ? l.units : 1), here = sub.fabric.lots.filter((l) => inside(l.polygon, land) > l.area / 2), out = sub.fabric.lots.filter((l) => !here.includes(l));
  const all0 = sub.fabric.lots.reduce((n, l) => n + weigh(l), 0), parts = r.request.typologies.reduce((n, t) => n + t.share, 0) || 1, wants = r.request.typologies.map((t) => Math.max(0, (t.share / parts) * all0 - out.filter((l) => l.typology === t.id).reduce((n, l) => n + weigh(l), 0)));
  // The land holds that mix as its own, so the plan laid out again gives what was looked at and does not share the types out afresh.
  if (!wants.some((v) => v > 0)) r.request.typologies.forEach((x, i) => { wants[i] = x.share; });
  const sum = wants.reduce((n, v) => n + v, 0), basis = doc.lotMix.mixBasis === 'frontage' ? 'frontage' as const : 'homes' as const, parts100 = t.only ? { [t.only]: 100 } : Object.fromEntries(r.request.typologies.flatMap((x, i) => { const v = Math.round((100 * wants[i]!) / (sum || 1)); return v > 0 ? [[x.id, v] as const] : []; }));
  const mid = labelPoint(gap), old0 = doc.streets.map((s) => ({ id: s.id, d: Math.min(...s.points.slice(1).map((p, i) => closestOnSegment(mid, s.points[i]!, p).dist)) })).sort((a, b) => a.d - b.d)[0]?.id ?? '', tied = t.patch.streets?.find((s) => !doc.streets.some((x) => x.id === s.id))?.id ?? old0;
  const mine = moved.filter((p) => polygonArea(p) >= LEAST).map((p) => ({ at: labelPoint(p), mix: { basis, parts: parts100 }, street: tied, ...(t.lanes ? { lanes: t.lanes } : {}), ...(t.rows ? { rows: t.rows } : {}) })), areaMixes = [...heldMixes(doc).filter((m) => !moved.some((p) => pointInPolygon(m.at, p))), ...(Object.keys(parts100).length ? mine : [])];
  const patch = { ...t.patch, areaMixes };
  // The land with the fixed blocks beside it, as the plan has them: a lane is routed by what stands next to it.
  const beside = (pr?.reserved ?? []).filter((x) => touches(x.polygon)), scope = union([...moved, ...beside.map((x) => x.polygon)]);
  const blocks = r.request.blocks.filter((b) => b.program === 'lot_fabric').flatMap((b) => (land.some((p) => inside(p, [b.polygon]) > SAME) ? intersection([b.polygon], scope).filter((p) => land.some((q) => inside(q, [p]) > SAME)).map((polygon) => ({ ...b, polygon })) : []));
  const fabric = unclaimed(sub, t.made, computeFabric({ ...r.request, areaMixes, blocks, ...(pr ? { principles: { ...pr, ...(pr.reserved ? { reserved: beside } : {}) } } : {}) }));
  const now = figures(doc, sub.fabric, sub.roads, land, gap, most), then = figures({ ...doc, ...t.patch }, fabric, r.roads, land, gap, most, t.made ? [t.made] : []), m = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m\u00b2`;
  const whole = typeof piece === 'number' ? area : Math.max(LEAST, unused(now)), better = typeof piece === 'string' && then.poor + then.relief < now.poor + now.relief && unused(then) <= unused(now) + LEAST;
  const why = typeof piece === 'number' && now.gap - then.gap < GAIN * area ? `${m(then.gap)} of this piece's ${m(now.gap)} would still have no use.` : !better && unused(now) - unused(then) < GAIN * whole ? `Of the whole block, ${m(then.undecided)} would be undecided and ${m(then.deep)} past the depth of a lot, where ${m(now.undecided)} and ${m(now.deep)} are now.`
    : t.made && then.developmentHomes < USED * then.developmentUsual ? then.developmentHomes ? `The layout of the development block fits ${then.developmentHomes} homes where land this size usually takes about ${then.developmentUsual}, so much of it would be left over under another name.` : 'No layout of homes was found for a development block of this shape.'
    : hollow(now, then) ? `It adds ${then.lots - now.lots} lots, and ${worse({ now, then })} more than now are short of a rule or have no house plan that fits.` : null;
  if (why) return { title: t.title, why };
  const kinds = (lots: readonly { typology: string }[]) => { const by = new Map<string, number>(); for (const l of lots) by.set(l.typology, (by.get(l.typology) ?? 0) + 1); return [...by].map(([typology, n]) => ({ typology, lots: n })).sort((a, b) => b.lots - a.lots); };
  return { kind: t.kind, title: t.title, change: t.change, now, then, patch, over: totalArea(land), was: kinds(here), mix: kinds(fabric.lots), land, laid: { lots: fabric.lots, remnants: fabric.remnants, lanes: fabric.lanes, walkways: fabric.walkways },
    show: [...(t.line.length ? difference(intersection(r.roads.row, land), sub.roads.row).filter((p) => polygonArea(p) > SAME).map((p) => ({ label: 'New street', ring: p.outer })) : []), ...(fabric.placed ?? []).filter((b) => b.id === t.made).flatMap((b) => [{ label: `${b.label}: ${drawn(b)} homes`, ring: b.polygon.outer }, ...(b.town?.rows ?? []).map((x) => ({ label: '', ring: x.polygon.outer }))]), ...fabric.lots.map((l) => ({ label: '', ring: l.polygon.outer })), ...[...fabric.lanes, ...fabric.walkways].flatMap((x) => x.polygon.map((p) => ({ label: 'centreline' in x && 'zone' in x ? 'Lane' : 'Walkway', ring: p.outer }))), ...fabric.remnants.filter(undecided).filter((x) => polygonArea(x.polygon) > SEEN).map((x) => ({ label: 'Undecided', ring: x.polygon.outer }))] };
}

export interface Accepted { patch: Partial<Doc>; roads: RoadResult; fabric: FabricResult }
/** Square metres an accepted plan may differ by in all, for each piece in it: coordinate rounding, not land. */
const ROUND = 0.05;
/**
 * The plan with an arrangement taken up (SPEC 26.6): what was looked at, inside the land it was laid out on, and everything
 * else as it stands. No lot is cut again. What depends on the lots (totals, blocks, traffic, planting) is worked out from them.
 * Null where the two do not make up the whole of the land between them: the plan is then laid out again, and says so.
 */
export function acceptLocal(doc: Doc, sub: Sub, o: Pick<LocalOption, 'patch' | 'land' | 'laid'>): Accepted | null {
  const next = { ...doc, ...o.patch }, { roads, request, zones } = layoutRequest(next, !!o.patch.streets), here = (p: Polygon) => inside(p, o.land) > polygonArea(p) / 2, hereAll = (ps: readonly Polygon[]) => ps.reduce((n, p) => n + inside(p, o.land), 0) > ps.reduce((n, p) => n + polygonArea(p), 0) / 2;
  let n = Math.max(0, ...sub.fabric.lots.map((l) => l.number));
  const kept = sub.fabric.lots.filter((l) => !here(l.polygon)), free = sub.fabric.lots.filter((l) => here(l.polygon)).map((l) => l.number).sort((a, b) => a - b), renamed = new Map<string, string>();
  // Lots elsewhere keep their numbers; the new ones take those set free, then the next.
  const added = o.laid.lots.filter((l) => here(l.polygon)).map((l) => { const number = free.shift() ?? ++n, id = `L${number}`; renamed.set(l.id, id); return { ...l, number, id, violations: l.violations.map((v) => ({ ...v, geometryRef: v.geometryRef === l.id ? id : v.geometryRef })) }; });
  // A block that is the same before and after is kept whole, once, wherever the edge of the land runs. One that differs, and lies
  // partly on this land and partly beyond it, is parted there: each side keeps its own part.
  const apart = (p: Polygon, q: Polygon) => totalArea(difference([p], [q])) + totalArea(difference([q], [p])), stays = sub.fabric.remnants.filter((r) => !undecided(r) && o.laid.remnants.some((x) => x.use === r.use && boundsOverlap(x.polygon, r.polygon) && apart(x.polygon, r.polygon) < SAME)).map((r) => r.polygon);
  const parted = (all: FabricResult['remnants'], own: boolean) => all.flatMap((r) => {
    if (!undecided(r) && stays.some((p) => boundsOverlap(p, r.polygon) && apart(p, r.polygon) < SAME)) return own ? [] : [r];
    const size = polygonArea(r.polygon), part = inside(r.polygon, o.land); return part < SAME || size - part < SAME ? (part > size / 2 === own ? [r] : []) : (own ? intersection([r.polygon], o.land) : difference([r.polygon], o.land)).map((polygon) => ({ ...r, polygon }));
  });
  const as = {
    lots: [...kept, ...added].sort((a, b) => a.number - b.number), remnants: [...parted(sub.fabric.remnants, false), ...parted(o.laid.remnants, true)],
    lanes: [...sub.fabric.lanes.filter((l) => !hereAll(l.polygon)), ...o.laid.lanes.filter((l) => hereAll(l.polygon))].map((l, i) => ({ ...l, id: `LN${i + 1}` })), walkways: [...sub.fabric.walkways.filter((x) => !hereAll(x.polygon)), ...o.laid.walkways.filter((x) => hereAll(x.polygon))], openSpace: sub.fabric.openSpace,
  };
  const pieces = [...as.lots.map((l) => l.polygon), ...as.remnants.map((r) => r.polygon), ...as.lanes.flatMap((l) => l.polygon), ...as.walkways.flatMap((x) => x.polygon), ...as.openSpace];
  const all = request.blocks.filter((b) => b.program === 'lot_fabric').reduce((x, b) => x + polygonArea(b.polygon), 0), have = pieces.reduce((x, p) => x + polygonArea(p), 0);
  if (Math.abs(all - have) > ROUND * pieces.length) return null;
  return { patch: { ...o.patch, zones }, roads, fabric: computeFabric({ ...request, as }) };
}

/** Land of the block with no use, in a lot or out of one (m2). */
export const unused = (f: LocalFigures): number => f.undecided + f.deep;
/** Whether an arrangement gives the whole block a use, but for a hand's breadth. */
export const complete = (o: Pick<LocalOption, 'then' | 'over'>): boolean => unused(o.then) <= Math.max(LEAST, WHOLE * o.over);
/** More lots than now short of a rule, or that no house plan fits. */
export const worse = (o: Pick<LocalOption, 'now' | 'then'>): number => Math.max(0, o.then.relief - o.now.relief) + Math.max(0, o.then.poor - o.now.poor);
/** Land filled with lots that do not work: at least two more with a fault, and as many as the lots gained. */
export const hollow = (now: LocalFigures, then: LocalFigures): boolean => { const bad = worse({ now, then }); return bad > 1 && bad >= then.lots - now.lots; };
/** How much an arrangement changes: the lots alone, then the form of housing, then new streets, then a street drawn for one fixed block. */
const REACH: Record<LocalKind, number> = { lanes: 0, homes: 0, development: 1, rows: 2, middle: 2, side: 3, court: 3, edge: 3 };
/** One that takes out every lot changes what the block is for, so it comes after those that keep some. */
const step = (o: LocalOption): number => (o.now.lots && !o.then.lots ? 4 : REACH[o.kind]);
/** Arrangements that leave no more lots short of a rule first, then those that use the whole block, then the least change, the least land without a use and the least new street. Homes are shown, and decide nothing. */
export const inOrder = (o: readonly LocalOption[]): LocalOption[] => [...o].sort((a, b) => Number(worse(a) > 0) - Number(worse(b) > 0) || Number(complete(b)) - Number(complete(a)) || (complete(a) ? step(a) - step(b) || unused(a.then) - unused(b.then) || a.then.street - b.then.street : unused(a.then) - unused(b.then) || a.then.street - b.then.street));
