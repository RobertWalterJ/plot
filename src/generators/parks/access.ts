/**
 * Park access check (SPEC 22.1, maintainer's rule): every park block must be
 * reachable from a public right-of-way, by its own frontage on a public street
 * or through a public walkway block that itself fronts a public street.
 * Private roads, rear lanes that are not public, and easements do not count,
 * so the caller passes only public rights-of-way and public walkway blocks.
 *
 * The access width is the design parameter OpenSpaceParams.accessWidth. Where
 * a ruleset supplies a municipal minimum park frontage (`park.frontage.min`)
 * it is used instead, with its citation. Pure: no UI imports.
 */
import { offset, type Polygon, type Pt } from '../../geometry/index.ts';
import { polygonIndex } from '../../geometry/spatial.ts';
import { resolveIfApplicable, type LoadedRuleset, type Violation } from '../../rules/index.ts';
import { lengthInside } from '../../survey/geom.ts';

export interface ParkParcel { id: string; polygon: Polygon; label: string }

export interface ParkAccessInput {
  parks: readonly ParkParcel[];
  /** Public rights-of-way only. */
  publicRow: readonly Polygon[];
  /** Public walkway blocks only. */
  walkways: readonly Polygon[];
  /** Design parameter: street frontage or walkway width a park needs for access (m). */
  accessWidth: number;
  rules?: LoadedRuleset;
}

/** How near a park edge must run to a street or walkway boundary to count as on it (m): a drafting tolerance, not a standard. */
const ON_EDGE = 0.05;

export const PARK_ACCESS_CITATION = {
  document: 'Plot SPEC.md',
  clause: '22.1',
  text: 'Every park block must be reachable from a public right-of-way, either by its own frontage on a public street or through a public walkway block that itself fronts a public street. Private roads, rear lanes that are not public, and easements do not count as access.',
};

/** Length of a polygon's boundary that runs along any of the others (m). */
export function sharedBoundary(p: Polygon, others: readonly Polygon[]): number {
  if (!others.length || p.outer.length < 3) return 0;
  const near = polygonIndex(others).nearPolygon(p);
  if (!near.length) return 0;
  const grown = offset(near, ON_EDGE);
  const ring: Pt[] = [...p.outer, p.outer[0]!];
  return grown.reduce((s, g) => s + lengthInside(ring, g), 0);
}

/** The access a park has: its own public street frontage, or the width it shares with a walkway block that fronts a street. */
export function parkAccess(p: Polygon, publicRow: readonly Polygon[], walkways: readonly Polygon[], need: number): { via: 'street' | 'walkway' | 'none'; width: number } {
  const own = sharedBoundary(p, publicRow);
  if (own >= need) return { via: 'street', width: own };
  let best = 0;
  for (const w of walkways) {
    if (sharedBoundary(w, publicRow) < need) continue;
    best = Math.max(best, sharedBoundary(p, [w]));
  }
  if (best >= need) return { via: 'walkway', width: best };
  return { via: 'none', width: Math.max(own, best) };
}

/** A violation for each park with no public access path, with its geometryRef. */
export function checkParkAccess(input: ParkAccessInput): Violation[] {
  const rule = input.rules?.rules.has('park.frontage.min') ? resolveIfApplicable(input.rules, 'park.frontage.min', {}) : null;
  const need = rule?.value ?? input.accessWidth;
  const out: Violation[] = [];
  for (const park of input.parks) {
    const a = parkAccess(park.polygon, input.publicRow, input.walkways, need);
    if (a.via !== 'none') continue;
    out.push({
      ruleId: rule?.ruleId ?? 'design.park.publicAccess',
      title: `${park.label}: no public access (no public street frontage and no public walkway to one)`,
      citation: rule?.citation ?? PARK_ACCESS_CITATION,
      comparator: 'min', unit: 'm', required: need, provided: a.width, delta: a.width - need, geometryRef: park.id,
    });
  }
  return out;
}

export const CONSERVATION_ACCESS_CITATION = {
  document: 'Plot SPEC.md',
  clause: '22.1',
  text: 'Every conservation, natural heritage or environmental protection block needs public access: street frontage of at least the conservation access width, or a public walkway block of that width to a public street. The width is a design default (OpenSpaceParams.conservationAccessWidth), not a standard; no other frontage, width or shape rule applies unless a ruleset supplies one.',
};

/** The `design.conservation.access` check: a violation for each conservation block with neither the frontage nor a walkway. */
export function checkConservationAccess(input: { blocks: readonly ParkParcel[]; publicRow: readonly Polygon[]; walkways: readonly Polygon[]; accessWidth: number }): Violation[] {
  const need = input.accessWidth;
  return input.blocks.flatMap((b) => {
    const a = parkAccess(b.polygon, input.publicRow, input.walkways, need);
    if (a.via !== 'none') return [];
    return [{
      ruleId: 'design.conservation.access',
      title: `${b.label}: no public access (less than the access width of street frontage, and no public walkway to a street)`,
      citation: CONSERVATION_ACCESS_CITATION,
      comparator: 'min' as const, unit: 'm' as const, required: need, provided: a.width, delta: a.width - need, geometryRef: b.id,
    }];
  });
}
