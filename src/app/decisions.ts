/**
 * How settled each street, block, use and piece of land is (SPEC 6.10): fixed, preferred, open or unknown. What the
 * person draws or keeps is fixed, a star is preferred, and what Plot proposed is open, until they say otherwise.
 */
import { bufferLine, centroid, intersection, pointInPolygon, polygon, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import type { BlockAsk } from '../principles/blocks.ts';
import type { SiteAccess } from './access.ts';
import { BLOCK_LABELS, type PlannedBlock } from './brief.ts';
import { decisionOf, type Decision, type Marked } from './decisionMarks.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc, Street } from './docmodel.ts';
import { pointLabel } from './planPoints.ts';

/** Least overlap that counts as meeting (m2). */
const MEETS = 1;

/**
 * The project with what stays marked as kept, for one drawing of the plan. A preferred street or block stays unless
 * something fixed is in its way: a fixed block or street, reserved land, or land streets stay off. A street that only
 * crosses a fixed street stays. A preferred block also gives way to a preferred street that stays.
 */
export function holdPreferred<T extends Pick<Doc, 'streets'> & Partial<Pick<Doc, 'planned' | 'openSpace'>>>(doc: T, width: (roadClass: string) => number, land: readonly Polygon[]): { doc: T; gone: string[] } {
  const wants = (x: Marked & { keep?: boolean }) => !x.keep && x.mark === 'preferred', streets = doc.streets ?? [], planned = doc.planned ?? [];
  if (!streets.some(wants) && !planned.some(wants)) return { doc, gone: [] };
  const row = (s: Street) => bufferLine(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), width(s.roadClass) / 2);
  const firm = [...planned.filter((b) => b.keep).map((b) => polygon([...b.ring])), ...(doc.openSpace ?? []).filter((o) => o.source === 'user').map((o) => polygon([...o.ring])), ...land];
  const fixed = streets.filter((s) => s.keep).map((s) => ({ row: row(s), w: width(s.roadClass) }));
  const held = streets.map((s) => {
    if (!wants(s)) return s;
    const own = row(s), w = width(s.roadClass);
    return totalArea(intersection(own, firm)) > MEETS || fixed.some((f) => totalArea(intersection(own, f.row)) > 2 * w * f.w) ? s : { ...s, keep: true };
  });
  const rows = held.filter((s) => s.keep).flatMap(row);
  return {
    doc: { ...doc, streets: held, planned: planned.map((b) => (wants(b) && totalArea(intersection([polygon([...b.ring])], [...firm, ...rows])) <= MEETS ? { ...b, keep: true } : b)) },
    gone: streets.flatMap((s, i) => (wants(s) && !held[i]!.keep ? [s.id] : [])),
  };
}

/** What was held for one drawing, as the person has it. */
export const asMarked = <T extends { id: string }>(drawn: readonly T[], own: readonly T[]): T[] => { const was = new Map(own.map((x) => [x.id, x])); return drawn.map((x) => was.get(x.id) ?? x); };

/** Send blocks to where the preferred ones that gave way stood. A block with a star or a place of its own goes there. */
export function toPreferred(asks: readonly BlockAsk[], planned: readonly PlannedBlock[]): BlockAsk[] {
  const out = [...asks];
  for (const p of planned) {
    if (p.keep || p.mark !== 'preferred') continue;
    const i = out.findIndex((a) => a.item === p.item && !a.at);
    if (i >= 0) out[i] = { ...out[i]!, at: centroid(p.ring) };
  }
  return out;
}

/** The blocks placed again, with each preferred one still marked, and what to say of any that could not go back to its place. */
export function carryPreferred(before: readonly PlannedBlock[], after: readonly PlannedBlock[]): { planned: PlannedBlock[]; notes: string[] } {
  const planned = [...after], notes: string[] = [], had = new Set(before.map((b) => b.id)), taken = new Set<number>();
  for (const b of before) {
    if (b.keep || b.mark !== 'preferred') continue;
    const at = centroid(b.ring), far = (i: number) => { const c = centroid(planned[i]!.ring); return Math.hypot(c.x - at.x, c.y - at.y); };
    const i = planned.map((_, k) => k).filter((k) => !taken.has(k) && !had.has(planned[k]!.id) && planned[k]!.item === b.item && planned[k]!.use === b.use).sort((p, q) => far(p) - far(q))[0];
    if (i === undefined) { notes.push(`The preferred block "${BLOCK_LABELS[b.use]}" has no room and is off the plan.`); continue; }
    taken.add(i);
    planned[i] = { ...planned[i]!, mark: 'preferred', ...(b.why ? { why: b.why } : {}) };
    if (!pointInPolygon(at, polygon([...planned[i]!.ring]))) notes.push(`The preferred block "${BLOCK_LABELS[b.use]}" did not fit in the same place. Its middle is now ${Math.round(far(i))} m away.`);
  }
  return { planned, notes };
}

export { DECISION_LABEL, type Decision } from './decisionMarks.ts';
export type DecisionKind = 'street' | 'block' | 'point' | 'land' | 'access';
export interface DecisionRow { kind: DecisionKind; id: string; label: string; state: Decision; why?: string; at: Pt; ring?: readonly Pt[]; line?: readonly Pt[] }

/** What each kind can be: a star says about where, so it is never fixed, and land or an access point the person placed is never open. */
export const DECISION_CHOICES: Record<DecisionKind, readonly Decision[]> = {
  street: ['fixed', 'preferred', 'open', 'unknown'], block: ['fixed', 'preferred', 'open', 'unknown'],
  point: ['preferred', 'unknown'], land: ['fixed', 'unknown'], access: ['fixed', 'unknown'],
};
const LAND = { park: 'Reserved park', landscape: 'Reserved landscape', conservation: 'Natural land' } as const;
const ORDER: readonly Decision[] = ['unknown', 'preferred', 'fixed', 'open'];

/** Everything on the plan with how settled it is: unknown first, then preferred, fixed and open. */
export function decisionsOf(doc: Pick<Doc, 'streets' | 'planned' | 'points' | 'openSpace' | 'accessPoints'>): DecisionRow[] {
  const why = (x: Marked) => (x.why ? { why: x.why } : {}), or = (x: Marked, d: Decision): Decision => (x.mark === 'unknown' ? 'unknown' : d);
  const rows: DecisionRow[] = [
    ...doc.streets.map((s, i): DecisionRow => { const line = filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius); return { kind: 'street', id: s.id, label: `Street ${i + 1}`, state: decisionOf(s), ...why(s), line, at: line[Math.floor(line.length / 2)]! }; }),
    ...doc.planned.map((b): DecisionRow => ({ kind: 'block', id: b.id, label: BLOCK_LABELS[b.use], state: decisionOf(b), ...why(b), ring: b.ring, at: centroid(b.ring) })),
    ...doc.points.map((p): DecisionRow => ({ kind: 'point', id: p.id, label: `${pointLabel(p)}, location`, state: or(p, 'preferred'), ...why(p), at: p.at })),
    ...doc.openSpace.filter((o) => o.source === 'user').map((o): DecisionRow => ({ kind: 'land', id: o.id, label: LAND[o.use], state: or(o, 'fixed'), ...why(o), ring: o.ring, at: centroid(o.ring) })),
    ...doc.accessPoints.map((a: SiteAccess, i): DecisionRow => ({ kind: 'access', id: a.id, label: `Access ${i + 1}`, state: or(a, 'fixed'), ...why(a), at: a.at })),
  ];
  // Two of the same name are told apart by number.
  const n = new Map<string, number>(), all = new Map<string, number>();
  for (const r of rows) all.set(r.label, (all.get(r.label) ?? 0) + 1);
  return rows.map((r) => { if (all.get(r.label) === 1) return r; const k = (n.get(r.label) ?? 0) + 1; n.set(r.label, k); return { ...r, label: `${r.label} ${k}` }; })
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
}

/** What a sheet says of the plan's unsettled parts. */
export function decisionNotes(rows: readonly DecisionRow[]): string[] {
  const list = (d: Decision) => rows.filter((r) => r.state === d).map((r) => `${r.label}${r.why ? ` (${r.why})` : ''}`).join('; ');
  const unknown = list('unknown'), preferred = list('preferred');
  return [...(unknown ? [`To be settled: ${unknown}.`] : []), ...(preferred ? [`Preferred, not final: ${preferred}.`] : [])];
}
