import { frameFor, proposedIn } from './framed.ts';
import { otherEnd, type SiteFrame } from '../geometry/siteFrame.ts';
import { streetLabel } from './streetFaults.ts';
import { streetGrade, type StreetGround } from '../principles/streetGrade.ts';
import { edgeOpenings, type EdgeChoice } from '../principles/siteEdges.ts';
import { LAND_EDGE, edgeMix, landEdges, landEdgeUses, layBeside, pathBeside, streetBeside, type LandEdge, type LaidStreet } from '../principles/landEdges.ts';
import { proposeGrid } from '../principles/streets.ts';
import { solverAccess, openingsOf, refusedInUse } from './access.ts';
import { alongLine, distToLine, proposeCrescents, servedShare, type ClassSpec } from '../principles/curvilinear.ts';
import { proposeStreetLayout, type StreetLayout } from '../principles/hierarchy.ts';
import { openHairpins } from '../principles/hairpins.ts';
import { badMeetings } from '../principles/streetMeetings.ts';
import { overGrade } from '../principles/streetGrade.ts';
import { generateRoads, type Centreline } from '../generators/roads/index.ts';
import { KEPT, keptAreas, layoutAroundKept, shortEnds, type KeptLayout, type KeptStreet } from '../principles/keptStreets.ts';
import { DEFAULT_OPEN_SPACE_PARAMS, designLotDepth } from '../generators/lots/index.ts';
import { constraintInputs } from '../survey/checks.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { requireSound } from '../geometry/outline.ts';
import { lineLength } from '../geometry/index.ts';
import { resolve, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { HOUSE_STYLES, LAYOUT_DEFAULTS, type HouseStyle, type PatternPreset } from '../principles/presets.ts';
import { newId } from '../core/zones.ts';
import { bufferLine, centroid, difference, intersection, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt } from '../geometry/index.ts';
import { rowWidth, streetWidth } from './streetWidths.ts';
import { asMarked, carryPreferred, holdConflicts, holdPreferred, plotAdded } from './decisions.ts';
import { exactly, movable } from './decisionMarks.ts';
import type { NeighbourhoodFrame } from '../principles/sharedGrid.ts';
import { DEFAULTS, fixedDepth, reaches } from './defaults.ts';
import { insertLanes, laneLimit, STREET_LOT } from '../principles/lanes.ts';
import { readWants, ROUND, roundOf, type WantRead } from '../principles/programme.ts';
import { LANE_CLASSES } from './rulesets.ts';
import { neighbourhoodAsks, neighbourhoodBrief, streetLoad, volumeLimit, VOLUMES } from './neighbourhood.ts';
import { housesLines } from './siteSides.ts';
import { likelyOutlet } from './surroundings.ts';
import { neighbourhoodRule } from '../principles/centres.ts';
import { FIT, layoutFittingBlocks, takingIn, type FittedLayout } from '../principles/fitBlocks.ts';
import { withoutHoles } from './drawnBlocks.ts';
import { BLOCK_LABELS, keepParking, plannedFrom, shopSupport, type BriefItem, type PlannedBlock } from './brief.ts';
import { PPU_CATEGORY } from './yieldRun.ts';
import { personsPerUnit, torontoPpuRules } from '../yield/index.ts';
import { STREET_DEFAULTS } from '../principles/streetSection.ts';
import { blocksBetween, OPEN_USES, type StreetedSite, type StreetLayoutInput } from '../principles/hierarchy.ts';
import { rangeOf, type BlockAsk, type PlacedBlock } from '../principles/blocks.ts';
import { streetNames } from '../principles/planNames.ts';
import { clearOfBlocks, landWithoutUse, reconcile, RECONCILE, type FitStreet } from '../principles/reconcile.ts';
import type { Doc, LotMix, Principles, ReservedOpenSpace, Street } from './docmodel.ts';

/**
 * What applying a pattern preset changes, as one patch (so one undo step):
 * the mix shares, the frontage choice, block length, walkway width, open
 * space share, TOD settings and the grid spacing. Typologies the preset does
 * not name get a share of 0. 'minimum' frontage clears each target so lots
 * are cut at the by-law minimum; 'design' leaves the user's targets alone.
 */
export function applyPattern(doc: Pick<Doc, 'lotMix' | 'principles'>, p: PatternPreset): Pick<Doc, 'lotMix' | 'principles'> {
  const mix: LotMix = {
    ...doc.lotMix,
    typologies: doc.lotMix.typologies.map((t) => {
      const next = { ...t, share: p.mix[t.id] ?? 0 };
      if (p.frontage === 'minimum') delete next.targetFrontage;
      return next;
    }),
  };
  const pr = doc.principles;
  const principles: Principles = {
    ...pr,
    pattern: p.id,
    grid: { spacingX: p.streets.spacing[0], spacingY: p.streets.spacing[1], angle: p.streets.angle ?? 0 },
    midblock: { on: true, maxBlockLength: p.maxBlockLength, walkwayWidth: p.walkwayWidth },
    cluster: { on: p.openSpaceShare !== undefined, share: p.openSpaceShare ?? pr.cluster.share },
    tod: p.tod
      ? { ...pr.tod, on: true, coreDistance: p.tod.coreDistance, edgeDistance: p.tod.edgeDistance, apartmentDistance: p.tod.apartmentDistance ?? null, coreMix: { ...p.tod.coreMix }, edgeMix: { ...p.tod.edgeMix } }
      : { ...pr.tod, on: false },
    metrics: { walkshedRadii: [...p.metrics.walkshedRadii], parkRadius: p.metrics.parkRadius },
  };
  return { lotMix: mix, principles };
}

/** What a house style changes: lot widths and depths, the mix where it has one, rear lanes and the street style. Yards stay the by-law's. */
export function applyHouseStyle(doc: Pick<Doc, 'lotMix' | 'principles'>, s: HouseStyle): Pick<Doc, 'lotMix' | 'principles'> {
  const pr = doc.principles;
  return {
    lotMix: {
      ...doc.lotMix,
      typologies: doc.lotMix.typologies.map((t) => {
        const { targetFrontage: _f, targetDepth: _d, ...rest } = t, f = s.frontage[t.id], d = s.depth[t.id];
        return { ...rest, ...(s.mix ? { share: s.mix[t.id] ?? 0 } : {}), ...(f ? { targetFrontage: f } : {}), ...(d ? { targetDepth: d } : {}) };
      }),
    },
    principles: { ...pr, lanes: { ...pr.lanes, on: s.lanes }, ...(s.streets ? { layout: { ...pr.layout, style: s.streets } } : {}) },
  };
}

/** The house style a project's lots follow now, if any. */
export const houseStyleOf = (doc: Pick<Doc, 'lotMix' | 'principles'>): string | null =>
  HOUSE_STYLES.find((s) => s.lanes === doc.principles.lanes.on && doc.lotMix.typologies.filter((t) => t.id in s.depth).length > 0
    && doc.lotMix.typologies.every((t) => t.targetFrontage === s.frontage[t.id] && t.targetDepth === s.depth[t.id]))?.id ?? null;

/** A grid proposal as editable streets, with fresh ids so it can be added to existing streets. */
export function gridStreets(boundary: readonly Pt[], g: Principles['grid'], roadClass: string): Street[] {
  requireSound(boundary);
  if (boundary.length < 3) return [];
  return proposeGrid({ site: polygon([...boundary]), spacing: [g.spacingX, g.spacingY], angle: g.angle, roadClass })
    .map((c) => ({ id: newId('s'), points: c.points, roadClass: c.roadClass }));
}

/** Immutable section patch for the principles panel. */
export function patchPrinciples<K extends Exclude<keyof Principles, 'pattern' | 'planting' | 'services'>>(p: Principles, section: K, patch: Partial<Principles[K]>): Principles {
  return { ...p, [section]: { ...p[section], ...patch } };
}

/** Local streets that link others, by the names the standards give them. */
const LINK_CLASSES = ['intermediate-local', 'major-local'];
const pickClass = (names: readonly string[], classes: readonly string[]) => names.find((n) => classes.includes(n)) ?? classes[0] ?? '';

/** Outside radius of the street line at a right-angle bend: the town's, or the design default. */
const bendRadius = (rules: LoadedRuleset, roadClass: string) => (rules.rules.has('street.bend.radius.outside') ? resolveIfApplicable(rules, 'street.bend.radius.outside', { roadClass })?.value : undefined) ?? resolve(STREET_DEFAULTS, 'design.street.bend.outside').value;

/** The sharpest angle streets may meet at: the municipality's, or the default where none is loaded. */
export const junctionAngle = (rules: LoadedRuleset) => (rules.rules.has('road.intersection.angle.min') ? resolveIfApplicable(rules, 'road.intersection.angle.min', {})?.value : undefined) ?? resolve(STREET_DEFAULTS, 'design.street.intersection.angle').value;

export { rowWidth };

/**
 * The grid style's block length from the typology: the setting rounded to a whole number of lots
 * of the mix's mean target frontage, plus the cross street (SPEC 6.1). The setting as is where no
 * typology has a target frontage.
 */
export function gridBlockLength(setting: number, typologies: LotMix['typologies'], crossWidth: number): number {
  const active = typologies.filter((t) => t.share > 0 && typeof t.targetFrontage === 'number' && t.targetFrontage > 0);
  if (!active.length) return setting;
  const total = active.reduce((s, t) => s + t.share, 0);
  const f = active.reduce((s, t) => s + t.targetFrontage! * t.share, 0) / total;
  const n = Math.max(2, Math.round((setting - crossWidth) / f));
  return n * f + crossWidth;
}

/** Land no street may enter, in any style: the survey's respected limit-line areas and the open space the person drew. Easements, widenings and kept through-ways may be crossed (SPEC 21.13). */
export const noStreetLand = (doc: Partial<Pick<Doc, 'openSpace' | 'survey'>>): Polygon[] => [
  ...(doc.openSpace ?? []).filter((o) => o.source === 'user' && o.use !== 'park').map((o) => polygon([...o.ring])),
  ...constraintInputs(doc.survey).noStreets,
];

/** Land whose edges can have a street or a path beside them (SPEC 6.17): natural land kept open, parks the person drew, and parks fixed in place. */
export const edgedLand = (doc: { openSpace?: readonly ReservedOpenSpace[]; planned?: readonly PlannedBlock[] }): Polygon[] => [
  ...(doc.openSpace ?? []).filter((o) => o.source === 'user' && o.use !== 'landscape').map((o) => polygon([...o.ring])),
  ...(doc.planned ?? []).filter((b) => b.use === 'park' && b.keep && !movable(b)).map((b) => polygon([...b.ring])),
];
type EdgeDoc = Partial<Pick<Doc, 'openSpace' | 'planned' | 'landEdges' | 'principles'>> & Pick<Doc, 'boundary'>;
/** The paths chosen beside it, as wide as the walkways between blocks. */
export function edgePaths(doc: EdgeDoc): { id: string; line: Pt[]; polygon: Polygon[] }[] {
  const land = doc.landEdges?.length ? edgedLand(doc) : [], edges = landEdges(doc.boundary, land), uses = landEdgeUses(edges, doc.landEdges);
  return edges.flatMap((e, i) => { const p = uses[i] === 'path' ? pathBeside(doc.boundary, land, e, doc.principles?.midblock?.walkwayWidth ?? DEFAULTS.principles.midblock.walkwayWidth) : null; return p?.line.length ? [{ id: `edge-path-${i + 1}`, ...p }] : []; });
}

const missedNote = (missed: readonly BlockAsk[]) => {
  if (!missed.length) return [];
  const by = new Map<string, number>();
  for (const m of missed) by.set(BLOCK_LABELS[m.use], (by.get(BLOCK_LABELS[m.use]) ?? 0) + 1);
  return [`No room for ${[...by].map(([k, n]) => (n > 1 ? `${k} (${n})` : k)).join(', ')}: make ${missed.length > 1 ? 'them' : 'it'} smaller, or try another street layout.`];
};

/** Land this near a street line is not read as house lots where the open land stops short of it (m); the gap to the houses makes it up. */
const STREET_CLEAR = 1;

const siteArea = (doc: ProposeDoc) => polygonArea(polygon([...doc.boundary]));

/** Shop floor the homes the site may hold would surely support, before any are laid out: the lower method, at the likely density of the Quick yield form. */
function supportHere(doc: ProposeDoc): number | undefined {
  const density = doc.yield?.quick.density.likely;
  if (!density) return undefined;
  const homes = (siteArea(doc) / 10_000) * density + (doc.nearbyHomes ?? 0);
  return shopSupport(homes, homes * (personsPerUnit({ kind: 'ruleset', rules: torontoPpuRules() }, PPU_CATEGORY.detached!)?.value ?? 0)).low;
}

/** What the choices for the sides of the site leave for the person to settle (SPEC 6.13). */
function edgeNotes(doc: ProposeDoc, used: readonly EdgeChoice[], streets: readonly Street[], grid: boolean): string[] {
  const chosen = doc.edges ?? [], out: string[] = [];
  if (used.length < chosen.length) out.push('Homes can face a road outside the site only where a rear lane brings their cars in. Rear lanes are off, so homes back onto that side. Turn on rear lanes, then draw the streets again.');
  if (used.length && !grid) out.push('The choices for the sides of the site are not in this layout. They need the Grid layout and a main street you have fixed in each neighbourhood.');
  if (!used.length || !grid) return out;
  const open = edgeOpenings(doc.boundary, used, streets, doc.accessPoints ?? []), at = [...new Set(open.map((o) => o.street))].map((id) => streetLabel(streets, id));
  if (open.length) out.push(`Needs a decision: ${open.length === 1 ? '1 street meets' : `${open.length} streets meet`} the road outside where homes face it (${at.join(', ')}), with no access point confirmed there. Each needs the road authority’s approval. If it refuses, choose a street beside that edge.`);
  return out;
}

/** The brief's blocks on the streets as they stand (none is moved): the blocks placed, and notes on what found no room. */
export function blocksOnStreets(own: ProposeDoc, rules: LoadedRuleset, only?: string): { planned: PlannedBlock[]; notes: string[] } {
  const { doc } = holdPreferred(own, (s) => streetWidth(rules, s) ?? 0, []), r = placeBlocks(doc, rules, only);
  return { planned: asMarked(r.planned, own.planned ?? []), notes: r.notes };
}

function placeBlocks(doc: ProposeDoc, rules: LoadedRuleset, only?: string): { planned: PlannedBlock[]; notes: string[] } {
  const asks = neighbourhoodAsks(doc, doc.brief ?? [], supportHere(doc)).filter((a) => !only || a.item === only), site = polygon([...doc.boundary]);
  const kept = (doc.planned ?? []).filter((p) => p.keep || (only && p.item !== only));
  // The main street is the widest class, whatever width one street has been given.
  const widths = doc.streets.map((s) => streetWidth(rules, s) ?? 0), classed = doc.streets.map((s) => rowWidth(rules, s.roadClass) ?? 0), wide = Math.max(...classed);
  // Some road standards have no turning circle, and then no street here has one either.
  const bulb = rules.rules.has('road.culdesac.radius.streetline') ? resolveIfApplicable(rules, 'road.culdesac.radius.streetline', { roadClass: doc.streets[0]?.roadClass ?? '' })?.value ?? 0 : 0;
  const reserved = (doc.openSpace ?? []).map((o) => ({ p: polygon([...o.ring]), use: o.use }));
  // In the cluster style the shops and other built blocks stay a group of their own, clear of the houses, and parks keep to
  // the open land. A block the person moves goes where they put it.
  const open = reserved.filter((o) => o.use === 'conservation').map((o) => o.p), style = doc.principles?.layout;
  const houses = !only && open.length && style?.style === 'cluster' ? difference([site], [...open, ...reserved.map((o) => o.p), ...doc.streets.flatMap((s, i) => bufferLine(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), widths[i]! / 2 + STREET_CLEAR))]) : [];
  const street = (taken: readonly Polygon[]): StreetedSite => ({
    site, bulbRadius: bulb, lotDepth: designLotDepth(doc.lotMix?.typologies ?? [], DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity),
    streets: doc.streets.map((s, i) => ({ points: s.points, corner: s.corner ?? DEFAULTS.cornerRadius, width: widths[i]!, main: classed[i] === wide, court: !!s.culDeSac })),
    ...lowGround(doc), houses: housesLines(doc),
    accessPoints: solverAccess(doc.accessPoints ?? [], doc.boundary), taken: [...reserved.filter((o) => o.use !== 'conservation').map((o) => o.p), ...kept.map((k) => polygon([...k.ring])), ...constraintInputs(doc.survey).holes, ...taken], parks: reserved.filter((o) => o.use === 'park').map((o) => o.p),
  });
  const isOpen = (a: BlockAsk) => OPEN_USES.includes(a.use), gap = style?.cluster.groupGap ?? 0;
  /** The built blocks as one group, clear of the houses: round where they are now, else round the first way in that has room for all of them. */
  const group = () => {
    const at = street(offset(houses, gap + STREET_CLEAR)), own = asks.filter((a) => !isOpen(a)), now = (doc.planned ?? []).filter((p) => !OPEN_USES.includes(p.use)).flatMap((p) => p.ring);
    const mean = now.length ? [{ x: now.reduce((s, q) => s + q.x, 0) / now.length, y: now.reduce((s, q) => s + q.y, 0) / now.length }] : [];
    let best: ReturnType<typeof blocksBetween> | null = null;
    for (const centre of [...mean, undefined, ...(at.accessPoints ?? []).map((a) => a.at)]) {
      const r = blocksBetween(at, own, centre);
      if (!best || r.missed.length < best.missed.length) best = r;
      if (!best.missed.length) break;
    }
    return best!;
  };
  const one = houses.length ? group() : blocksBetween(street([]), asks);
  const two = houses.length ? blocksBetween(street([...houses, ...one.placed.map((b) => b.polygon)]), asks.filter(isOpen)) : { placed: [], missed: [] };
  const r = { placed: [...one.placed, ...two.placed], missed: [...one.missed, ...two.missed] };
  const again = carryPreferred(doc.planned ?? [], keepParking(doc.planned ?? [], [...kept, ...plannedFrom(r.placed, () => newId('p'))]));
  return { planned: again.planned, notes: [...missedNote(r.missed), ...again.notes] };
}

/** Where ponds go: low ground where there is a survey, else toward the stream the site most likely drains to. */
const lowGround = (doc: ProposeDoc): { low?: readonly Pt[] } => {
  const outlet = doc.levels ? null : likelyOutlet(doc.boundary, doc.surroundings);
  return doc.levels?.low ? { low: doc.levels.low } : outlet ? { low: [outlet.at] } : {};
};

/** Search settings for reaching land the first streets leave out (SPEC 6.19). None is a planning standard. */
export const REACH = {
  /** The least land out of reach in one piece that is worth streets of its own, in blocks of two rows of lots and a street, each a block long and deep. */
  least: 1,
  /** Land is one piece without its necks narrower than this share of a lot depth. */
  neck: 0.5,
  /** Times the land still out of reach is looked at again, each from the streets added before. */
  rounds: 3,
} as const;

/** Developable land no street reaches, in coherent pieces: the necks and slivers between them are left out. */
function outOfReach(lines: readonly Centreline[], input: StreetLayoutInput, taken: readonly Polygon[]): Polygon[] {
  const d = input.lotDepth, neck = (REACH.neck * d) / 2;
  return difference([input.site], [...taken]).flatMap((p) => servedShare({ site: p, lotDepth: d, bulbRadius: input.bulbRadius, local: input.local, collector: input.collector }, lines.map((l) => ({ ...l, points: [...l.points] }))).unserved).flatMap((p) => offset(offset([p], -neck), neck));
}

/**
 * The first layout with streets added where it leaves developable land out of reach in one piece, such as land beyond a
 * park, a placed block, land kept open or the far side of a main street. The first streets stay as they are. Each area
 * between them that holds such land is laid out again from the streets that bound it, on every side that has room for a
 * way in, the way land between kept streets is (layoutAroundKept). Nothing asks for a street along the edge of the land
 * in between. The addition is kept only where it reaches more land, no more streets meet badly and no added street is
 * steeper than its grade limit; otherwise the first layout stands.
 */
function reachTheRest<T extends StreetLayout>(first: T, input: StreetLayoutInput, o: { shut: readonly Polygon[]; widthOf: (roadClass: string) => number; between: number }): T {
  if (!first.centrelines.length) return first;
  const d = input.lotDepth, block = (2 * d + input.local.width) ** 2, blocks = (first.blocks ?? []).map((b) => b.polygon), taken = [...o.shut, ...blocks];
  const before = outOfReach(first.centrelines, input, taken), left = (ps: readonly Polygon[]) => ps.filter((p) => polygonArea(p) >= REACH.least * block);
  if (!left(before).length) return first;
  const kept = first.centrelines.map((c, i) => ({ ...c, id: `F${i}`, width: o.widthOf(c.roadClass) }));
  const { blocks: _asked, ...rest } = input;
  const more = layoutAroundKept({ ...rest, ...(first.missed?.length ? { blocks: first.missed } : {}) }, { streets: kept, blocks, between: o.between });
  if (!more.centrelines.length) return first;
  const all = [...first.centrelines, ...more.centrelines], after = outOfReach(all, input, [...taken, ...(more.blocks ?? []).map((b) => b.polygon)]);
  const meet = (lines: readonly Centreline[]) => badMeetings(lines.map((c, i) => ({ id: String(i), points: c.points, shape: filletPolyline([...c.points], c.corner ?? 0), width: o.widthOf(c.roadClass) })), input.minAngle).length;
  if (totalArea(after) > totalArea(before) - block || meet(all) > meet(first.centrelines)) return first;
  // Land may be out of reach because the ground is too steep for a street: no street is added past its grade limit.
  if (overGrade(more.centrelines.map((c) => ({ shape: filletPolyline([...c.points], c.corner ?? 0), line: c })), input.ground) > 0) return first;
  const ha = (ps: readonly Polygon[]) => (totalArea(ps) / 10_000).toFixed(1);
  return { ...first, centrelines: all, blocks: [...(first.blocks ?? []), ...(more.blocks ?? [])], ...(first.missed ? { missed: more.missed ?? [] } : {}), openSpace: [...first.openSpace, ...more.openSpace.slice(first.openSpace.length)],
    notes: [...first.notes.filter((n) => !/^No room for /.test(n) || !(more.blocks ?? []).length), `The first streets left ${ha(before)} ha of developable land out of reach. Streets were added from the streets that face it, and ${ha(after)} ha is still out of reach.`, ...more.notes.filter((n) => /laid out as a grid|no way in|^No room for /.test(n))] };
}

/**
 * The layout with its own streets and blocks fitted to one another (SPEC 6.23): the last step, after every way of laying
 * streets out, so all of them share it.
 */
function fittedTogether<T extends StreetLayout & { blocks?: PlacedBlock[] }>(r: T, input: StreetLayoutInput, o: { fixed: readonly LaidStreet[]; fixedBlocks: readonly Polygon[]; shut: readonly Polygon[]; widthOf: (roadClass: string) => number; asks: readonly BlockAsk[]; pinned: readonly Pt[]; pinAll: boolean; sides: readonly LandEdge[] }): T {
  if (!r.centrelines.length) return r;
  const placed = r.blocks ?? [], own = r.centrelines.map((c, i) => ({ ...c, id: `S${i}`, width: o.widthOf(c.roadClass) }));
  const got = reconcile({
    site: input.site, shut: o.shut, lotDepth: input.lotDepth, maxLotDepth: input.maxLotDepth ?? input.lotDepth, pinned: o.pinned, pinAll: o.pinAll,
    streets: [...o.fixed.map((s, i) => ({ id: `F${i}`, points: s.points, roadClass: s.roadClass, corner: s.corner ?? 0, width: s.width ?? o.widthOf(s.roadClass), fixed: true })), ...own.map((c) => (c.futureConnection ? { ...c, fixed: true } : c))],
    blocks: [...o.fixedBlocks.map((polygon) => ({ polygon, fixed: true, least: 0, most: Infinity })), ...placed.map((b) => { const ask = o.asks.find((a) => a.item === b.item), area = polygonArea(b.polygon), range = ask ? rangeOf(ask) : { least: area, most: area }; return { polygon: b.polygon, least: Math.min(area, range.least), most: Math.max(area, range.most) }; })],
    between: neighbourhoodRule('block.max').value, minAngle: input.minAngle ?? 0, local: input.local,
    // Streets are held to their grade, and to each side of kept land the person asked for a street along.
    held: (streets) => [
      ...(input.ground ? [overGrade(streets.filter((s) => !s.fixed).map((s) => ({ shape: filletPolyline([...s.points], s.corner ?? 0), line: s })), input.ground)] : []),
      ...(o.sides.length ? ((row) => o.sides.map((e) => 1 - edgeMix(e, row, [], []).street))(streets.flatMap((s) => bufferLine(filletPolyline([...s.points], s.corner ?? 0), s.width / 2))) : []),
    ],
  });
  if (!got.changes.length) return r;
  const from = new Map(own.map((c, i) => [c.id, r.centrelines[i]!]));
  const centrelines = got.streets.filter((s) => !/^F\d/.test(s.id)).map((s): Centreline => { const was = from.get(s.id) ?? from.get(s.id.replace(/b+$/, '')); return was ? { ...was, points: [...s.points] } : { id: s.id, points: [...s.points], roadClass: s.roadClass }; });
  const n = (kind: string) => got.changes.filter((c) => c.kind === kind).length, say = [[n('moved'), 'moved'], [n('removed'), 'left out'], [n('added'), 'added']].filter(([k]) => k).map(([k, t]) => `${k} ${t}`).join(', ');
  return { ...r, centrelines: centrelines.map((c, i) => ({ ...c, id: String(i + 1) })), ...(r.blocks ? { blocks: placed.map((b, i) => ({ ...b, polygon: got.blocks[o.fixedBlocks.length + i]!.polygon })) } : {}),
    notes: [...r.notes, `Plot adjusted stretches of its own streets (${say}) where the land beside them was too thin or too deep for lots.`] };
}

export type ProposeDoc = Pick<Doc, 'boundary' | 'streets' | 'maxLotDepth'> & Partial<Pick<Doc, 'accessPoints' | 'principles' | 'lotMix' | 'openSpace' | 'survey' | 'brief' | 'planned' | 'yield' | 'nearbyHomes' | 'nearbyShops' | 'centres' | 'besideHouses' | 'surroundings' | 'points' | 'frames' | 'edges' | 'landEdges' | 'frame'>> & {
  /** The existing ground, where there is a survey (siteGround.ts). */
  levels?: StreetGround;
  /** Another set of streets for the same land (planOptions.ts): rows this share of the usual depth, planned from another end of the site. */
  other?: { depth?: number; end?: { far?: boolean; over?: boolean } };
};

/**
 * The streets on the plan with one more beside an edge, joined to them at both ends (SPEC 6.17). Everything else stays:
 * fixed streets exactly, and the others but for one that ran short and now ends on it. Null where none can be joined.
 */
export function joinBeside(doc: ProposeDoc, edge: LandEdge, rules: LoadedRuleset, classes: readonly string[], p: PatternPreset): Street[] | null {
  const roadClass = p.curve ? pickClass(p.curve.roadClasses.local, classes) : '', width = rowWidth(rules, roadClass);
  if (width === null || !doc.streets.length) return null;
  const laid = (s: Street): LaidStreet => ({ points: s.points, roadClass: s.roadClass, corner: s.corner ?? DEFAULTS.cornerRadius, width: streetWidth(rules, s) ?? width, ...(s.culDeSac ? { culDeSac: true } : {}) });
  const free = doc.streets.filter((s) => !s.keep), bulb = rules.rules.has('road.culdesac.radius.streetline') ? resolveIfApplicable(rules, 'road.culdesac.radius.streetline', { roadClass })?.value ?? 0 : 0;
  const own = noStreetLand(doc), parks = edgedLand(doc);
  const got = streetBeside(edge, free.map(laid), {
    site: doc.boundary, shut: [...own, ...parks, ...edgePaths(doc).flatMap((x) => x.polygon)], blocks: (doc.planned ?? []).map((b) => polygon([...b.ring])), fixed: doc.streets.filter((s) => s.keep).map(laid),
    local: { roadClass, width }, widthOf: (cl) => rowWidth(rules, cl) ?? width, lotDepth: designLotDepth(doc.lotMix?.typologies ?? [], DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity), bulb,
    bend: bendRadius(rules, roadClass), junctionSpacing: (doc.principles?.layout ?? LAYOUT_DEFAULTS).junctionSpacing, minAngle: junctionAngle(rules),
  });
  if (!got) return null;
  const added = got[got.length - 1]!, moved = new Map(free.map((s, i) => [s.id, got[i]!]));
  return [
    ...doc.streets.map((s) => { const g = moved.get(s.id); if (!g || g.points === s.points) return s; const { culDeSac: _, ...rest } = s; return { ...rest, points: g.points, ...(g.culDeSac ? { culDeSac: true } : {}) }; }),
    { id: newId('s'), points: added.points, roadClass, ...(added.corner !== undefined ? { corner: added.corner } : {}), ...(added.bend ? { bend: true } : {}) },
  ];
}

/**
 * Street proposals for a pattern preset: the layout style setting's network (through streets,
 * crescents and courts; a grid; or a cluster: development nodes in conservation land) for 'curvilinear',
 * or crescents along an existing street ('crescent'). Widths and the turning circle radius come
 * from the ruleset; lot depth from the lot typology (designLotDepth); the rest are design defaults.
 * Returns streets with fresh ids, the open space the style reserves, and notes saying why none fit.
 * Streets and blocks the person keeps stay as they are and the rest is laid out round them (keptStreets.ts); `only`
 * lays out the one area between kept streets that the point is in, and leaves everything outside it alone.
 */
export function curvedStreets(own: ProposeDoc, p: PatternPreset, rules: LoadedRuleset, classes: readonly string[], parentId?: string, only?: Pt): Proposed {
  requireSound(own.boundary);
  const lay = (at: ProposeDoc, spot?: Pt): Proposed => {
    const asks = (at.planned ?? []).filter((b) => b.keep && b.round?.length);
    if (!asks.length || p.streets.kind === 'crescent') return laidStreets(at, p, rules, classes, parentId, spot);
    return forProgramme(at, asks, (doc) => laidStreets(doc, p, rules, classes, parentId, spot), rules, classes, pickClass(p.curve?.roadClasses.local ?? ['local'], classes));
  };
  // Streets added to a plan, or one area drawn again, keep the frame the rest of the plan was laid out in (SPEC 26.15).
  return proposedIn(own, only || p.streets.kind === 'crescent' ? own.frame ?? null : ownFrame(own), only, lay);
}

const ownFrame = (d: ProposeDoc): SiteFrame | null => { const f = frameFor(d); return f && d.other?.end ? otherEnd(f, d.boundary, d.other.end) : f; };

export interface Proposed { streets: Street[]; notes: string[]; openSpace: ReservedOpenSpace[]; planned: PlannedBlock[]; brief: BriefItem[]; frames?: NeighbourhoodFrame[]; /** The site's own frame it was laid out in: its lots are cut in the same one. */ frame?: SiteFrame }

/** What lies round each block, on streets with no lots cut yet: rear lanes are laid as the lots will have them. */
export function roundOnStreets(doc: ProposeDoc, streets: readonly Street[], planned: readonly PlannedBlock[], rules: LoadedRuleset, classes: readonly string[], of: readonly PlannedBlock[]): WantRead[][] {
  const d = designLotDepth(doc.lotMix?.typologies ?? [], DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity), ln = doc.principles?.lanes;
  const all = planned.map((b) => ({ polygon: polygon([...b.ring]), park: b.use === 'park' })), open = noStreetLand(doc);
  // The streets as the plan draws them, corners and all: a lane may fit by less than a corner is rounded.
  const roads = generateRoads({
    site: polygon([...doc.boundary]), rules, minBlockArea: DEFAULTS.minBlockArea, keepOut: [...open, ...planned.filter((b) => exactly(b)).map((b) => polygon([...b.ring]))],
    centrelines: streets.map((s) => ({ id: s.id, points: [...s.points], roadClass: s.roadClass, corner: s.corner ?? DEFAULTS.cornerRadius, ...(s.width ? { ownWidth: s.width } : {}) })),
  }), row = roads.row, land = difference(roads.blocks, [...open, ...all.map((b) => b.polygon)]);
  const width = rowWidth(rules, classes.find((x) => LANE_CLASSES.includes(x)) ?? '') ?? ln?.width ?? laneLimit('width');
  const lanes = ln?.on ? insertLanes({ ...(reaches(doc) ? { reach: true } : {}), ...(fixedDepth(doc) !== null ? { deepest: fixedDepth(doc)! } : {}), blocks: land, row, width, fixed: { land: all, streetDepth: STREET_LOT * d }, ...(ln.streetsOnly ? { streetsOnly: true } : {}) }).lanes : [];
  return of.map((b) => readWants(b.round ?? [], roundOf(polygon([...b.ring]), { row, land, most: laneLimit('lotDepth.max'), lanes: lanes.map((l) => ({ polygon: l.polygon, line: l.centreline })) })));
}

/**
 * Streets for a programme with wishes round some of its blocks (SPEC 25.1). The layout is made with the wishes and
 * without them, and on open land also with a street set along the block first. Each finished street plan is read, and
 * the one without the wishes stands unless another meets more of them in full, so a wish is never paid for and not had.
 */
function forProgramme(own: ProposeDoc, asks: readonly PlannedBlock[], lay: (doc: ProposeDoc) => Proposed, rules: LoadedRuleset, classes: readonly string[], local: string): Proposed {
  const plain: ProposeDoc = { ...own, planned: (own.planned ?? []).map((b): PlannedBlock => { const { round: _, ...rest } = b; return rest; }) };
  const back = (r: Proposed): Proposed => ({ ...r, planned: r.planned.map((b) => { const was = asks.find((a) => a.id === b.id); return was ? { ...b, round: was.round! } : b; }) });
  const read = (r: Proposed) => { const reads = r.streets.length ? roundOnStreets(own, r.streets, r.planned, rules, classes, r.planned.filter((b) => asks.some((a) => a.id === b.id))) : []; const all = reads.flat(); return { r, reads, met: all.filter((x) => x.met).length, share: all.reduce((s, x) => s + x.share, 0) }; };
  const gains = (a: ReturnType<typeof read>, b: ReturnType<typeof read>) => a.met > b.met, wanted = asks.reduce((s, b) => s + b.round!.length, 0);
  const base = read(back(lay(plain)));
  if (base.met === wanted || !base.r.streets.length) return base.r;
  let best = base, tried = 1;
  const next = read(lay(own));
  if (gains(next, best)) best = next;
  if (best.met < wanted && !own.streets.some((s) => s.keep)) for (const line of besideBlocks(own, asks, rowWidth(rules, local) ?? DEFAULTS.lotDepth / 2)) {
    tried++;
    const id = newId('s'), r = lay({ ...own, streets: [...own.streets, { id, points: line, roadClass: local, corner: 0, keep: true }] });
    // The street was set only to start from: it is Plot's own, and moves like any other.
    const free: Proposed = { ...r, streets: r.streets.map((s) => { if (s.id !== id) return s; const { keep: _, ...rest } = s; return rest; }), notes: r.notes.filter((n) => !/^Kept /.test(n)) }, x = read(free);
    if (r.streets.length > 1 && gains(x, best)) best = x;
    if (best.met === wanted) break;
  }
  const round = asks.length === 1 ? 'a block' : `${asks.length} blocks`;
  if (best === base) return { ...base.r, notes: [`Needs a decision: ${base.met} of ${wanted} things you want round ${round} can be met on this street plan. Plot also tried ${tried} street ${tried === 1 ? 'plan' : 'plans'} made to suit, and none met more. Move the block or the fixed streets beside it, or do without.`, ...base.r.notes] };
  return { ...best.r, notes: [`Streets were arranged for what you want round ${round}: ${best.met} of ${wanted} met on the street plan, where ${base.met} ${base.met === 1 ? 'was' : 'were'} without it.`, ...best.r.notes] };
}

/** Lines along each side of the blocks, half a street off, across the site to one row of lots from its edge. */
function besideBlocks(doc: ProposeDoc, asks: readonly PlannedBlock[], width: number): Pt[][] {
  const d = designLotDepth(doc.lotMix?.typologies ?? [], DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity), inner = difference(offset([polygon([...doc.boundary])], -(d + width / 2)), noStreetLand(doc));
  return asks.flatMap((b) => {
    const ring = b.ring, sides = ring.map((p, i) => ({ p, q: ring[(i + 1) % ring.length]! })).map((x) => ({ ...x, l: Math.hypot(x.q.x - x.p.x, x.q.y - x.p.y) })).sort((x, y) => y.l - x.l).slice(0, 4);
    return sides.flatMap(({ p, q, l }) => {
      const u = pt((q.x - p.x) / l, (q.y - p.y) / l), n = pt(u.y, -u.x), o = pt(p.x + n.x * (width / 2 + 0.01), p.y + n.y * (width / 2 + 0.01)), hits: number[] = [];
      for (const g of inner) for (const r of [g.outer, ...g.holes]) r.forEach((a, i) => { const e = r[(i + 1) % r.length]!, da = u.x * (a.y - o.y) - u.y * (a.x - o.x), db = u.x * (e.y - o.y) - u.y * (e.x - o.x); if ((da > 0) !== (db > 0)) { const s = da / (da - db); hits.push((a.x + (e.x - a.x) * s - o.x) * u.x + (a.y + (e.y - a.y) * s - o.y) * u.y); } });
      hits.sort((x, y) => x - y);
      for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i]! < l / 2 && hits[i + 1]! > l / 2) return hits[i + 1]! - hits[i]! > 2 * d ? [[pt(o.x + u.x * hits[i]!, o.y + u.y * hits[i]!), pt(o.x + u.x * hits[i + 1]!, o.y + u.y * hits[i + 1]!)]] : [];
      return [];
    });
  });
}

function laidStreets(
  own: ProposeDoc, p: PatternPreset, rules: LoadedRuleset, classes: readonly string[], parentId?: string, only?: Pt,
): Proposed {
  const c = p.curve, had = [...(own.brief ?? [])];
  if (!c || own.boundary.length < 3) return { streets: [], notes: ['Load a site first.'], openSpace: [], planned: [], brief: had };
  const collector: ClassSpec = { roadClass: pickClass(c.roadClasses.collector, classes), width: 0, minRadius: c.minRadius.collector };
  const local: ClassSpec = { roadClass: pickClass(c.roadClasses.local, classes), width: 0, minRadius: c.minRadius.local };
  const cw = rowWidth(rules, collector.roadClass), lw = rowWidth(rules, local.roadClass);
  if (cw === null || lw === null) return { streets: [], notes: ['The road standards have no right-of-way width for these road classes.'], openSpace: [], planned: [], brief: had };
  // A block fixed in part, but not in its place, is placed again like one Plot chose.
  const free: ProposeDoc = { ...own, planned: (own.planned ?? []).map((b): PlannedBlock => { if (!movable(b)) return b; const { keep: _, ...rest } = b; return rest; }) };
  const noBuild = noStreetLand(own), { doc, gone } = holdPreferred(free, (s) => streetWidth(rules, s) ?? lw, noBuild);
  collector.width = cw; local.width = lw;
  const link = LINK_CLASSES.map((roadClass): ClassSpec => ({ roadClass, width: rowWidth(rules, roadClass) ?? 0, minRadius: local.minRadius })).find((x) => classes.includes(x.roadClass) && x.width > lw && x.width < cw);
  const lotDepth = designLotDepth(doc.lotMix?.typologies ?? [], DEFAULTS.lotDepth, doc.maxLotDepth ?? Infinity) * (own.other?.depth ?? 1);
  const bulb = rules.rules.has('road.culdesac.radius.streetline') ? resolveIfApplicable(rules, 'road.culdesac.radius.streetline', { roadClass: local.roadClass }) : undefined;
  // The grid is spaced for its lanes (SPEC 7.5). The other styles keep their depth, and a lane goes where one fits.
  const ln = doc.principles?.lanes, lanes = ln?.on ? { width: rowWidth(rules, classes.find((x) => LANE_CLASSES.includes(x)) ?? '') ?? ln.width, lotDepth: laneLimit('lotDepth.target'), least: laneLimit('lotDepth.min'), most: laneLimit('lotDepth.max'), ...(ln.streetsOnly ? { streetsOnly: true } : {}) } : undefined;
  const site = polygon([...doc.boundary]);
  const toStreets = (cs: { points: Pt[]; roadClass: string; corner?: number; bend?: boolean; culDeSac?: boolean; futureConnection?: boolean }[]): Street[] =>
    cs.map((x) => ({ id: newId('s'), points: x.points, roadClass: x.roadClass, ...(x.corner !== undefined ? { corner: x.corner } : {}), ...(x.bend ? { bend: true } : {}), ...(x.culDeSac ? { culDeSac: true } : {}), ...(x.futureConnection ? { futureConnection: true } : {}) }));
  if (p.streets.kind === 'crescent') {
    const parent = doc.streets.find((s) => s.id === parentId) ?? [...doc.streets].sort((a, b) => lineLength(b.points) - lineLength(a.points))[0];
    if (!parent) return { streets: [], notes: ['Draw a street first; crescents loop off an existing street.'], openSpace: [], planned: [], brief: had };
    const pw = streetWidth(rules, parent) ?? cw;
    const smooth = filletPolyline(parent.points, parent.corner ?? DEFAULTS.cornerRadius);
    const r = proposeCrescents({ site, parent: smooth, parentWidth: pw, spacing: c.spacing, lotDepth, local, avoid: doc.streets.filter((s) => s.id !== parent.id).map((s) => s.points) });
    return { streets: toStreets(r.centrelines), notes: r.notes, openSpace: [], planned: doc.planned ?? [], brief: had };
  }
  // Only confirmed access points reach the solver (SPEC 4.4); suggestions are never stored in the project.
  const accessPoints = solverAccess(doc.accessPoints ?? [], doc.boundary);
  const layout = doc.principles?.layout ?? LAYOUT_DEFAULTS;
  const bulbRadius = bulb?.value ?? 0, spec = (s: Street): KeptStreet => ({ ...s, corner: s.corner ?? DEFAULTS.cornerRadius, width: streetWidth(rules, s) ?? lw });
  const still = (doc.planned ?? []).filter((b) => b.keep);
  const stay = doc.streets.filter((s) => s.keep);
  // Laying out one area: what lies outside it stays, kept by the person or not.
  const area = only && keptAreas(site, stay.map(spec), [], bulbRadius, lotDepth).find((a) => pointInPolygon(only, a));
  const outside = (q: Pt) => !!area && !pointInPolygon(q, area), midOf = (s: Street) => { const l = filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius); return alongLine(l, lineLength(l) / 2).at; };
  const others = doc.streets.filter((s) => !s.keep && outside(midOf(s))), otherBlocks = (doc.planned ?? []).filter((b) => !b.keep && outside(centroid(b.ring)));
  const kept = (doc.openSpace ?? []).filter((o) => o.source === 'user'), otherLand = (doc.openSpace ?? []).filter((o) => o.source !== 'user' && outside(centroid(o.ring)));
  const reserved = kept.filter((o) => o.use === 'park').map((o) => polygon([...o.ring]));
  // Natural features the cluster style keeps whole: the person's other open space and the survey's respected regions.
  const features = [...kept.filter((o) => o.use !== 'park').map((o) => polygon([...o.ring])), ...constraintInputs(doc.survey).holes];
  const again = (doc.planned ?? []).filter((b) => !still.includes(b) && !otherBlocks.includes(b));
  const brief = neighbourhoodBrief(doc, rules, () => newId('b')), asks = neighbourhoodAsks({ ...doc, planned: [...still, ...otherBlocks.map((b) => ({ ...b, keep: true })), ...again] }, brief, supportHere(doc)), load = streetLoad(doc, rules);
  const input: StreetLayoutInput = {
    site, collector, local, lotDepth, ...(lanes ? { lanes } : {}), spacing: c.spacing, courtLength: c.courtLength, bulbRadius, sway: c.sway,
    ...(accessPoints.length ? { accessPoints } : {}),
    ...(doc.maxLotDepth ? { maxLotDepth: doc.maxLotDepth } : {}),
    bendRadius: bendRadius(rules, local.roadClass),
    minAngle: junctionAngle(rules),
    style: layout.style, ...(layout.style === 'hierarchy' ? { lead: layout.lead } : {}), junctionSpacing: layout.junctionSpacing, slope: layout.slope, reserved,
    grid: { ...layout.grid, blockLength: gridBlockLength(layout.grid.blockLength, doc.lotMix?.typologies ?? [], local.width) },
    cluster: { ...layout.cluster },
    ...(features.length ? { features } : {}),
    ...(noBuild.length ? { noBuild } : {}),
    ...(asks.length ? { blocks: asks } : {}),
    ...(load ? { load: { ...load, ...(link ? { link: { roadClass: link.roadClass, from: neighbourhoodRule('street.link').value } } : {}) }, ...(link ? { link } : {}) } : {}),
    ...(doc.levels ? { ground: doc.levels } : {}), ...lowGround(doc),
    houses: housesLines(doc),
    conservationAccessWidth: DEFAULT_OPEN_SPACE_PARAMS.conservationAccessWidth,
  };
  const around = stay.length || still.length || only;
  // Homes can face a road outside only where a rear lane brings their cars in.
  const edges = (own.edges ?? []).filter((e) => e.use !== 'face' || lanes);
  const layAll = (given: StreetLayoutInput): KeptLayout & Partial<FittedLayout> => (around ? layoutFittingBlocks(given, { streets: stay.map(spec), blocks: still.map((b) => polygon([...b.ring])), between: neighbourhoodRule('block.max').value, slide: still.map(exactly), ...(edges.length ? { edges } : {}), parks: still.map((b) => b.use === 'park'), ...(still.some((b) => b.round?.length) ? { wants: still.map((b) => b.round ?? []) } : {}), shops: still.map((b) => b.use === 'commercial' || b.use === 'mixed_use'), ...(own.frames?.length ? { frames: own.frames } : {}), ...(only ? { only, others: others.map(spec) } : {}) }, input.minAngle!, still.map(exactly), still.map((b) => !!b.hold?.includes('size'))) : proposeStreetLayout(given));
  // A street or a path beside land kept open, where the person asked for one (SPEC 6.17).
  const paths = edgePaths(own).flatMap((x) => x.polygon), shut = [...noBuild, ...paths], land = own.landEdges?.length ? edgedLand(own) : [], sides = landEdges(own.boundary, land), uses = landEdgeUses(sides, own.landEdges), streetSides = sides.filter((e, i) => uses[i] === 'street' && !outside(e.at));
  const widthOf = (cl: string) => (cl === collector.roadClass ? cw : cl === link?.roadClass ? link.width : lw);
  const parks = difference(land, noBuild), there = [...stay, ...(area ? others : [])].map((s): LaidStreet => ({ points: s.points, roadClass: s.roadClass, corner: s.corner ?? DEFAULTS.cornerRadius, width: streetWidth(rules, s) ?? lw }));
  const lotLand = (own: readonly LaidStreet[]) => { const lines = [...there, ...own], open = difference([site], [...shut, ...parks]); return totalArea(open) - open.reduce((s, p) => s + totalArea(servedShare({ site: p, lotDepth, bulbRadius, local, collector }, lines.map((l, i) => ({ ...l, points: [...l.points], id: String(i) }))).unserved), 0) - lines.reduce((s, l) => s + lineLength(l.points) * (l.width ?? widthOf(l.roadClass)), 0); };
  const beside = !streetSides.length ? null : layBeside(streetSides, { site: own.boundary, shut: [...shut, ...parks], blocks: [...still, ...otherBlocks].filter((b) => b.use !== 'park' || !b.keep).map((b) => polygon([...b.ring])), fixed: there, local, widthOf, lotDepth, bulb: bulbRadius, bend: bendRadius(rules, local.roadClass), junctionSpacing: layout.junctionSpacing, minAngle: input.minAngle ?? 0 }, (off) => layAll({ ...input, noBuild: difference(off, parks), clear: shut, ...(features.length ? { features: off } : {}) }), lotLand);
  const given = paths.length ? { ...input, noBuild: shut } : input;
  // Land the first streets leave out of reach in one piece gets streets of its own, from the streets that face it (SPEC 6.19).
  const reach = (first: StreetLayout, whole: StreetLayoutInput) => { const { lead: _, ...on } = whole; let now = first; for (let round = 0; round < REACH.rounds; round++) { const more = reachTheRest(now, on, { shut: [...shut, ...parks], widthOf, between: neighbourhoodRule('block.max').value }); if (more === now) break; now = more; } return now; };
  const later = !around && layout.style !== 'cluster';
  const first = beside?.got ?? layAll(later && layout.style === 'hierarchy' ? { ...given, complete: (x, on) => reach(x, { ...given, site: on }) } : given);
  const reached: typeof first = later ? { ...first, ...reach(first, given) } : first;
  const together = layout.style === 'cluster' || only ? reached : fittedTogether(reached, input, { fixed: there, fixedBlocks: still.map((b) => polygon([...b.ring])), shut: [...shut, ...parks, ...reserved], widthOf, asks, pinned: (doc.accessPoints ?? []).map((p) => p.at), pinAll: !!doc.surroundings || edges.length > 0, sides: streetSides });
  // A street over a block the person fixed is never a solution, so none is returned.
  const asFit = (cs: readonly Centreline[]): FitStreet[] => [...there.map((s, i) => ({ id: `F${i}`, points: s.points, roadClass: s.roadClass, corner: s.corner ?? 0, width: s.width ?? widthOf(s.roadClass), fixed: true })), ...cs.map((c, i) => ({ ...c, id: `S${i}`, width: widthOf(c.roadClass) }))];
  const clear = clearOfBlocks(asFit(together.centrelines), still.filter(exactly).map((b) => polygon([...b.ring])));
  const drawn: typeof first = !clear.cut.length ? together : { ...together, centrelines: clear.streets.filter((s) => !s.fixed).map((s, i) => { const { width: _w, ...rest } = s; return { ...together.centrelines[+s.id.slice(1).replace(/b+$/, '')]!, ...rest, points: [...s.points], id: String(i + 1) }; }),
    notes: [...together.notes, `Needs a decision: ${clear.cut.length === 1 ? 'a stretch of street was' : `${clear.cut.length} stretches of street were`} left out, because Plot found no route there that keeps off a block you fixed. The streets beside it may end short. Change the block, or draw the street yourself.`] };
  // A street that turns back on itself is opened into a loop or a court, where that can be done without a street over a fixed block.
  const shutTo = still.filter(exactly).map((b) => polygon([...b.ring])), overBefore = clearOfBlocks(asFit(drawn.centrelines), [...shutTo, ...parks, ...shut]).cut.length, opened = only || layout.style === 'cluster' ? null : openHairpins({
    streets: drawn.centrelines, fixed: there.map((s, i) => ({ id: `F${i}`, points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: s.width ?? widthOf(s.roadClass) })), widthOf, minAngle: input.minAngle ?? 0, courts: bulbRadius > 0,
    worth: (cs) => lotLand(cs.map((c) => ({ points: c.points, roadClass: c.roadClass, corner: c.corner ?? 0, width: widthOf(c.roadClass) }))), sound: (cs) => clearOfBlocks(asFit(cs), [...shutTo, ...parks, ...shut]).cut.length <= overBefore,
  });
  const r: typeof first = opened?.opened ? { ...drawn, centrelines: opened.streets.map((c, i) => ({ ...c, points: [...c.points], id: String(i + 1) })) } : drawn;
  // A kept block gives a little where the streets could not meet properly round it.
  const fitted = new Map(still.flatMap((b, i) => (r.changed?.[i] ? [[b.id, r.kept![i]!.outer] as const] : [])));
  if (around && !r.centrelines.length) return { streets: [], notes: r.notes.length ? r.notes : ['The streets you kept already reach this land, so there is none to add. Plot lays the lots out on them.'], openSpace: [], planned: [], brief: had };
  const made: ReservedOpenSpace[] = r.openSpace.slice(reserved.length).flatMap((o) => withoutHoles(o.polygon).map((p) => ({ id: newId('o'), ring: p.outer, use: o.use, source: 'style' as const })));
  const notes = bulb || layout.style === 'grid' ? [...r.notes] : [...r.notes, 'No turning circle size was found for this municipality, so cul-de-sacs end square, with no room for a truck to turn, and short ones are not tried. Ask its engineering department and enter the size above.'];
  const policy = rules.rules.get('road.culdesac.policy')?.rule, courts = r.centrelines.filter((c) => c.culDeSac).length;
  if (policy && courts) notes.push(`This layout has ${courts} cul-de-sac${courts === 1 ? '' : 's'}. ${policy.citation.text} (${policy.citation.document}, ${policy.citation.clause}). Try the Grid layout, or be ready to explain the choice.`);
  // Toronto's local street standard stops at 20 m, the least its road classification gives a collector.
  const outlet = doc.levels ? null : likelyOutlet(doc.boundary, doc.surroundings);
  if (outlet && (r.blocks ?? []).some((b) => b.use === 'stormwater')) notes.push(`No ground levels are loaded, so the stormwater pond is placed toward ${outlet.name ?? 'the nearest stream on the map'}. Import a topographic survey to confirm which way the land drains.`);
  if (r.traffic && r.traffic.busiest > volumeLimit('local').value && !/collector/.test(collector.roadClass)) notes.push(`The busiest street would carry about ${Math.round(r.traffic.busiest / 100) * 100} vehicles a day, which makes it a collector. This street standard has none, so it is drawn ${cw} m wide; Toronto's collectors are ${resolve(VOLUMES, 'road.row.collector.min').value} to ${resolve(VOLUMES, 'road.row.collector.max').value} m, and the municipality sets the width.`);
  // More than a collector carries at one way in: the site needs another, or an arterial road, which is the municipality's to plan.
  if (r.traffic && r.traffic.entry > volumeLimit('collector').value) notes.push(`The homes would send about ${Math.round(r.traffic.entry / 100) * 100} vehicles a day through one way in, more than a collector carries (${volumeLimit('collector').value}). Add ways in, or plan an arterial road with the municipality.`);
  const held = [stay.length ? `${stay.length} ${stay.length === 1 ? 'street' : 'streets'}` : '', still.length ? `${still.length} ${still.length === 1 ? 'block' : 'blocks'}` : ''].filter(Boolean).join(' and ');
  if (held) notes.unshift(only ? 'Redrew the streets in this area. The rest of the plan stays as it was.' : fitted.size ? `Kept ${held} and drew the rest round ${stay.length + still.length === 1 ? 'it' : 'them'}.` : `Kept ${held} as they were and drew the rest round them.`.replace(/^(Kept 1 \w+) as they were and drew the rest round them/, '$1 as it was and drew the rest round it'));
  for (const b of still) {
    const ring = fitted.get(b.id), size = (q: readonly Pt[]) => `${(Math.round(polygonArea(polygon([...q])) / 10) * 10).toLocaleString('en-CA')} m²`;
    if (ring) notes.push(`${BLOCK_LABELS[b.use]}: the shape was adjusted so the streets round it meet properly. It covers ${size(ring)}; it covered ${size(b.ring)}. Undo brings back the shape you had.`);
  }
  const poor = () => badMeetings(asFit(r.centrelines).map((s) => ({ id: s.id, points: s.points, shape: filletPolyline([...s.points], s.corner ?? 0), width: s.width })), input.minAngle).length;
  const offered = new Map<string, NonNullable<PlannedBlock['offer']>>(still.flatMap((b, i) => { const x = r.offers?.[i], now = x ? poor() : 0; return x && !x.ring.holes.length && now > x.bad[1] ? [[b.id, { ring: x.ring.outer, why: `Streets meet at too sharp an angle or too close together in ${now} ${now === 1 ? 'place' : 'places'}; with this shape, ${x.bad[1] || 'none'}.` }] as const] : []; }));
  // The same shape a little along the main street, where streets on both sides of it would then line up.
  still.forEach((b, i) => { const x = r.slides?.[i]; if (x && !offered.has(b.id) && !fitted.has(b.id)) offered.set(b.id, { ring: x.ring.outer, ...(x.losesLane ? { cost: 'There, no rear lane would run beside it. One does now.' } : {}), why: `Streets on the two sides of the main street cannot line up past it here. Moved ${Math.abs(x.by)} m along that street, in the same shape, they could, and more of the land would suit rows of whole lots. This is an estimate: the lots are laid out once you accept.` }); });
  // Land beside a fixed block too thin for a row of lots: the block could take it in, if the person says so.
  if (r.centrelines.length || stay.length) still.forEach((b, i) => {
    if (!exactly(b) || offered.has(b.id) || fitted.has(b.id) || (area && outside(centroid(b.ring)))) return;
    const own = polygon([...b.ring]), others = [...still.filter((x) => x !== b).map((x) => polygon([...x.ring])), ...otherBlocks.map((x) => polygon([...x.ring])), ...(r.blocks ?? []).map((x) => x.polygon)];
    const cells = landWithoutUse({ site, shut: [...shut, ...parks, ...reserved], lotDepth, maxLotDepth: doc.maxLotDepth ?? lotDepth }, asFit(r.centrelines), []).cells, to = takingIn(own, difference(cells, others), lotDepth * RECONCILE.shallow, Math.max(RECONCILE.piece, FIT.thin * polygonArea(own)));
    if (to && !to.holes.length) offered.set(b.id, { ring: to.outer, why: `Land beside it is too thin for a row of lots. With this shape the block takes it in, and covers ${Math.round(polygonArea(to) / 10) * 10} m² instead of ${Math.round(polygonArea(own) / 10) * 10} m².` });
  });
  if (offered.size) notes.push(`Needs a decision: Plot suggests a change to ${offered.size === 1 ? 'one fixed block' : `${offered.size} fixed blocks`} (${still.filter((b) => offered.has(b.id)).map((b) => BLOCK_LABELS[b.use]).join(', ')}). It has not been made. See it on the block's card.`);
  const back = carryPreferred(again, keepParking(again, plannedFrom(r.blocks ?? [], () => newId('p'))));
  const off = doc.streets.flatMap((s) => (gone.includes(s.id) && !others.includes(s) ? [streetLabel(doc.streets, s.id)] : []));
  if (off.length) notes.push(`${off.join(', ')} ${off.length === 1 ? 'was preferred and is' : 'were preferred and are'} off the plan: something fixed is in the way.`);
  const planned = [...asMarked([...still, ...otherBlocks], own.planned ?? []).map((b): PlannedBlock => { const { offer: _, ...rest } = b, offer = offered.get(b.id); return fitted.has(b.id) ? { ...rest, ring: fitted.get(b.id)! } : offer ? { ...rest, offer } : only && b.offer ? b : rest; }), ...back.planned];
  const streets = [...asMarked([...stay, ...others], own.streets), ...toStreets(r.centrelines)], wide = (s: Pick<Street, 'roadClass' | 'width'>) => streetWidth(rules, s) ?? lw;
  notes.push(...holdConflicts({ streets, planned, points: own.points ?? [], openSpace: own.openSpace ?? [] }, own.planned ?? [], wide, lw));
  if (beside && beside.beside < 0.95) notes.push(`${beside.beside < 0.05 ? 'No street could be laid beside the land you asked for one along' : `A street runs beside about ${Math.round(beside.beside * 100)}% of the land you asked for one along`}: the rest has no room for it, or no way to join it to the other streets. Draw the street yourself, or choose a path or no preference for that edge.`);
  if (own.landEdges?.length) { const lost = own.landEdges.filter((c) => !sides.some((e) => distToLine(c.at, e.line) <= LAND_EDGE.near)).length; if (lost) notes.push(`${lost} ${lost === 1 ? 'choice' : 'choices'} for what runs beside kept land no longer ${lost === 1 ? 'matches' : 'match'} an edge, because the land changed. Choose again on the Site step.`); }
  notes.push(...edgeNotes(own, edges, streets, (r.frames ?? []).length > 0));
  const barred = refusedInUse(openingsOf(own.boundary, streets, own.accessPoints ?? []));
  if (barred.length) notes.push(`Needs a decision: ${barred.map((o) => o.label).join(', ')} ${barred.length === 1 ? 'opens' : 'open'} onto a road outside where the road authority has refused permission. Move ${barred.length === 1 ? 'it' : 'them'}, or choose another way in.`);
  // A street the person fixed that stops just inside the site edge meets no road outside, so the extension is proposed, not made (SPEC 6.13).
  const all = streets.map((x) => ({ shape: filletPolyline([...x.points], x.corner ?? DEFAULTS.cornerRadius), culDeSac: x.culDeSac }));
  const ends = shortEnds(polygon([...own.boundary]), all, [], DEFAULTS.lotDepth).filter((x) => x.edge && streets[x.line]!.keep && x.short > KEPT.join && !all.some((o, i) => i !== x.line && distToLine(x.end, o.shape) <= KEPT.join));
  const called = streetNames(streets);
  if (ends.length) notes.push(`Needs a decision: ${ends.length === 1 ? 'a street you fixed stops' : 'streets you fixed stop'} short of the site edge: ${ends.map((x) => `${called.get(streets[x.line]!.id)} (${x.short.toFixed(1)} m)`).join(', ')}. Extend ${ends.length === 1 ? 'it' : 'them'} to the edge to meet the road outside, or leave ${ends.length === 1 ? 'it' : 'them'} as drawn.`);
  // A street too steep goes back to who can change it: one the person fixed is theirs, one Plot drew needs grading or another route.
  if (doc.levels) {
    const steep = streets.flatMap((x) => { const g = streetGrade(filletPolyline([...x.points], x.corner ?? DEFAULTS.cornerRadius), x.roadClass, doc.levels!); return g.steep > 0 ? [{ label: streetLabel(streets, x.id), own: !!x.keep, g, most: doc.levels!.maxGrade[x.roadClass]! }] : []; });
    const say = (l: typeof steep) => l.map((x) => `${x.label} (${Math.round(x.g.steep)} m over ${+(x.most * 100).toFixed(1)}%, up to ${(x.g.max * 100).toFixed(1)}%)`).join(', '), mine = steep.filter((x) => x.own), theirs = steep.filter((x) => !x.own);
    if (mine.length) notes.push(`Needs a decision: on the ground as it is, streets you fixed are steeper than the grade limit in use: ${say(mine)}. Move them, or regrade there.`);
    if (theirs.length) notes.push(`On the ground as it is, streets Plot drew are steeper than the grade limit in use: ${say(theirs)}. They need regrading, or a fixed street moved to open another route.`);
  }
  const added = plotAdded({ brief, planned });
  if (added.length) notes.push(`Added by Plot, for you to keep or remove: ${added.map((b) => `${BLOCK_LABELS[b.use].toLowerCase()}${b.count > 1 ? ` (${b.count})` : ''}`).join(', ')}.`);
  // One area on its own leaves the other neighbourhoods as they were.
  const frames = [...(r.frames ?? []), ...(only ? (own.frames ?? []).filter((f) => !r.frames?.some((x) => x.spine === f.spine)) : [])];
  return { streets, notes: [...notes, ...back.notes, ...missedNote(r.missed ?? [])], openSpace: [...kept, ...otherLand, ...made], planned, brief, ...(frames.length ? { frames } : {}) };
}
