/**
 * Pattern presets (SPEC section 8), loaded from patterns/presets.json. The
 * values there are design defaults, never standards.
 */
import data from '../../patterns/presets.json' with { type: 'json' };
import type { Mix } from './tod.ts';

export interface PatternPreset {
  id: string;
  label: string;
  description: string;
  streets: { spacing: [number, number]; roadClass: string; angle?: number; kind?: 'grid' | 'curvilinear' | 'crescent' };
  /** Design defaults for the curved patterns. None of these is a standard. */
  curve?: {
    /** Distance along the collector between side streets, or between crescents (m). */
    spacing: number;
    courtLength: number;
    /** Sideways swing of the collector as a fraction of the distance between its bends. */
    sway: number;
    /** The tightest curve the proposal draws, per role (m). */
    minRadius: { collector: number; local: number };
    /** Road class names to try for each role, in order, matched against the engineering ruleset. */
    roadClasses: { collector: string[]; local: string[] };
  };
  maxBlockLength: number;
  walkwayWidth: number;
  mix: Mix;
  /** 'minimum': lots at the by-law minimum frontage; 'design': the typology's own target. */
  frontage: 'minimum' | 'design';
  openSpaceShare?: number;
  tod?: { coreDistance: number; edgeDistance: number; apartmentDistance?: number; coreMix: Mix; edgeMix: Mix };
  metrics: { walkshedRadii: number[]; parkRadius: number };
}

export const PATTERN_PRESETS = data.presets as unknown as PatternPreset[];

/** Street layout style settings (SPEC 6.1, 22.5): design defaults and observations, never standards. */
export interface LayoutSettings {
  /** 'hierarchy': through streets, then crescents, then courts; 'grid'; 'cluster'. */
  style: 'hierarchy' | 'grid' | 'cluster';
  /** Least distance along a street between junctions on opposite sides that do not line up (m). */
  junctionSpacing: number;
  grid: { blockLength: number; orientation: 'site' | 'east-west' | number; tolerance: number };
  cluster: { openSpaceShare: number; featureSetback: number; groupGap: number };
}

export const LAYOUT_DEFAULTS = (data as unknown as { layout: LayoutSettings }).layout;

export const findPattern = (id: string) => PATTERN_PRESETS.find((p) => p.id === id);
