import { proposeGrid } from '../principles/streets.ts';
import type { PatternPreset } from '../principles/presets.ts';
import { newId } from '../core/zones.ts';
import { polygon, type Pt } from '../geometry/index.ts';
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
