/** The rights-of-way and blocks drawn in the site's own frame (SPEC 26.15), so the blocks come in the frame's order. */
import { framedRing, inFrame, type InFrame, type SiteFrame } from '../../geometry/siteFrame.ts';
import type { Alignment } from '../../geometry/alignment.ts';
import { generateRoads, type RoadInput, type RoadResult } from './index.ts';

/** An arc says where it starts and which way it turns as angles, which are not places. */
const grounded = (a: Alignment, f: InFrame): Alignment => ({ elements: a.elements.map((e) => (e.kind === 'arc' ? { ...e, start: f.bearingBack(e.start), sweep: f.mirrored ? -e.sweep : e.sweep } : e)) });

export function generateRoadsIn(input: RoadInput, frame: SiteFrame | null | undefined): RoadResult {
  if (!frame) return generateRoads(input);
  const f = inFrame(frame), { site, centrelines, exclusions, keepOut, stopAt, ...rest } = input;
  const r = f.back(generateRoads({
    ...rest, site: { outer: framedRing(site.outer, f), holes: f.into([...site.holes]) }, centrelines: f.into(centrelines),
    ...(exclusions ? { exclusions: f.into(exclusions) } : {}), ...(keepOut ? { keepOut: f.into(keepOut) } : {}), ...(stopAt ? { stopAt: f.into(stopAt) } : {}),
  }));
  return { ...r, roads: r.roads.map((x) => (x.alignment ? { ...x, alignment: grounded(x.alignment, f) } : x)) };
}
