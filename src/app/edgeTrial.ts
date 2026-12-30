/**
 * What each choice for one edge of kept land would do (SPEC 6.17), on the plan as it stands: each is laid out from
 * the same project, and measured the same way. Plot recommends none of them.
 */
import { polygon, polygonArea, totalArea } from '../geometry/index.ts';
import { distToLine } from '../principles/curvilinear.ts';
import { chooseLandEdge, edgeMix, landEdges, type EdgeMix, type LandEdge, type LandEdgeUse } from '../principles/landEdges.ts';
import { findPattern } from '../principles/presets.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { BLOCK_LABELS } from './brief.ts';
import { keptPieces } from './kept.ts';
import { curvedStreets, edgedLand, edgePaths, joinBeside, type ProposeDoc } from './pattern.ts';
import { loadCombined, roadClasses } from './rulesets.ts';
import { layoutOf, type FabricResult } from './subdivide.ts';
import type { RoadResult } from '../generators/roads/index.ts';

export const BESIDE: readonly (LandEdgeUse | null)[] = [null, 'street', 'path'];
export const BESIDE_LABEL = (u: LandEdgeUse | null) => (u === 'street' ? 'A street' : u === 'path' ? 'A public path' : 'No preference');
export const BESIDE_NOTE = (u: LandEdgeUse | null) => (u === 'street' ? 'Homes face the land from across a street. That street has homes on one side only.'
  : u === 'path' ? 'A public walkway, on the side to be built on. Lots back or side onto it.' : 'The street style decides. Often lots back onto the land.');

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
type EdgesDoc = Pick<Doc, 'boundary' | 'openSpace' | 'planned'>;
export interface NamedEdge extends LandEdge { label: string }
/** The edges that can be chosen, each named by the side of the land it is on. */
export function namedEdges(doc: EdgesDoc): NamedEdge[] {
  const kept = keptPieces(doc.openSpace), near = (ring: readonly { x: number; y: number }[], e: LandEdge) => distToLine(e.at, [...ring, ring[0]!]) < 1.5;
  return landEdges(doc.boundary, edgedLand(doc)).map((e) => {
    const own = kept.find((k) => near(k.o.ring, e)), park = doc.planned.find((b) => b.use === 'park' && near(b.ring, e)) ?? doc.openSpace.find((o) => o.use === 'park' && near(o.ring, e));
    return { ...e, label: `${own ? own.label : park ? BLOCK_LABELS.park : 'Natural land'}, ${COMPASS[Math.round(e.bearing / 45) % 8]} side` };
  });
}
/** What stands beside an edge on the plan now. */
export const besideNow = (doc: Doc, e: LandEdge, roads: Pick<RoadResult, 'row'>, fabric: Pick<FabricResult, 'walkways' | 'lots'>): EdgeMix => edgeMix(e, roads.row, fabric.walkways.flatMap((w) => w.polygon), fabric.lots.map((l) => l.polygon));

export type EdgeParts = Pick<Doc, 'landEdges' | 'streets' | 'openSpace' | 'planned' | 'brief' | 'frames'>;
export interface EdgeTrial {
  use: LandEdgeUse | null;
  /** The project with this choice, as it was measured. */
  parts: EdgeParts;
  /** Null where no streets could be laid: never read as zero. */
  streetLength: number | null; streetShare: number | null;
  /** In the first layout, before the search that finishes leftover corners: quick, and the same for every choice. */
  lots: number | null; mix: EdgeMix | null;
  /** Land of the path itself (m2). */
  path: number;
  notes: string[];
}

/** A street beside this much of an edge is beside it (share), and a path with room along less than this is noted. */
const BESIDE_IT = 0.9;
/** More street beside an edge than this share is worth laying the streets out again. */
const GAIN = 0.1;

/**
 * One choice for an edge, on the plan as it stands. No preference and a path leave the streets alone. A street is joined
 * to the streets there are; only where none can be are the streets laid out again.
 * @param levels the ground levels the streets read, which are not saved with the project
 */
export function tryEdge(doc: Doc, at: { x: number; y: number }, use: LandEdgeUse | null, levels: Partial<ProposeDoc> = {}): EdgeTrial {
  const edges = landEdges(doc.boundary, edgedLand(doc)), i = edges.map((e, k) => ({ k, d: distToLine(at, e.line) })).sort((a, b) => a.d - b.d)[0]?.k ?? -1, edge = edges[i];
  const own = { ...doc, landEdges: edge ? chooseLandEdge(edges, doc.landEdges, i, use) : doc.landEdges };
  const asIs: EdgeParts = { landEdges: own.landEdges, streets: doc.streets, openSpace: doc.openSpace, planned: doc.planned, brief: doc.brief, frames: doc.frames, ...(doc.frame ? { frame: doc.frame } : {}) };
  if (!edge || !doc.streets.length) return { use, parts: asIs, streetLength: null, streetShare: null, lots: null, mix: null, path: 0, notes: [] };
  const lay = (parts: EdgeParts, notes: string[]): EdgeTrial => {
    if (!parts.streets.length) return { use, parts, streetLength: null, streetShare: null, lots: null, mix: null, path: 0, notes };
    const next = { ...own, ...parts }, { roads, fabric } = layoutOf(next, true, 'defer'), mix = besideNow(next, edge, roads, fabric);
    if (use === 'path' && mix.path < BESIDE_IT) notes.push(`There is room for a path along about ${Math.round(mix.path * 100)}% of it. The rest has something else beside it.`);
    return {
      use, parts, notes, mix, lots: fabric.lots.length,
      streetLength: roads.roads.reduce((s, x) => s + x.centreline.slice(1).reduce((t, p, k) => t + Math.hypot(p.x - x.centreline[k]!.x, p.y - x.centreline[k]!.y), 0), 0),
      streetShare: totalArea(roads.row) / polygonArea(polygon([...doc.boundary])), path: totalArea(fabric.walkways.find((w) => w.id === `edge-path-${i + 1}`)?.polygon ?? []),
    };
  };
  if (use !== 'street') return lay(asIs, []);
  const ids = defaultPresetIds(own), rules = loadCombined(ids), classes = roadClasses(ids), pattern = findPattern(doc.principles.pattern ?? 'curvilinear'), preset = pattern?.curve && pattern.streets.kind !== 'crescent' ? pattern : findPattern('curvilinear')!;
  const { roads, fabric } = layoutOf(own, true, 'defer');
  const now = besideNow(own, edge, roads, fabric).street, left = (why: string) => lay(asIs, [`No street could be laid beside it: ${why} The plan is left as it is.`]);
  if (now >= BESIDE_IT) return lay(asIs, ['A street is there already.']);
  // Where fixed blocks stand along it, no layout can bring a street there.
  if (edgeMix(edge, [], [], doc.planned.filter((b) => b.keep).map((b) => polygon([...b.ring]))).lots >= BESIDE_IT) return left('a fixed block stands along it.');
  const joined = joinBeside({ ...own, ...levels }, edge, rules, classes, preset);
  if (joined) { const t = lay({ ...asIs, streets: joined }, ['One street is added. The rest stay where they are.']); if (t.mix && t.mix.street >= BESIDE_IT) return t; }
  const r = curvedStreets({ ...own, ...levels }, preset, rules, classes);
  const again = lay({ landEdges: own.landEdges, streets: r.streets, openSpace: r.openSpace, planned: r.planned, brief: r.brief, frames: r.frames ?? [], ...(r.frame ? { frame: r.frame } : {}) }, ['No street could be joined to the ones on the plan, so all the streets you have not fixed are laid out again.', ...r.notes.filter((n) => /beside/.test(n))]);
  return again.mix && again.mix.street > now + GAIN ? again : left('there is no room, or no way to join it to the other streets. Draw the street yourself, or choose a path or no preference.');
}
/** What is beside an edge in words, most first. */
export const mixText = (m: EdgeMix): string => ([['a street', m.street], ['a path', m.path], ['lots', m.lots], ['other land', m.other]] as const).filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ');
