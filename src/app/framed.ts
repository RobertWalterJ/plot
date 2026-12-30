/**
 * The street proposal made in the site's own frame (SPEC 26.15): what the person drew is taken into the frame, the streets are
 * worked out there, and what comes back is on the ground again. Everything that has a place moves together. What has a
 * direction but no place is named here, one by one: the bearing asked of a grid, the ground under the site, and the record
 * of a neighbourhood's cross streets. A place the proposal left alone comes back as the person's own number, to the last digit.
 */
import { corners, framedRing, inFrame, siteFrame, type InFrame, type SiteFrame } from '../geometry/siteFrame.ts';
import type { Pt } from '../geometry/index.ts';
import { sampleGrid } from '../terrain/grid.ts';
import type { NeighbourhoodFrame } from '../principles/sharedGrid.ts';
import type { ProposeDoc, Proposed } from './pattern.ts';

/** The places that settle a frame where the land alone does not: ways in, and what the person fixed. */
const marksOf = (d: ProposeDoc): Pt[] => [...(d.accessPoints ?? []).map((a) => a.at), ...d.streets.filter((s) => s.keep).flatMap((s) => s.points), ...(d.planned ?? []).filter((b) => b.keep).flatMap((b) => b.ring), ...(d.openSpace ?? []).filter((o) => o.source === 'user').flatMap((o) => o.ring)];
/** Every place in a value: anything with a number x and a number y. */
function placesIn(v: unknown): Pt[] {
  if (Array.isArray(v)) return v.flatMap(placesIn); if (!v || typeof v !== 'object' || ArrayBuffer.isView(v)) return [];
  const p = v as Partial<Pt>; return typeof p.x === 'number' && typeof p.y === 'number' ? [{ x: p.x, y: p.y }] : Object.values(v).flatMap(placesIn);
}
const grouped = <T,>(l: readonly T[], by: (x: T) => string): Pt[][] => [...new Set(l.map(by))].sort().map((k) => l.filter((x) => by(x) === k).flatMap(placesIn));
/**
 * Everything else that can make one end of a level site unlike the other: land kept that Plot worked out itself, what the person
 * chose for each side, starred places, the survey, the low ground, and what stands round the site. Each kind is a list of its own,
 * as two places alike but for what they are would otherwise read as level.
 */
const contextOf = (d: ProposeDoc): Pt[][] => [
  ...grouped((d.openSpace ?? []).filter((o) => o.source !== 'user'), (o) => o.use), ...grouped(d.edges ?? [], (e) => e.use), ...grouped(d.landEdges ?? [], (e) => e.use), ...(d.besideHouses ? [placesIn(d.besideHouses)] : []),
  ...grouped(d.points ?? [], (p) => ('use' in p ? String(p.use) : '')), ...grouped(d.survey && !d.survey.ignoreAll ? d.survey.constraints : [], (c) => c.kind), ...(d.levels?.low ? [placesIn(d.levels.low)] : []), lowest(d),
  ...(d.surroundings ? [placesIn(d.surroundings.streets), placesIn(d.surroundings.buildings), ...grouped(d.surroundings.areas, (a) => a.kind), ...grouped(d.surroundings.places, (p) => p.kind), placesIn(d.surroundings.streams)] : []),
];
/** The lowest corners of the site, where there are levels: all that are level with each other to a survey's own error (m). */
const LEVEL = 0.01;
function lowest(d: ProposeDoc): Pt[] {
  const g = d.levels?.grid; if (!g) return [];
  const at = corners(d.boundary).map((p) => ({ p, z: sampleGrid(g, p.x, p.y) })).filter((x) => Number.isFinite(x.z)), low = Math.min(...at.map((x) => x.z));
  return at.filter((x) => x.z <= low + LEVEL).map((x) => x.p);
}
export const frameFor = (d: ProposeDoc): SiteFrame | null => siteFrame(d.boundary, marksOf(d), contextOf(d));

const DEG = Math.PI / 180, SIDES = { both: 'both', left: 'right', right: 'left' } as const;
const crossed = (l: readonly NeighbourhoodFrame[], f: InFrame, turn: (a: number) => number): NeighbourhoodFrame[] => l.map((x) => ({ ...x, across: turn(x.across), crossings: x.crossings.map((c) => ({ ...c, sides: f.mirrored ? SIDES[c.sides] : c.sides })) }));

function into(d: ProposeDoc, f: InFrame): ProposeDoc {
  const { levels, principles, ...rest } = d, grid = principles?.layout.grid;
  const q = f.into(rest) as ProposeDoc;
  return {
    ...q, boundary: framedRing(d.boundary, f),
    ...(q.frames ? { frames: crossed(q.frames, f, f.bearing) } : {}),
    // A bearing is a fact about the ground, so it turns with it and the streets do not.
    ...(principles ? { principles: { ...principles, layout: { ...principles.layout, grid: { ...grid!, ...(typeof grid!.orientation === 'number' ? { orientation: f.bearing(grid!.orientation * DEG) / DEG } : {}), east: f.bearing(0) } } } } : {}),
    ...(levels ? { levels: { ...levels, ...(levels.low ? { low: f.into([...levels.low]) } : {}), ground: f.ground } } : {}),
  };
}

/** Each item as it was given, where it is as it was given; else what the proposal made of it. */
function own<T extends { id: string }>(made: readonly T[], framed: readonly T[], given: readonly T[], back: <V>(v: V) => V): T[] {
  const at = new Map(framed.map((x, i) => [x.id, i]));
  return made.map((m) => {
    const i = at.get(m.id); if (i === undefined) return back(m);
    const was = framed[i] as Record<string, unknown>, first = given[i] as Record<string, unknown>, out = back(m) as Record<string, unknown>;
    for (const [k, v] of Object.entries(m)) if (k in was && JSON.stringify(v) === JSON.stringify(was[k])) out[k] = first[k];
    return out as T;
  });
}

/** A proposal made in the frame of the site, or in the one given. Without a frame it is made as drawn. */
export function proposedIn(d: ProposeDoc, frame: SiteFrame | null, only: Pt | undefined, propose: (d: ProposeDoc, only?: Pt) => Proposed): Proposed {
  if (!frame) return propose(d, only);
  const f = inFrame(frame), q = into(d, f), r = propose(q, only && f.into(only)), back = <V>(v: V) => f.back(v);
  return {
    ...r, streets: own(r.streets, q.streets, d.streets, back), openSpace: own(r.openSpace, q.openSpace ?? [], d.openSpace ?? [], back), planned: own(r.planned, q.planned ?? [], d.planned ?? [], back),
    ...(r.frames ? { frames: crossed(back(r.frames), f, f.bearingBack) } : {}), frame,
  };
}
