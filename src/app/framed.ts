/**
 * The street proposal made in the site's own frame (SPEC 26.15): what the person drew is taken into the frame, the streets are
 * worked out there, and what comes back is on the ground again. Everything that has a place moves together. What has a
 * direction but no place is named here, one by one: the bearing asked of a grid, the ground under the site, and the record
 * of a neighbourhood's cross streets. A place the proposal left alone comes back as the person's own number, to the last digit.
 */
import { framedRing, inFrame, siteFrame, type InFrame, type SiteFrame } from '../geometry/siteFrame.ts';
import type { Pt } from '../geometry/index.ts';
import type { NeighbourhoodFrame } from '../principles/sharedGrid.ts';
import type { ProposeDoc, Proposed } from './pattern.ts';

/** The places that settle a frame where the land alone does not: ways in, and what the person fixed. */
const marksOf = (d: ProposeDoc): Pt[] => [...(d.accessPoints ?? []).map((a) => a.at), ...d.streets.filter((s) => s.keep).flatMap((s) => s.points), ...(d.planned ?? []).filter((b) => b.keep).flatMap((b) => b.ring), ...(d.openSpace ?? []).filter((o) => o.source === 'user').flatMap((o) => o.ring)];
export const frameFor = (d: ProposeDoc): SiteFrame | null => siteFrame(d.boundary, marksOf(d));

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
