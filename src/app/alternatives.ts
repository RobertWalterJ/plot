/**
 * Alternatives that differ on purpose while the streets, the blocks and everything fixed stay (SPEC 24.6). Each has one
 * aim, says what it changes and what it is likely to cost, and is a scenario like any other: compared, loaded or deleted.
 * None is called better. What the figures show, and which matter, is for the person.
 */
import { bounds, centroid, closestOnSegment, polygon, polygonArea, type Pt } from '../geometry/index.ts';
import type { Measures } from '../core/scenarios.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { stepMix } from '../principles/densityStep.ts';
import { usable } from './access.ts';
import { isKept, standingOf } from './kept.ts';
import { resolveIfApplicable } from '../rules/index.ts';
import { lotInputs } from './neighbourhood.ts';
import { loadCombined } from './rulesets.ts';
import { blockMixOf, defaultPresetIds, setBlockMix, type Doc } from './docmodel.ts';

export interface Aim {
  id: string; name: string;
  /** What it sets out to do, and what it is likely to cost. */
  favours: string; costs: string;
}
export const AIMS: readonly Aim[] = [
  { id: 'near', name: 'Attached homes near parks and shops', favours: 'More people a short walk from parks, shops and main streets, with the largest lots at the edges.', costs: 'Each street has fewer kinds of home.' },
  { id: 'mixed', name: 'Every kind of home in every block', favours: 'Each block holds the whole mix.', costs: 'Attached homes stand no nearer to parks and shops than the others.' },
  { id: 'more', name: 'More homes', favours: 'More attached homes, so more homes on the same streets.', costs: 'The mix moves away from the one you set.' },
  { id: 'lanes', name: 'Rear lanes on main streets', favours: 'Driveways come off the main streets, and garages go behind the homes.', costs: 'Land goes to lanes.' },
  { id: 'walk', name: 'More ways to walk through', favours: 'Shorter blocks for people on foot, by walkways between lots.', costs: 'Lots are given up for walkways.' },
];
export interface Alternative { aim: Aim; doc: Doc; /** What was changed, for the record. */ changes: string[] }

/** The share of homes moved to attached kinds by the aim of more homes, the block length above which a walkway is asked for, as a share of the present one, and how far the mix is sorted by nearness (0 to 1). Starting points for a comparison, not standards. */
const MOVE = 0.25, SHORTER = 0.6, SORTED = 0.8;
/** Blocks nearest to a destination and farthest from one must lie at least this much apart (m) for a choice between them to mean something. */
const APART = 40;
const NEAR_USES: readonly string[] = ['park', 'commercial', 'mixed_use', 'school', 'civic'];

/** Places people walk to: programmed parks, shops and public buildings, and the main streets. */
export function destinations(doc: Pick<Doc, 'planned' | 'streets'>): readonly (readonly Pt[])[] {
  return [...doc.planned.filter((b) => NEAR_USES.includes(b.use)).map((b) => [...b.ring, b.ring[0]!]), ...doc.streets.filter((s) => roadRank(s.roadClass) > 0).map((s) => s.points)];
}
export const farFrom = (p: Pt, lines: readonly (readonly Pt[])[]): number => Math.min(Infinity, ...lines.flatMap((l) => l.slice(1).map((q, i) => closestOnSegment(p, l[i]!, q).dist)));

const lotBlocks = (doc: Doc) => doc.zones.children.filter((c) => c.kind === 'block' && c.program?.kind === 'lot_fabric');
/** Blocks whose mix the person set. An alternative leaves them. */
const ownMix = (doc: Doc) => lotBlocks(doc).filter((b) => blockMixOf(b));

/** The project with one aim followed, or why it would change nothing here. */
export function alternative(doc: Doc, id: string): Alternative | { aim: Aim; not: string } {
  const aim = AIMS.find((a) => a.id === id)!, types = doc.lotMix.typologies.filter((t) => t.share > 0), attached = types.filter((t) => t.kind !== 'detached'), blocks = lotBlocks(doc).filter((b) => !blockMixOf(b)), kept = ownMix(doc).length;
  const saved = kept ? [`${kept} ${kept === 1 ? 'block keeps the mix' : 'blocks keep the mixes'} you gave ${kept === 1 ? 'it' : 'them'}.`] : [];
  if (id === 'near') {
    const to = destinations(doc);
    if (!to.length) return { aim, not: 'There is no park, shop or main street on the plan to be near.' };
    if (types.length < 2 || !attached.length || attached.length === types.length) return { aim, not: 'The housing mix has one kind of home, so there is nothing to place nearer.' };
    if (blocks.length < 3) return { aim, not: 'There are too few blocks to place homes apart.' };
    const order = blocks.map((b) => ({ b, far: farFrom(centroid(b.geometry.outer), to), area: polygonArea(b.geometry) })).sort((p, q) => p.far - q.far), all = order.reduce((s, x) => s + x.area, 0);
    let run = 0; const band = order.map((x) => { const k = Math.min(2, Math.floor((3 * (run + x.area / 2)) / all)); run += x.area; return k; }), areas = [0, 1, 2].map((k) => order.reduce((s, x, i) => s + (band[i] === k ? x.area : 0), 0));
    const mean = (k: number) => order.reduce((s, x, i) => s + (band[i] === k ? x.far * x.area : 0), 0) / (areas[k] || 1);
    if (!areas[0] || !areas[2] || mean(2) - mean(0) < APART) return { aim, not: 'Every block is about as near to a park, shop or main street as the others.' };
    const byFront = doc.lotMix.mixBasis === 'frontage', rules = loadCombined(defaultPresetIds(doc)), front = (t: (typeof types)[number]) => t.targetFrontage ?? resolveIfApplicable(rules, 'lot.frontage.min', lotInputs(t))?.value ?? 1, mixes = stepMix(types.map((t) => ({ id: t.id, share: byFront ? t.share / front(t) : t.share, front: front(t) })), areas, SORTED);
    let zones = doc.zones;
    order.forEach((x, i) => { const m = mixes[band[i]!]!, sum = Object.values(m).reduce((s, v) => s + v, 0); zones = setBlockMix(zones, x.b.id, { basis: 'homes', parts: Object.fromEntries(types.map((t) => [t.id, Math.round((100 * m[t.id]!) / sum)])) }); });
    return { aim, doc: { ...doc, zones }, changes: [`${blocks.length} blocks take a mix by how near they are to a park, shop or main street. Across the site the mix stays about the same.`, ...saved] };
  }
  if (id === 'mixed') {
    if (types.length < 2) return { aim, not: 'The housing mix has one kind of home.' };
    const sum = types.reduce((s, t) => s + t.share, 0); let zones = doc.zones;
    for (const b of blocks) zones = setBlockMix(zones, b.id, { basis: doc.lotMix.mixBasis === 'frontage' ? 'frontage' : 'homes', parts: Object.fromEntries(types.map((t) => [t.id, Math.round((100 * t.share) / sum)])) });
    return { aim, doc: { ...doc, zones }, changes: [`Each of ${blocks.length} blocks is asked for the whole mix by itself.`, ...saved] };
  }
  if (id === 'more') {
    const plain = types.filter((t) => t.kind === 'detached'), held = attached.reduce((s, t) => s + t.share, 0), moved = plain.reduce((s, t) => s + t.share, 0) * MOVE;
    if (!attached.length || !moved) return { aim, not: attached.length ? 'Every home is attached already.' : 'The housing mix has no attached homes to add to.' };
    const typologies = doc.lotMix.typologies.map((t) => (t.share <= 0 ? t : t.kind === 'detached' ? { ...t, share: t.share * (1 - MOVE) } : { ...t, share: t.share + (moved * t.share) / held }));
    return { aim, doc: { ...doc, lotMix: { ...doc.lotMix, typologies } }, changes: [`A quarter of the detached share goes to attached homes.`, ...saved] };
  }
  if (id === 'lanes') {
    const main = doc.streets.filter((s) => roadRank(s.roadClass) > 0), on = doc.principles.lanes;
    if (!main.length) return { aim, not: 'There is no main street on the plan.' };
    if (on.on) return { aim, not: 'Rear lanes are on across the site already.' };
    // A block beside a main street: some of its outline runs along one, across no more than a boulevard and a half.
    const beside = lotBlocks(doc).filter((b) => on.blocks[b.id] === undefined && main.some((s) => { const half = (s.width ?? MAIN_REACH) / 2 + 2; return b.geometry.outer.some((p, i) => { const q = b.geometry.outer[(i + 1) % b.geometry.outer.length]!; return Math.hypot(q.x - p.x, q.y - p.y) > 10 && farFrom({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, [s.points]) <= half; }); }));
    if (!beside.length) return { aim, not: 'No block of lots stands on a main street without a choice of its own.' };
    return { aim, doc: { ...doc, principles: { ...doc.principles, lanes: { ...on, blocks: { ...on.blocks, ...Object.fromEntries(beside.map((b) => [b.id, true])) } } } }, changes: [`${beside.length} ${beside.length === 1 ? 'block' : 'blocks'} on main streets ${beside.length === 1 ? 'takes a rear lane' : 'take rear lanes'}.`] };
  }
  const was = doc.principles.midblock, length = Math.round((was.maxBlockLength * SHORTER) / 10) * 10, longest = Math.max(0, ...lotBlocks(doc).map((b) => { const q = bounds(b.geometry.outer); return Math.max(q.maxX - q.minX, q.maxY - q.minY); }));
  if (longest <= length) return { aim, not: `No block is longer than ${length} m, so none needs a walkway.` };
  return { aim, doc: { ...doc, principles: { ...doc.principles, midblock: { ...was, on: true, maxBlockLength: length } } }, changes: [`Blocks longer than ${length} m get a walkway${was.on ? `, where ${was.maxBlockLength} m was the limit` : ''}.`] };
}
/** Width taken for a main street that has none of its own when looking for the blocks beside it (m): reads the plan, sets nothing. */
const MAIN_REACH = 36;

/** Measures that say two plans are the same to a planner, and how near they are then (share). */
const TELLING: readonly string[] = ['homes in total', 'lots', 'unresolved land (m2)', 'street length (m)', 'land in public rear lanes (m2)', 'land in public walkways (m2)', 'attached homes to a park, shops or main street (m)', 'driveways on main streets'], SAME = 0.02;
/** The figure each aim is judged on, and which way it has to go. */
const TEST: Record<string, { measure: string; better: 'more' | 'less'; what: string; unit: string; digits: number }> = {
  near: { measure: 'attached homes to a park, shops or main street (m)', better: 'less', what: 'Attached homes are, on average, this far from a park, shops or main street', unit: ' m', digits: 0 },
  mixed: { measure: 'kinds of home in a block, on average', better: 'more', what: 'Kinds of home in a block, on average', unit: '', digits: 1 },
  more: { measure: 'homes in total', better: 'more', what: 'Homes in total', unit: '', digits: 0 },
  lanes: { measure: 'driveways on main streets', better: 'less', what: 'Driveways on main streets', unit: '', digits: 0 },
  walk: { measure: 'walkways between lots', better: 'more', what: 'Walkways between lots', unit: '', digits: 0 },
};
/** Whether an alternative did what it set out to do beside the plan it was made from. Null `met` where a figure is missing: not known is not a failure, and not a success. */
export interface Outcome { met: boolean | null; said: string }
export function outcomeOf(id: string, from: Measures | undefined, to: Measures | undefined): Outcome | null {
  const t = TEST[id]; if (!t) return null;
  const a = from?.[t.measure], b = to?.[t.measure];
  if (a === undefined || b === undefined) return { met: null, said: 'Not known: the figure it is judged on could not be read from both plans.' };
  const f = (v: number) => `${v.toLocaleString('en-CA', { minimumFractionDigits: t.digits, maximumFractionDigits: t.digits })}${t.unit}`, gain = t.better === 'more' ? b - a : a - b, met = gain > Math.max(SAME * Math.abs(a), 1e-9), moved = f(a) !== f(b);
  const way = met ? 'Achieved.' : gain < 0 && moved ? 'Not achieved, and it went the other way.' : 'Not achieved.';
  return { met, said: `${way} ${t.what}: ${f(a)} before, ${f(b)} here.` };
}

/** Why two scenarios come out alike, where they do: what is fixed in both, and what was changed to so little effect. Null where they differ. */
export function whyAlike(a: { doc: Doc; m: Measures; name: string }, b: { doc: Doc; m: Measures; name: string; changes?: readonly string[]; /** What the layout said about it. */ notes?: readonly string[] }): string | null {
  const keys = [...new Set([...TELLING, ...Object.keys(a.m).filter((k) => k.startsWith('units: ')), ...Object.keys(b.m).filter((k) => k.startsWith('units: '))])], homes = Math.max(a.m['homes in total'] ?? a.m.units ?? 0, 1);
  const off = (k: string) => { const x = a.m[k] ?? 0, y = b.m[k] ?? 0; return Math.abs(x - y) / Math.max(Math.abs(x), Math.abs(y), k.startsWith('units: ') || k === 'driveways on main streets' ? homes : k.endsWith('(m2)') ? (a.m['lot area (m2)'] ?? 1) : 1); };
  if (keys.some((k) => off(k) > SAME)) return null;
  const same = a.doc.streets.filter((s) => b.doc.streets.some((t) => t.id === s.id && JSON.stringify(t.points) === JSON.stringify(s.points))).length, blocks = a.doc.planned.filter((p) => b.doc.planned.some((q) => q.id === p.id && JSON.stringify(q.ring) === JSON.stringify(p.ring))), hand = Math.min(a.doc.handLots.cells.length, b.doc.handLots.cells.length), own = Math.min(ownMix(a.doc).length, ownMix(b.doc).length), site = polygonArea(polygon([...a.doc.boundary])), land = blocks.reduce((s, p) => s + polygonArea(polygon([...p.ring])), 0) + a.doc.openSpace.reduce((s, o) => s + polygonArea(polygon([...o.ring])), 0);
  const held = [`${same} of ${a.doc.streets.length} streets`, ...(blocks.length ? [`${blocks.length} planned ${blocks.length === 1 ? 'block' : 'blocks'}`] : []), ...(land > 0 && site > 0 ? [`${Math.round((100 * land) / site)}% of the land set aside`] : []), ...(hand ? [`${hand} lots shaped by hand`] : []), ...(own ? [`${own} block mixes`] : [])];
  return `${b.name} is nearly the same plan as ${a.name}: no figure here differs by more than ${SAME * 100}%. Both keep ${held.join(', ')}. ${b.changes?.length ? `${b.changes[0]} That changed little within them.${b.notes?.length ? ` ${b.notes.join(' ')}` : ''}` : 'What is left to change makes little difference.'}`;
}

/** What is still for somebody else to decide or confirm, counted apart from what the planner has fixed. Plot never settles these. */
export function waitingOn(doc: Doc): string[] {
  const n = (k: number, one: string, many: string) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
  const points = usable(doc.accessPoints), protectedLand = doc.openSpace.filter((o) => isKept(o) && standingOf(o) !== 'chosen');
  return [
    ...n(points.filter((p) => p.approval !== 'approved').length, 'access point without permission from the road authority', 'access points without permission from the road authority'),
    ...n(points.filter((p) => farFrom(p.at, protectedLand.map((o) => [...o.ring, o.ring[0]!])) <= CROSSES).length, 'access point across land to keep clear. Making it for walking only does not give permission to cross', 'access points across land to keep clear. Making them for walking only does not give permission to cross'),
    ...n(doc.openSpace.filter((o) => isKept(o) && standingOf(o) === 'study').length, 'piece of land still to be studied', 'pieces of land still to be studied'),
  ];
}
/** An access point this near protected land opens onto it (m). */
const CROSSES = 1;
