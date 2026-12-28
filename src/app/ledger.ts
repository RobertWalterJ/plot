/** The quiet compliance ledger: one verdict line, violations grouped by rule, each able to jump to its geometry. */
import { centroid, type Polygon, type Pt } from '../geometry/index.ts';
import type { ParkingLayout } from '../generators/parking/types.ts';
import type { Violation } from '../rules/index.ts';
import type { FabricResult } from './subdivide.ts';

export interface LedgerGroup {
  ruleId: string;
  title: string;
  clause: string;
  count: number;
  worst: Violation;
  refs: string[];
}

/** Group violations by rule (not by place), most places first. */
export function groupViolations(violations: readonly Violation[]): LedgerGroup[] {
  const by = new Map<string, LedgerGroup>();
  for (const v of violations) {
    const g = by.get(v.ruleId);
    if (!g) by.set(v.ruleId, { ruleId: v.ruleId, title: v.title, clause: v.citation.clause, count: 1, worst: v, refs: [v.geometryRef] });
    else {
      g.count++;
      g.refs.push(v.geometryRef);
      if (Math.abs(v.delta) > Math.abs(g.worst.delta)) g.worst = v;
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
}

/** action: lots kept for the person to fix by hand or accept (a lone semi-detached lot, a short townhouse row). */
export interface Verdict { pass: number; flex: number; relief: number; action?: number; accepted?: number; review?: number; total: number }

/** Counts of places that pass, pass inside a flex band, need relief, or need the person's action. */
export function lotVerdict(lots: readonly { id: string; status: string; review?: string; accepted?: string }[], flexIds: ReadonlySet<string>): Verdict {
  let pass = 0, flex = 0, relief = 0, action = 0, accepted = 0, review = 0;
  for (const l of lots) {
    if (l.review) review++;
    if (l.status === 'action' && l.accepted) accepted++;
    else if (l.status === 'action') action++;
    else if (l.status === 'relief') relief++;
    else if (flexIds.has(l.id)) flex++;
    else pass++;
  }
  return { pass, flex, relief, ...(action ? { action } : {}), ...(accepted ? { accepted } : {}), ...(review ? { review } : {}), total: lots.length };
}

export const verdictText = (v: Verdict): string =>
  v.total === 0 ? 'NO LOTS YET' : `${v.pass} PASS \u00B7 ${v.flex} FLEX \u00B7 ${v.relief} RELIEF${v.action ? ` \u00B7 ${v.action} TO FIX` : ''}${v.accepted ? ` \u00B7 ${v.accepted} ACCEPTED` : ''}${v.review ? ` \u00B7 ${v.review} TO REVIEW` : ''}`;

/** What a violation's geometryRef points at. */
export type Target =
  | { kind: 'lot'; id: string; points: Pt[] }
  | { kind: 'massing'; index: number; blockId: string; points: Pt[] }
  | { kind: 'stall'; id: string; points: Pt[] }
  | { kind: 'block'; id: string; points: Pt[] }
  | { kind: 'street'; id: string; points: Pt[] };

const ptsOf = (p: Polygon) => p.outer;

export function targetFor(ref: string, fabric: FabricResult | undefined, layout: ParkingLayout | null | undefined, blocks: readonly { id: string; geometry: Polygon }[], streets: readonly { id: string; points: readonly Pt[] }[] = []): Target | null {
  const lot = fabric?.lots.find((l) => l.id === ref);
  if (lot) return { kind: 'lot', id: lot.id, points: ptsOf(lot.polygon) };
  const mi = fabric?.massings.findIndex((m) => m.id === ref) ?? -1;
  if (mi >= 0) return { kind: 'massing', index: mi, blockId: fabric!.massings[mi]!.blockId, points: ptsOf(fabric!.massings[mi]!.polygon) };
  const stall = layout?.stalls.find((s) => s.id === ref);
  if (stall) return { kind: 'stall', id: stall.id, points: stall.ring };
  const block = blocks.find((b) => b.id === ref);
  if (block) return { kind: 'block', id: block.id, points: ptsOf(block.geometry) };
  // A street, or one side of a block, named by its block and the street it faces.
  const street = streets.find((s) => ref.split('+').includes(s.id) || ref.endsWith(`:${s.id}`));
  if (street) return { kind: 'street', id: street.id, points: [...street.points] };
  return null;
}

/** Centre of a target, for anchoring. */
export const targetCentre = (t: Target): Pt => centroid(t.points);

export function boundsOf(points: readonly Pt[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
