import { proposeGrid } from '../principles/streets.ts';
import { solverAccess } from './access.ts';
import { proposeCrescents, proposeCurvilinear, type ClassSpec } from '../principles/curvilinear.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { lineLength } from '../geometry/index.ts';
import { resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';
import type { PatternPreset } from '../principles/presets.ts';
import { newId } from '../core/zones.ts';
import { polygon, type Pt } from '../geometry/index.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc, LotMix, Principles, Street } from './docmodel.ts';

/**
 * What applying a pattern preset changes, as one patch (so one undo step):
 * the mix shares, the frontage choice, block length, walkway width, open
 * space share, TOD settings and the grid spacing. Typologies the preset does
 * not name get a share of 0. 'minimum' frontage clears each target so lots
 * are cut at the by-law minimum; 'design' leaves the user's targets alone.
 */
export function applyPattern(doc: Pick<Doc, 'lotMix' | 'principles'>, p: PatternPreset): Pick<Doc, 'lotMix' | 'principles'> {
  const mix: LotMix = {
    ...doc.lotMix,
    typologies: doc.lotMix.typologies.map((t) => {
      const next = { ...t, share: p.mix[t.id] ?? 0 };
      if (p.frontage === 'minimum') delete next.targetFrontage;
      return next;
    }),
  };
  const pr = doc.principles;
  const principles: Principles = {
    ...pr,
    pattern: p.id,
    grid: { spacingX: p.streets.spacing[0], spacingY: p.streets.spacing[1], angle: p.streets.angle ?? 0 },
    midblock: { on: true, maxBlockLength: p.maxBlockLength, walkwayWidth: p.walkwayWidth },
    cluster: { on: p.openSpaceShare !== undefined, share: p.openSpaceShare ?? pr.cluster.share },
    tod: p.tod
      ? { ...pr.tod, on: true, coreDistance: p.tod.coreDistance, edgeDistance: p.tod.edgeDistance, apartmentDistance: p.tod.apartmentDistance ?? null, coreMix: { ...p.tod.coreMix }, edgeMix: { ...p.tod.edgeMix } }
      : { ...pr.tod, on: false },
    metrics: { walkshedRadii: [...p.metrics.walkshedRadii], parkRadius: p.metrics.parkRadius },
  };
  return { lotMix: mix, principles };
}

/** A grid proposal as editable streets, with fresh ids so it can be added to existing streets. */
export function gridStreets(boundary: readonly Pt[], g: Principles['grid'], roadClass: string): Street[] {
  if (boundary.length < 3) return [];
  return proposeGrid({ site: polygon([...boundary]), spacing: [g.spacingX, g.spacingY], angle: g.angle, roadClass })
    .map((c) => ({ id: newId('s'), points: c.points, roadClass: c.roadClass }));
}

/** Immutable section patch for the principles panel. */
export function patchPrinciples<K extends Exclude<keyof Principles, 'pattern'>>(p: Principles, section: K, patch: Partial<Principles[K]>): Principles {
  return { ...p, [section]: { ...p[section], ...patch } };
}

const pickClass = (names: readonly string[], classes: readonly string[]) => names.find((n) => classes.includes(n)) ?? classes[0] ?? '';

/** The ruleset's right-of-way width for a class, or null when the ruleset has none for it. */
const rowWidth = (rules: LoadedRuleset, roadClass: string) => resolveIfApplicable(rules, 'road.row.width', { roadClass })?.value ?? null;

/**
 * Curved street proposals for a pattern preset: a collector with crescents and
 * courts ('curvilinear'), or crescents along an existing street ('crescent').
 * Widths and the turning circle radius come from the ruleset; the rest are the
 * preset's design defaults. Returns streets with fresh ids, or notes saying why none fit.
 */
export function curvedStreets(
  doc: Pick<Doc, 'boundary' | 'streets' | 'maxLotDepth'> & Partial<Pick<Doc, 'accessPoints'>>, p: PatternPreset, rules: LoadedRuleset, classes: readonly string[], parentId?: string,
): { streets: Street[]; notes: string[] } {
  const c = p.curve;
  if (!c || doc.boundary.length < 3) return { streets: [], notes: ['Load a site first.'] };
  const collector: ClassSpec = { roadClass: pickClass(c.roadClasses.collector, classes), width: 0, minRadius: c.minRadius.collector };
  const local: ClassSpec = { roadClass: pickClass(c.roadClasses.local, classes), width: 0, minRadius: c.minRadius.local };
  const cw = rowWidth(rules, collector.roadClass), lw = rowWidth(rules, local.roadClass);
  if (cw === null || lw === null) return { streets: [], notes: ['The road standards have no right-of-way width for these road classes.'] };
  collector.width = cw; local.width = lw;
  const lotDepth = Math.min(c.lotDepth, doc.maxLotDepth ?? Infinity);
  const bulb = resolveIfApplicable(rules, 'road.culdesac.radius.streetline', { roadClass: local.roadClass });
  const site = polygon([...doc.boundary]);
  const toStreets = (cs: { points: Pt[]; roadClass: string; corner?: number; culDeSac?: boolean }[]): Street[] =>
    cs.map((x) => ({ id: newId('s'), points: x.points, roadClass: x.roadClass, ...(x.corner ? { corner: x.corner } : {}), ...(x.culDeSac ? { culDeSac: true } : {}) }));
  if (p.streets.kind === 'crescent') {
    const parent = doc.streets.find((s) => s.id === parentId) ?? [...doc.streets].sort((a, b) => lineLength(b.points) - lineLength(a.points))[0];
    if (!parent) return { streets: [], notes: ['Draw a street first; crescents loop off an existing street.'] };
    const pw = rowWidth(rules, parent.roadClass) ?? cw;
    const smooth = filletPolyline(parent.points, parent.corner ?? DEFAULTS.cornerRadius);
    const r = proposeCrescents({ site, parent: smooth, parentWidth: pw, spacing: c.spacing, lotDepth, local, avoid: doc.streets.filter((s) => s.id !== parent.id).map((s) => s.points) });
    return { streets: toStreets(r.centrelines), notes: r.notes };
  }
  // Only confirmed access points reach the solver (SPEC 4.4); suggestions are never stored in the project.
  const accessPoints = solverAccess(doc.accessPoints ?? [], doc.boundary);
  const r = proposeCurvilinear({ site, collector, local, lotDepth, spacing: c.spacing, courtLength: c.courtLength, bulbRadius: bulb?.value ?? 0, sway: c.sway, ...(accessPoints.length ? { accessPoints } : {}) });
  return { streets: toStreets(r.centrelines), notes: bulb ? r.notes : [...r.notes, 'No turning circle standard is loaded, so court ends stay square.'] };
}
