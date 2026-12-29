/**
 * Land the plan keeps open, and why (SPEC 6.16). Every street style keeps off all of it. What differs is who has said so:
 * a rule, an approval, a study still to come, or the person's own choice. Each is counted apart, so a choice never reads
 * as a requirement. No share of the site is assumed.
 */
import { streetLabel } from './streetFaults.ts';
import { parkAccess } from '../generators/parks/access.ts';
import { DEFAULT_OPEN_SPACE_PARAMS } from '../generators/lots/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { difference, intersection, polygon, totalArea, union, type Polygon, type Ring } from '../geometry/index.ts';
import type { Doc, ReservedOpenSpace, Standing } from './docmodel.ts';

/** In the order that counts where two overlap: what a rule or an approval holds is never counted as a choice. */
export const STANDINGS: readonly Standing[] = ['required', 'approved', 'study', 'chosen'];
export const STANDING_LABEL: Record<Standing, string> = {
  required: 'Must be kept', approved: 'Protected by an approval', study: 'Needs study', chosen: 'Kept by choice',
};
export const STANDING_NOTE: Record<Standing, string> = {
  required: 'A law, policy or by-law keeps it open.', approved: 'An approval, agreement or easement already protects it.',
  study: 'Kept clear until a study says how much must stay.', chosen: 'Nothing found requires it. You can release it at any time.',
};

type Kept = Pick<ReservedOpenSpace, 'use' | 'source' | 'hazard' | 'standing'>;
/** Natural land the person or the natural hazards keep, as opposed to parks and what the cluster style makes. */
export const isKept = (o: Kept) => o.source === 'user' && o.use === 'conservation';
export const standingOf = (o: Kept): Standing => o.standing ?? (o.hazard ? 'required' : 'chosen');

export interface KeptShare { standing: Standing; area: number; pieces: number }
export interface KeptReport {
  /** One for each standing in use. Land is counted once. */
  shares: KeptShare[];
  total: number;
  /** Land kept by choice, as a share of the land nothing else holds. */
  chosenShare: number;
  /** What to settle or put right. */
  notes: { id: string; level: 'warn' | 'ask'; text: string; street?: string; ring?: Ring }[];
}

type KeptDoc = Pick<Doc, 'boundary' | 'openSpace' | 'streets'>;
const m2 = (a: number) => `${Math.round(a).toLocaleString('en-CA')} m\u00b2`;
/** Names for the pieces the person kept by hand, in the order of the list. */
export const keptPieces = (open: readonly ReservedOpenSpace[]) => open.filter((o) => isKept(o) && !o.hazard).map((o, i) => ({ o, label: `Kept land ${i + 1}` }));

export function keptReport(doc: KeptDoc, roads: Pick<RoadResult, 'roads' | 'row'> | null, walkways: readonly Polygon[] = []): KeptReport | null {
  const all = doc.openSpace.filter(isKept);
  if (!all.length || doc.boundary.length < 3) return null;
  const site = [polygon([...doc.boundary])], shares: KeptShare[] = [];
  let taken: Polygon[] = [];
  for (const standing of STANDINGS) {
    const own = all.filter((o) => standingOf(o) === standing);
    if (!own.length) continue;
    const land = intersection(union(own.map((o) => polygon([...o.ring]))), site);
    shares.push({ standing, area: totalArea(taken.length ? difference(land, taken) : land), pieces: own.length });
    taken = union([...taken, ...land]);
  }
  const area = (s: Standing) => shares.find((x) => x.standing === s)?.area ?? 0, rest = totalArea(site) - area('required') - area('approved') - area('study');
  const notes: KeptReport['notes'] = [], pieces = keptPieces(doc.openSpace);
  // Land the natural hazards keep has its own check of the streets on it (SPEC 6.11).
  for (const { o, label } of pieces) {
    const land = [polygon([...o.ring])], standing = standingOf(o);
    for (const r of roads?.roads ?? []) {
      const over = totalArea(intersection(r.row, land)), n = doc.streets.findIndex((s) => s.id === r.id);
      if (over > 0.5) notes.push({ id: `street-${o.id}-${r.id}`, level: 'warn', ...(n >= 0 ? { street: r.id } : {}), ring: o.ring, text: `${n >= 0 ? streetLabel(doc.streets, r.id) : 'A street'} takes ${m2(over)} of ${label.toLowerCase()}. Move the street, propose the streets again, or change the land.` });
    }
    if (standing === 'study') notes.push({ id: `study-${o.id}`, level: 'ask', ring: o.ring, text: `${label} needs study${o.why ? `: ${o.why}` : '. Say which study'}.` });
    if ((standing === 'required' || standing === 'approved') && !o.why) notes.push({ id: `why-${o.id}`, level: 'ask', ring: o.ring, text: `${label}: say which ${standing === 'required' ? 'law, policy or by-law requires it' : 'approval, agreement or easement protects it'}.` });
    if (roads && parkAccess(land[0]!, roads.row, walkways, DEFAULT_OPEN_SPACE_PARAMS.conservationAccessWidth).via === 'none') notes.push({ id: `reach-${o.id}`, level: 'ask', ring: o.ring, text: `No street or public walkway reaches ${label.toLowerCase()}. That can be right for sensitive land. Say who will own it and how they will get in.` });
  }
  return { shares, total: totalArea(taken), chosenShare: rest > 0 ? area('chosen') / rest : 0, notes };
}

const ha = (a: number) => `${(a / 10_000).toFixed(2)} ha`;
export const shareText = (s: KeptShare) => `${STANDING_LABEL[s.standing]}: ${ha(s.area)}`;
/** One line for a sheet. */
export const keptNote = (r: KeptReport | null): string[] => (r ? [`Land kept open: ${r.shares.map((s) => `${STANDING_LABEL[s.standing].toLowerCase()} ${ha(s.area)}`).join('; ')}.`] : []);
