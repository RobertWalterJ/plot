/**
 * Right-of-way widths the person sets for one street, in place of the width its class has in the road standards (SPEC 6.14).
 * The street keeps its class and its centreline. The width is an assumption of the plan until someone confirms it, so it
 * carries where it came from, and what it does to the land is worked out from the shapes and never from length times width.
 */
import { streetLabel } from './streetFaults.ts';
import { bufferLine, intersection, polygon, polygonArea, totalArea, union, type Polygon } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import { DEFAULTS } from './defaults.ts';
import { BLOCK_LABELS } from './brief.ts';
import type { Doc, Street } from './docmodel.ts';

/** The least and most a width can be set to (m). Limits on typing, not standards. */
export const WIDTH_LIMITS = { min: 4, max: 80 } as const;
export const cleanWidth = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= WIDTH_LIMITS.min && v <= WIDTH_LIMITS.max ? v : undefined);

/** The ruleset's right-of-way width for a class, or null when the ruleset has none for it. */
export const rowWidth = (rules: LoadedRuleset, roadClass: string): number | null => resolveIfApplicable(rules, 'road.row.width', { roadClass })?.value ?? null;

export type WidthOf = (s: Pick<Street, 'roadClass' | 'width'>) => number;
/** The width of one street: its own where the person set one, else its class's. */
export const streetWidth = (rules: LoadedRuleset, s: Pick<Street, 'roadClass' | 'width'>): number | null => s.width ?? rowWidth(rules, s.roadClass);

/** A street's right-of-way at a width (m), with its corners rounded as drawn. */
export const rowOfStreet = (s: Pick<Street, 'points' | 'corner'>, width: number): Polygon[] => bufferLine(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), width / 2);

/**
 * How much more right-of-way the plan has because of the widths set (m²): less than none where they are narrower. Both
 * sums are the joined, clipped streets, so land under a crossing counts once and nothing outside the site counts.
 */
export function landForWidths(site: Polygon, roads: Pick<RoadResult, 'roads'>, set: readonly Pick<Street, 'id' | 'width'>[], classWidth: (roadClass: string) => number | null, only?: string): number {
  const own = new Set(set.filter((s) => s.width !== undefined && (!only || s.id === only)).map((s) => s.id));
  const mine = roads.roads.filter((r) => own.has(r.id) && classWidth(r.roadClass) !== null);
  if (!mine.length) return 0;
  const rest = roads.roads.filter((r) => !mine.includes(r)).flatMap((r) => r.row);
  const at = (w: (r: (typeof mine)[number]) => number) => totalArea(intersection(union([...rest, ...mine.flatMap((r) => bufferLine(r.centreline, w(r) / 2))]), [site]));
  return at((r) => r.width) - at((r) => classWidth(r.roadClass)!);
}

/** Overlaps smaller than this are rounding (m²). */
const MEETS = 1;
/** Fixed blocks a fixed street's right-of-way covers part of. Neither gives way unasked. */
export function rowOverlaps(doc: Pick<Doc, 'streets' | 'planned'>, width: WidthOf, only?: string): { street: string; label: string; block: string; area: number }[] {
  const rows = doc.streets.flatMap((s) => (s.keep && (!only || s.id === only) ? [{ id: s.id, label: streetLabel(doc.streets, s.id), row: rowOfStreet(s, width(s)) }] : []));
  return doc.planned.flatMap((b) => (b.keep ? rows.flatMap((r) => { const area = totalArea(intersection([polygon([...b.ring])], r.row)); return area > MEETS && polygonArea(polygon([...b.ring])) > 0 ? [{ street: r.id, label: r.label, block: BLOCK_LABELS[b.use], area }] : []; }) : []));
}

const m = (v: number) => `${Math.round(v * 100) / 100} m`;
/** What a street's own width is beside its class's. */
export function widthText(s: Pick<Street, 'width'>, classWidth: number | null): string {
  if (s.width === undefined) return '';
  if (classWidth === null) return 'The road standards in use give no width for this class.';
  const more = s.width - classWidth;
  return Math.abs(more) < 0.005 ? `The same as the road standards for this class (${m(classWidth)}).` : `${m(Math.abs(more))} ${more > 0 ? 'wider' : 'narrower'} than the road standards for this class (${m(classWidth)}).`;
}
