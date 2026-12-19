/**
 * Recognition heuristics for the survey and title constraint review (SPEC
 * section 21). These lists decide what a layer name or a label probably
 * means. They are guesses about how surveyors and CAD operators write things,
 * not planning standards and not law: nothing here sets a width, a distance
 * or a setback that a by-law would. Layer names vary by firm, so every match
 * is shown to the person with its confidence and can be changed.
 *
 * All text is matched upper case, after MTEXT formatting codes are removed.
 */
import type { ConstraintKind } from './types.ts';

/** A layer-name rule. `seed` layers make a constraint out of every polyline on them; the others only help attach labels. */
export interface LayerRule {
  kind: ConstraintKind;
  subKind?: string;
  pattern: RegExp;
  seed: boolean;
  note: string;
}

/** First match wins, so the more specific rules come first. */
export const LAYER_RULES: readonly LayerRule[] = [
  { kind: 'reserve', pattern: /RESERVE|0\.?3M?[-_ ]?RES\b|\bRES[-_ ]?0?3/, seed: true, note: 'Reserves (0.3 m strips) usually have their own layer.' },
  { kind: 'road-widening', pattern: /WIDEN/, seed: true, note: 'Road widening parts.' },
  { kind: 'right-of-way', subKind: 'unopened-road-allowance', pattern: /UNOPENED|ROAD[-_ ]?ALLOW/, seed: true, note: 'Road allowance that has not been opened or assumed.' },
  { kind: 'right-of-way', subKind: 'private-road', pattern: /PRIV[A-Z]*[-_ ]?(ROAD|ROW|R-?O-?W|LANE)/, seed: true, note: 'A private road or private right-of-way.' },
  { kind: 'easement', pattern: /EASE|ESMT|EASMT/, seed: true, note: 'Easements, however abbreviated.' },
  { kind: 'right-of-way', subKind: 'existing-road', pattern: /(^|[-_ ])(ROW|R-?O-?W|RIGHT[-_ ]?OF[-_ ]?WAY)($|[-_ ])/, seed: true, note: 'An existing public right-of-way.' },
  { kind: 'limit-line', subKind: 'top-of-bank', pattern: /\bTOB\b|-TOB|TOB-|TOP[-_ ]?OF[-_ ]?(BANK|SLOPE)/, seed: true, note: 'Top of bank or top of slope.' },
  { kind: 'limit-line', subKind: 'floodplain', pattern: /FLOOD|REGUL|CA[-_ ]?LIMIT|HAZARD|ERODIBLE/, seed: true, note: 'Floodplain, regulation limit or other hazard limit from a conservation authority.' },
  { kind: 'limit-line', subKind: 'dripline', pattern: /DRIP[-_ ]?LINE|TREE[-_ ]?PROT|\bTPZ\b/, seed: true, note: 'Tree dripline or protection zone.' },
  { kind: 'possible-unregistered', subKind: 'utility-corridor', pattern: /HYDRO[-_ ]?(LINE|CORR|OH|OVERHEAD)|UTIL[A-Z]*[-_ ]?CORR|CORRIDOR|PIPELINE|TRANSMISSION|GAS[-_ ]?MAIN/, seed: true, note: 'Hydro, pipeline and other corridors. Whether one is registered is unknown from the layer alone.' },
  { kind: 'possible-unregistered', subKind: 'watercourse', pattern: /WATERCOURSE|CREEK|STREAM|DITCH|DRAIN(AGE)?[-_ ]?CHANNEL/, seed: true, note: 'Watercourses and drainage channels.' },
  { kind: 'encroachment', subKind: 'fence', pattern: /FENCE|HEDGE|(^|[-_ ])WALL($|[-_ ])/, seed: false, note: 'Fence lines. Only a label with an offset makes one an encroachment.' },
  { kind: 'encroachment', subKind: 'structure', pattern: /BLDG|BUILD|STRUCT|HOUSE|GARAGE|SHED/, seed: false, note: 'Structures. Only a label that says they cross the line makes one an encroachment.' },
];

/** Layers whose linework never takes a label: annotation, borders, topography. */
export const NOT_A_TARGET_LAYER = /TEXT|ANNO|DIM|TITLE|NOTE|GRID|VIEWPORT|DEFPOINTS|HATCH|BORDER|FRAME|LEGEND|NORTH|SCALE|CONTOUR|CONT[-_]|SPOT|TOPO[-_ ]?PT|ELEV|\bTIN\b|\bDTM\b|TREE|NODE/;

/** The property boundary and lot layers. A label is never tied to the boundary itself, or every label inside a lot would be. */
export const BOUNDARY_LAYER = /^(?:[A-Z]-)?(PROP|PROPERTY|BOUNDARY|BNDY|PL|PLINE|LOT|LOTS|PARCEL|PARCELS|SITE|SURVEY)([-_ ].*)?$|BOUNDARY|BNDY|PARCEL|PROP[-_ ]?LINE|LOT[-_ ]?LINE/;

/** A label belongs to a line or area no farther than this (m). A guess at how far a surveyor sets a label from its line. */
export const ASSOCIATION_RADIUS_M = 15;

/** A label whose own kind has a shape on a matching layer may reach that far (times the radius) to find it: the layer and the label agree on what it is. */
export const SAME_KIND_REACH_FACTOR = 3;

/** Inside this share of the whole drawing's area, a label that sits inside a closed shape belongs to it. Larger shapes are lots or sites, not strips. */
export const CONTAINMENT_MAX_AREA_SHARE = 0.25;

/** A possible unregistered constraint within this distance (m) of a registered one is taken as the same corridor. */
export const COVERED_DISTANCE_M = 1;

/** Width (m) taken for a reserve drawn as a line when its label states none. The usual 0.3 m reserve; a recognition default, not a standard. */
export const RESERVE_FALLBACK_WIDTH_M = 0.3;

/** Labels shorter than this are skipped. */
export const MIN_LABEL_LENGTH = 3;

export interface TextRule {
  kind: ConstraintKind;
  subKind?: string;
  pattern: RegExp;
  note: string;
}

/** First match wins. Easement comes before right-of-way so "RIGHT-OF-WAY EASEMENT" reads as an easement. */
export const TEXT_RULES: readonly TextRule[] = [
  { kind: 'reserve', pattern: /\bRESERVES?\b|\b0?\.30?\s*M\s*RES\b\.?/, note: '"0.3 m RESERVE", "RESERVE".' },
  { kind: 'road-widening', pattern: /\bWIDENING\b|\bROAD\s+WIDEN/, note: '"ROAD WIDENING", "WIDENING".' },
  { kind: 'right-of-way', subKind: 'unopened-road-allowance', pattern: /\bUNOPENED\s+(?:ROAD\s+)?ALLOWANCE\b|\b(?:ORIGINAL\s+)?ROAD\s+ALLOWANCE\b/, note: 'Unopened or original road allowance.' },
  { kind: 'right-of-way', subKind: 'private-road', pattern: /\bPRIVATE\s+(?:ROAD|LANE|R\.?\s?O\.?\s?W\b\.?|RIGHT[- ]OF[- ]WAY)/, note: 'Private road or private right-of-way.' },
  { kind: 'easement', pattern: /\bEASEMENTS?\b|\bESMTS?\b\.?|\bEASMT\b/, note: '"EASEMENT", "ESMT", "EASMT".' },
  { kind: 'right-of-way', subKind: 'existing-road', pattern: /\bR\.\s?O\.\s?W\b\.?|\bRIGHT[- ]OF[- ]WAY\b|\bEXISTING\s+ROW\b/, note: '"R.O.W.", "RIGHT OF WAY".' },
  { kind: 'encroachment', subKind: 'fence', pattern: /\b(?:FENCE|HEDGE)\b[^0-9]{0,24}\d|\bENCROACH(?:ES|ING|MENT|MENTS)?\b/, note: 'A fence with a distance, or the word encroachment.' },
  { kind: 'encroachment', subKind: 'structure', pattern: /\b(?:BLDG|BUILDING|GARAGE|SHED|DECK|PORCH|STRUCTURE|WALL)\b[^0-9]{0,24}\d.*\b(?:LINE|P\.?\s?L\.?|BOUNDARY)\b|\bOVER\s+(?:THE\s+)?(?:LINE|P\.?\s?L\b\.?)/, note: 'A structure with a distance to the line, or "OVER LINE".' },
  { kind: 'limit-line', subKind: 'top-of-bank', pattern: /\bTOP\s+OF\s+(?:BANK|SLOPE)\b|\bTOB\b/, note: 'Top of bank or slope.' },
  { kind: 'limit-line', subKind: 'floodplain', pattern: /\bFLOOD(?:PLAIN|LINE|\s+LINE|\s+LIMIT|\s+HAZARD|\s+ELEVATION)?\b|\bREGULAT(?:ION|ORY)\s+(?:LIMIT|LINE|FLOOD)\b|\bCONSERVATION\s+AUTHORITY\b|\bERODIBLE\b/, note: 'Floodplain and regulation limits.' },
  { kind: 'limit-line', subKind: 'dripline', pattern: /\bDRIP\s?LINE\b|\bTREE\s+PROTECTION\s+ZONE\b|\bTPZ\b/, note: 'Dripline or tree protection zone.' },
  { kind: 'possible-unregistered', subKind: 'utility-corridor', pattern: /\bHYDRO\s+(?:LINES?|CORRIDOR|WIRES?)\b|\bOVERHEAD\s+(?:WIRES?|HYDRO|LINES?)\b|\bTRANSMISSION\s+LINE\b|\bUTILITY\s+CORRIDOR\b|\bPIPELINE\b|\bGAS\s+MAIN\b/, note: 'Overhead and buried utility corridors.' },
  { kind: 'possible-unregistered', subKind: 'watercourse', pattern: /\bWATERCOURSE\b|\bCREEK\b|\bSTREAM\b|\bDITCH\b/, note: 'Watercourses.' },
];

/**
 * Instrument number: "INST. NO. AB123456", "INSTRUMENT AB123456", "INST No 1234567".
 * The captured value is kept as written. Real instrument numbers have registry-specific shapes,
 * so the pattern only asks for three or more letters, digits or hyphens after the words.
 */
export const INSTRUMENT_PATTERN = /\b(?:INSTRUMENT|INSTR?\.?)(?=[\s.:#])\s*(?:NO\.?|NUMBER|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{2,})/;

/** "PART 3", "PARTS 1 AND 2", "PTS 1, 2". Reference plans number their parts. */
export const PART_PATTERN = /\b(?:PARTS?|PTS?\.?)\s+(\d{1,3}(?:\s*(?:,|AND|&|TO)\s*\d{1,3})*)\b/;

/** A reference plan: the land registry division number then R, a hyphen and the plan number ("66R-00000", "4R-00000", "43R-00000"). */
export const PLAN_PATTERN = /\b(\d{1,2}R)\s?-\s?(\d{1,6})\b/;

/** A distance in metres: "0.3 m", "3.0m", "6 METRES". Feet are not read. */
export const METRES_PATTERN = /(\d+(?:\.\d+)?)\s*(?:M\b|METRES?\b|METERS?\b)/;

/** Directions of an offset label. */
const DIRECTIONS = 'NORTH|SOUTH|EAST|WEST|N|S|E|W|NE|NW|SE|SW|NORTHEAST|NORTHWEST|SOUTHEAST|SOUTHWEST';

/** "FENCE 0.4 m NORTH OF LINE", "BLDG 0.2 M E OF P.L.". Groups: subject, distance, direction. */
export const OFFSET_PATTERN = new RegExp(
  `\\b(FENCE|HEDGE|WALL|BLDG|BUILDING|GARAGE|SHED|DECK|PORCH|STRUCTURE)\\b[^0-9]{0,24}?(\\d+(?:\\.\\d+)?)\\s*(?:M\\b|METRES?\\b)?\\s*(${DIRECTIONS})\\b\\s*(?:OF|FROM)\\s+(?:THE\\s+)?(?:LINE|P\\.?\\s?L\\.?|PROPERTY\\s+LINE|LOT\\s+LINE|BOUNDARY)`,
);

/** "FENCE 0.4 m OVER", "BLDG OVER LINE 0.2 m": over the line, no direction. Groups: subject, distance. */
export const OVER_PATTERN = /\b(FENCE|HEDGE|WALL|BLDG|BUILDING|GARAGE|SHED|DECK|PORCH|STRUCTURE)\b[^0-9]{0,24}?(\d+(?:\.\d+)?)\s*(?:M\b|METRES?\b)?\s*(?:OVER|ONTO|ACROSS)\b/;

/** The word that makes a width label: "3.0 m WIDE". */
export const WIDE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:M|METRES?)?\s*WIDE\b/;
