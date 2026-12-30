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
/** 'lots': keep the lots and let grading deal with the slope; 'balanced'; 'land': follow the land. */
export type SlopeChoice = 'lots' | 'balanced' | 'land';

export interface LayoutSettings {
  /** 'hierarchy': through streets, then crescents, then courts; 'grid'; 'cluster'. */
  style: 'hierarchy' | 'grid' | 'cluster';
  /** Loops and courts laid out from the edges of the site in, off a main street between the ways in, or both and the better kept (SPEC 6.22). */
  lead: 'best' | 'edges' | 'main';
  /** Least distance along a street between junctions on opposite sides that do not line up (m). */
  junctionSpacing: number;
  /** On sloping ground, how much frontage the streets give up to run less steeply (SPEC Phase 16). */
  slope: SlopeChoice;
  grid: { blockLength: number; orientation: 'site' | 'east-west' | number; tolerance: number; /** Which way east is (radians) in the site's own frame. Set while streets are worked out, never by a person (SPEC 26.15). */ east?: number };
  cluster: { openSpaceShare: number; featureSetback: number; groupGap: number };
}

export const LAYOUT_DEFAULTS = (data as unknown as { layout: LayoutSettings }).layout;

/** Lot widths, depths and lanes that suit one way of placing houses (SPEC section 8): precedents with a source, never standards. */
export interface HouseStyle {
  id: string;
  label: string;
  description: string;
  source: string;
  lanes: boolean;
  /** The street style it is made for, where it needs one. */
  streets?: LayoutSettings['style'];
  /** Shares by typology; left out, the mix stays as it is. */
  mix?: Mix;
  /** Lot width and depth by typology (m). A typology with no width takes the by-law minimum. */
  frontage: Record<string, number>;
  depth: Record<string, number>;
}
export const HOUSE_STYLES = (data as unknown as { houseStyles: HouseStyle[] }).houseStyles;

export const findPattern = (id: string) => PATTERN_PRESETS.find((p) => p.id === id);
