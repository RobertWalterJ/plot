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
  { kind: 'reserve', pattern: /^(?!.*(?:INDIAN|FIRST[-_ ]?NATION|CROWN|NATURE|CONSERV|FOREST|WILDLIFE|PARK|FUND)).*(?:(?:^|[-_ ])RESERVES?(?:$|[-_ ])|0\.?3M?[-_ ]?RES\b|\bRES[-_ ]?0?3)/, seed: true, note: 'Reserves (0.3 m strips) usually have their own layer. A tract name (a reserve of land, a reserve fund) is not one.' },
  { kind: 'road-widening', subKind: 'daylight-triangle', pattern: /DAYLIGHT|SIGHT[-_ ]?TRI|CORNER[-_ ]?ROUND/, seed: true, note: 'Daylight or sight triangles and corner roundings.' },
  { kind: 'road-widening', pattern: /WIDEN/, seed: true, note: 'Road widening parts.' },
  { kind: 'right-of-way', subKind: 'unopened-road-allowance', pattern: /UNOPENED|ROAD[-_ ]?ALLOW/, seed: true, note: 'Road allowance that has not been opened or assumed.' },
  { kind: 'right-of-way', subKind: 'private-road', pattern: /PRIV[A-Z]*[-_ ]?(ROAD|ROW|R-?O-?W|LANE)/, seed: true, note: 'A private road or private right-of-way.' },
  { kind: 'easement', pattern: /EASE|ESMT|EASMT/, seed: true, note: 'Easements, however abbreviated.' },
  { kind: 'right-of-way', subKind: 'existing-road', pattern: /(^|[-_ ])(ROW|R-?O-?W|RIGHT[-_ ]?OF[-_ ]?WAY)($|[-_ ])/, seed: true, note: 'An existing public right-of-way.' },
  { kind: 'limit-line', subKind: 'buffer', pattern: /BUFFER/, seed: true, note: 'A buffer line. Its distance is a standard, read from a ruleset, never from the layer.' },
  { kind: 'limit-line', subKind: 'setback', pattern: /SETBACK/, seed: true, note: 'A setback line drawn on the survey.' },
  { kind: 'limit-line', subKind: 'wetland', pattern: /WETLAND/, seed: true, note: 'A wetland limit.' },
  { kind: 'limit-line', subKind: 'meander-belt', pattern: /MEANDER/, seed: true, note: 'A meander belt.' },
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

/**
 * First match wins. Easement comes before right-of-way so "RIGHT-OF-WAY EASEMENT" reads as an easement.
 * `layerOnly` labels (a bare "0.07S") only attach to a shape on a layer of their own kind; they are too short to trust anywhere else.
 */
export const TEXT_RULES: readonly (TextRule & { layerOnly?: boolean })[] = [
  { kind: 'reserve', pattern: /\b0?\.30?\s*M(?:ETRES?)?\.?\s*RES(?:ERVE)?\b\.?|\bONE\s+FOOT\s+RESERVE\b|(?<!\b(?:INDIAN|NATIONS?|CROWN|NATURE|CONSERVATION|FOREST|GAME|WILDLIFE|PROVINCIAL|NATIONAL|MILITARY|NAVAL|CLERGY|PARK|ECOLOGICAL)\s+)\bRESERVES?\b(?!\s+FUNDS?\b)/, note: '"0.3 m RESERVE", "(0.30M RESERVE)", "ONE FOOT RESERVE", "RESERVE"; not a tract name such as a reserve of land, and not "RESERVE FUND".' },
  { kind: 'road-widening', subKind: 'daylight-triangle', pattern: /\b(?:DAYLIGHT(?:ING)?|SIGHT)\s+TRIANGLES?\b|\bCORNER\s+ROUNDINGS?\b/, note: 'Daylight and sight triangles, corner roundings.' },
  { kind: 'road-widening', pattern: /\bWIDENING\b|\bROAD\s+WIDEN/, note: '"ROAD WIDENING", "WIDENING", "PROPOSED WIDENING".' },
  { kind: 'right-of-way', subKind: 'closed-road', pattern: /\bCLOSED\s+BY\s+BY-?LAW\b|\bSTOPPED\s+UP\s+AND\s+CLOSED\b/, note: 'A road closed by by-law.' },
  { kind: 'right-of-way', subKind: 'public-highway', pattern: /\b(?:ESTABLISHED|DEDICATED|ASSUMED)\s+AS\s+(?:A\s+)?PUBLIC\s+HIGHWAY\b|\bPUBLIC\s+(?:ROAD|HIGHWAY)\s+BY\s+(?:REGISTERED\s+PLAN|BY-?LAW|ORDER-?IN-?COUNCIL)\b|\bBY\s+ORDER-?IN-?COUNCIL\b/, note: 'A public highway or road by by-law, registered plan or order-in-council.' },
  { kind: 'right-of-way', subKind: 'original-road-allowance', pattern: /\bORIGINAL\s+ROAD\s+ALLOWANCE\b/, note: 'Original road allowance (its own sub-kind).' },
  { kind: 'right-of-way', subKind: 'unopened-road-allowance', pattern: /\bUNOPENED\s+(?:ROAD\s+)?ALLOWANCE\b|\bROAD\s+ALLOWANCE\b/, note: 'Unopened road allowance.' },
  { kind: 'right-of-way', subKind: 'private-road', pattern: /\bPRIVATE\s+(?:ROAD|LANE|R\.?\s?O\.?\s?W\b\.?|RIGHT[- ]OF[- ]WAY)/, note: 'Private road or private right-of-way.' },
  { kind: 'easement', subKind: 'right-to-enter', pattern: /\bRIGHT\s+TO\s+ENTER\b/, note: 'A right to enter: an easement-family item.' },
  { kind: 'easement', pattern: /\bEASEMENTS?\b|\bESMTS?\b\.?|\bEASMT\b/, note: '"EASEMENT", "ESMT", "EASMT".' },
  { kind: 'right-of-way', subKind: 'existing-road', pattern: /\bR\.\s?O\.\s?W\b\.?|\bRIGHT[- ]OF[- ]WAY\b|\bEXISTING\s+ROW\b/, note: '"R.O.W.", "RIGHT OF WAY".' },
  { kind: 'encroachment', subKind: 'fence', pattern: /\b(?:FENCE|HEDGE)\b[^0-9]{0,24}\d|\b(?:FENCE|HEDGE)\b.*\bON[- ]LINE\b|\bENCROACH(?:ES|ING|MENT|MENTS)?\b/, note: 'A fence with a distance or "ON LINE", or the word encroachment.' },
  { kind: 'encroachment', subKind: 'fence', pattern: /^\s*\d+(?:\.\d+)?\s*M?\s*(?:NE|NW|SE|SW|N|S|E|W)\s*$|^\s*ON[- ]LINE\s*$/, layerOnly: true, note: 'A bare offset beside a fence: "0.07S", "0.12 N", "ON LINE".' },
  { kind: 'encroachment', subKind: 'structure', pattern: /\b(?:BLDG|BUILDING|GARAGE|SHED|DECK|PORCH|STRUCTURE|WALL)\b[^0-9]{0,24}\d.*\b(?:LINE|P\.?\s?L\.?|BOUNDARY)\b|\bOVER\s+(?:THE\s+)?(?:LINE|P\.?\s?L\b\.?)/, note: 'A structure with a distance to the line, or "OVER LINE".' },
  { kind: 'limit-line', subKind: 'buffer', pattern: /\bBUFFER\b/, note: 'A buffer line, including "TOP OF SLOPE BUFFER". The line only: its distance is a ruleset matter.' },
  { kind: 'limit-line', subKind: 'meander-belt', pattern: /\bMEANDER\s+BELT\b/, note: 'Meander belt.' },
  { kind: 'limit-line', subKind: 'wetland', pattern: /\bWETLANDS?\b/, note: 'Wetland limit.' },
  { kind: 'limit-line', subKind: 'setback', pattern: /\bSETBACK\s+(?:LINE|LIMIT)\b|\bSETBACK\b/, note: 'A setback line drawn on the survey.' },
  { kind: 'limit-line', subKind: 'top-of-bank', pattern: /\bTOP\s+OF\s+(?:BANK|SLOPE)\b|\bTOB\b/, note: 'Top of bank or slope.' },
  { kind: 'limit-line', subKind: 'floodplain', pattern: /\bFLOOD(?:PLAIN|LINE|\s+LINE|\s+LIMIT|\s+HAZARD|\s+ELEVATION)?\b|\bREGULAT(?:ION|ORY)\s+(?:LIMIT|LINE|FLOOD)\b|\bCONSERVATION\s+AUTHORITY\b|\bERODIBLE\b/, note: 'Floodplain and regulation limits.' },
  { kind: 'limit-line', subKind: 'dripline', pattern: /\bDRIP\s?LINE\b|\bTREE\s+PROTECTION\s+ZONE\b|\bTPZ\b/, note: 'Dripline or tree protection zone.' },
  { kind: 'possible-unregistered', subKind: 'utility-corridor', pattern: /\bHYDRO\s+(?:LINES?|CORRIDOR|WIRES?)\b|\bOVERHEAD\s+(?:WIRES?|HYDRO|LINES?)\b|\bTRANSMISSION\s+LINE\b|\bUTILITY\s+CORRIDOR\b|\bPIPELINE\b|\bGAS\s+MAIN\b/, note: 'Overhead and buried utility corridors.' },
  { kind: 'possible-unregistered', subKind: 'watercourse', pattern: /\bWATERCOURSE\b|\bCREEK\b|\bSTREAM\b|\bDITCH\b/, note: 'Watercourses.' },
];

/**
 * Notes that name a constraint only to say it is not shown or not part of the survey
 * ("EASEMENTS, IF ANY, ARE NOT SHOWN"): they describe the drawing, not a constraint on it.
 */
export const NOT_SHOWN_PATTERN = /\b(?:NOT\s+SHOWN|IF\s+ANY|NOT\s+PART\s+OF\s+TH(?:IS|E)\s+SURVEY|NO\s+(?:EASEMENTS?|ENCUMBRANCES?)\s+(?:WERE\s+)?(?:FOUND|SEARCHED|SHOWN))\b/;

/** Layers of title blocks, borders and legends: their text is never a constraint label (tract names, plan-shaped drawing numbers). */
export const TITLE_TEXT_LAYER = /TITLE|BORDER|FRAME|LEGEND|SHEET|TBLK|T-?BLOCK/;

/**
 * Instrument number: "INST. NO. AB000001", "INSTRUMENT AB000001", "INST No 1234567", and lists after the plural,
 * "INST. NOS. AB000001 & AB000002". The captured value is kept as written. Real instrument numbers have
 * registry-specific shapes, so the pattern only asks for three or more letters, digits or hyphens with a digit
 * among them; the prefix letters are never validated. `readInstruments` reads the whole list.
 */
export const INSTRUMENT_PATTERN = /\b(?:INSTRUMENTS?|INSTR?S?\.?)(?=[\s.:#])\s*(?:NOS?\b\.?|NUMBERS?\b|#)?\s*[:#]?\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{2,})/;
const INSTRUMENT_INTRO = /\b(?:INSTRUMENTS?|INSTR?S?\.?)(?=[\s.:#])\s*(?:NOS?\b\.?|NUMBERS?\b|#)?\s*[:#]?\s*/g;
/** A bare instrument after "AS IN", "T/W" or "TOGETHER WITH" only: never free-standing, so lot and drawing numbers are not read as instruments. */
const BARE_INTRO = /\b(?:AS\s+IN|T\/W|TOGETHER\s+WITH)\s+(?!INST)/g;
const INSTRUMENT_TOKEN = /^(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{2,}/;
const LIST_JOIN = /^\s*(?:,|&|\bAND\b)\s*/;

/** Every instrument number in a label, as written, in order, without repeats. */
export function readInstruments(text: string): string[] {
  const out: string[] = [];
  const take = (intro: RegExp, list: boolean) => {
    intro.lastIndex = 0;
    for (let m = intro.exec(text); m; m = intro.exec(text)) {
      let rest = text.slice(m.index + m[0].length);
      for (;;) {
        const t = INSTRUMENT_TOKEN.exec(rest);
        // A plan reference ("66R-00001") or a part is not an instrument.
        if (!t || PLAN_AT_START.test(rest)) break;
        if (!out.includes(t[0])) out.push(t[0]);
        rest = rest.slice(t[0].length);
        const j = LIST_JOIN.exec(rest);
        if (!list || !j) break;
        rest = rest.slice(j[0].length);
      }
    }
  };
  take(INSTRUMENT_INTRO, true);
  take(BARE_INTRO, false);
  return out;
}

/**
 * "PART 3", "PARTS 1 AND 2", "PTS 1, 2". Reference plans number their parts. The look-ahead keeps the digits of a
 * plan number that follows ("PART 1, 99R-00001") out of the part list, and "PART OF LOT 12" is not a part.
 */
export const PART_PATTERN = /\b(?:PARTS?|PTS?\.?)\s+(\d{1,3}(?![\d.]|\s?[RM]\b|\s?[RM]-?\d)(?:\s*(?:,|AND|&|TO)\s*\d{1,3}(?![\d.]|\s?[RM]\b|\s?[RM]-?\d))*)(?![\d.])/;

/** The part numbers of a part reference, in order. */
export const partNumbers = (written: string): string[] => written.split(/\s*(?:,|AND|&|TO)\s*/).map((x) => x.trim()).filter(Boolean);

/**
 * A reference plan: the land registry division number, R, then the plan number, with or without a hyphen or a
 * space ("66R-00001", "66R00001", "9R 1234"). Groups: division, number.
 */
export const PLAN_PATTERN = /(?<![\d.])(\d{1,2})R\s?-?\s?(\d{1,6})\b/;
/** A registered plan: "M-001", "99M-001", "4M1234", or "PLAN 645". Groups: division (may be empty), number, or the bare plan number. */
const REGISTERED_PLAN = /(?<![\d.A-Z])(\d{1,2})?M\s?-\s?(\d{1,5})\b|(?<![\d.])(\d{1,2})M(\d{3,5})\b|\bPLAN\s+(?:NO\.?\s*)?(\d{2,5})\b(?!\s*[RM-])/g;
const PLAN_AT_START = /^\d{1,2}[RM]\s?-?\s?\d/;

export interface PlanRef {
  /** As written on the drawing. */
  written: string;
  /** Digits-equal forms share a key ("66R-00001" and "66R1" both give "R:66:1"). */
  key: string;
  kind: 'reference' | 'registered';
}

/** Every reference and registered plan in a label, as written, with a key that treats digits-equal forms as one plan. */
export function readPlans(text: string): PlanRef[] {
  const out: PlanRef[] = [];
  const add = (p: PlanRef) => { if (!out.some((o) => o.key === p.key)) out.push(p); };
  const ref = new RegExp(PLAN_PATTERN.source, 'g');
  for (let m = ref.exec(text); m; m = ref.exec(text)) add({ written: m[0].replace(/\s+/g, ' '), key: `R:${Number(m[1])}:${Number(m[2])}`, kind: 'reference' });
  REGISTERED_PLAN.lastIndex = 0;
  for (let m = REGISTERED_PLAN.exec(text); m; m = REGISTERED_PLAN.exec(text)) {
    if (m[2] !== undefined) add({ written: m[0].replace(/\s+/g, ''), key: `M:${m[1] ? Number(m[1]) : ''}:${Number(m[2])}`, kind: 'registered' });
    else if (m[4] !== undefined) add({ written: m[0], key: `M:${Number(m[3])}:${Number(m[4])}`, kind: 'registered' });
    else if (m[5] !== undefined) add({ written: m[5], key: `P::${Number(m[5])}`, kind: 'registered' });
  }
  return out;
}

/**
 * A part on another plan given as "PART 7, PLAN 99R-00001" (comma, no "ON"): land beside this one, not a part of
 * this survey. Groups: parts, plan text.
 */
export const ADJOINING_PART_PATTERN = /\b(?:PARTS?|PTS?\.?)\s+(\d{1,3}(?:\s*(?:,|AND|&)\s*\d{1,3}(?!\s?[RM]))*)\s*,\s*(?:REFERENCE\s+)?PLAN\s+([0-9]{1,2}[RM]\s?-?\s?\d{1,6})/;

/**
 * A schedule note that ties parts to instruments by number, not by place:
 * "PARTS 2 & 4 ARE SUBJECT TO EASEMENTS PER INST. NOS. AB000001 & AB000002".
 */
export const SCHEDULE_NOTE_PATTERN = /\b(?:PARTS?|PTS?\.?)\s+(\d{1,3}(?:\s*(?:,|AND|&)\s*\d{1,3})*)\s+(?:IS|ARE)\s+(SUBJECT\s+TO|TOGETHER\s+WITH)\s+(?:AN?\s+)?(?:EASEMENTS?|RIGHTS?[- ]OF[- ]WAY)\b/;

/** "PIN 00000-0001 (LT)", with variable spacing, spaced digits and dashes, and the suffix (LT, R, LTC). Groups: block digits, parcel digits, suffix. */
export const PIN_PATTERN = /\bPIN\s*(?:NO\.?)?\s*[:#]?\s*((?:\d\s?){5})\s*[-\u2010-\u2014]\s*((?:\d\s?){4})(?:\s*\(\s*(LTC|LT|R)\s*\))?/;

/** "SUBJECT TO" and "S/T" mark a burden on this land; "TOGETHER WITH" and "T/W" a benefit. */
export const BURDEN_PATTERN = /\bSUBJECT\s+TO\b|\bS\/T\b/;
export const BENEFIT_PATTERN = /\bTOGETHER\s+WITH\b|\bT\/W\b/;

/** Lifecycle words and what each says (SPEC 21.11, 21.14 item 10). Longer phrases first. */
export const LIFECYCLE_WORDS: readonly { pattern: RegExp; word: string; lifecycle: 'existing' | 'proposed' | 'to-release' | 'to-relocate' | 'removed' }[] = [
  { pattern: /\bTO\s+BE\s+RELEASED\b/, word: 'TO BE RELEASED', lifecycle: 'to-release' },
  { pattern: /\b(?:TO\s+BE\s+)?RELOCATED\b/, word: 'RELOCATED', lifecycle: 'to-relocate' },
  { pattern: /\bPROPOSED\b/, word: 'PROPOSED', lifecycle: 'proposed' },
  { pattern: /\bFUTURE\b/, word: 'FUTURE', lifecycle: 'proposed' },
  { pattern: /\bREMOVED\b/, word: 'REMOVED', lifecycle: 'removed' },
  { pattern: /\bABANDONED\b/, word: 'ABANDONED', lifecycle: 'removed' },
  { pattern: /\bDISCHARGED\b/, word: 'DISCHARGED', lifecycle: 'removed' },
  { pattern: /\bDELETED\b/, word: 'DELETED', lifecycle: 'removed' },
  { pattern: /\bEX\.|\bEXISTING\b/, word: 'EXISTING', lifecycle: 'existing' },
  { pattern: /\bRETAINED\b/, word: 'RETAINED', lifecycle: 'existing' },
  { pattern: /\bCONVEYED\b/, word: 'CONVEYED', lifecycle: 'existing' },
  { pattern: /\bGRANTED\b/, word: 'GRANTED', lifecycle: 'existing' },
  { pattern: /\bREGISTERED\b(?!\s+PLAN)/, word: 'REGISTERED', lifecycle: 'existing' },
];

/** Purpose words of an easement or corridor label ("6.0 M WIDE GRANULAR SERVICE EASEMENT"). Lower case in the result. */
export const PURPOSE_PATTERN = /\b(STORM|SANITARY|WATERMAIN|WATER\s+MAIN|SERVICES?|SERVICING|HYDRO|UTILITY|UTILITIES|TELECOM(?:MUNICATIONS?)?|DRAINAGE|ACCESS|MAINTENANCE|PEDESTRIAN|WALKWAY|TRAIL|OVERLAND\s+FLOW|SUPPORT)\b/g;

/** "IN GROSS": an easement held without benefiting land. */
export const IN_GROSS_PATTERN = /\bIN\s+GROSS\b/;

/**
 * Wording that describes land already conveyed (base information), not a new widening to respect:
 * "DEDICATED BY REGISTERED PLAN", "WIDENING BY DEPOSITED PLAN", a widening "AS IN INST." an instrument.
 */
export const CONVEYED_BASE_PATTERN = /\bDEDICATED\s+BY\s+(?:REGISTERED|DEPOSITED)\s+PLAN\b|\bWIDENING\s+BY\s+(?:REGISTERED|DEPOSITED)\s+PLAN\b|\b(?:WIDENING|DEDICATED|CONVEYED)\b.*\bAS\s+IN\s+(?:INST|[A-Z]{0,3}\d)/;

/** How a road came to be, as a status note on a right-of-way. Groups: the phrase. */
export const ROAD_STATUS_PATTERN = /\b(PUBLIC\s+(?:ROAD|HIGHWAY)\s+BY\s+(?:REGISTERED\s+PLAN\s+\S+|BY-?LAW(?:\s+\S+)?|ORDER-?IN-?COUNCIL)|(?:ESTABLISHED|DEDICATED|ASSUMED)\s+AS\s+(?:A\s+)?PUBLIC\s+HIGHWAY(?:\s+BY\s+BY-?LAW(?:\s+\S+)?)?|BY\s+ORDER-?IN-?COUNCIL|UNOPENED\s+ROAD\s+ALLOWANCE|ORIGINAL\s+ROAD\s+ALLOWANCE|CLOSED\s+BY\s+BY-?LAW(?:\s+\S+)?)/;

/**
 * Provenance tags after bearings and distances: "(P1&Meas)", "(P3&Set)", "(Meas)". They say where a value came
 * from; a legend ("P1 DENOTES PLAN 99R-00001") names the plans.
 */
export const PROVENANCE_PATTERN = /\(\s*((?:P\d+|MEAS(?:URED)?|SET|SIB|IB|PLAN|DEED|CALC|PROP)(?:\s*(?:&|,|AND)\s*(?:P\d+|MEAS(?:URED)?|SET|SIB|IB|PLAN|DEED|CALC|PROP))*)\s*\)/gi;
const PROVENANCE_LEGEND = /\b(P\d+)\s+(?:DENOTES|DENOTE|=|IS)\s+(.+?)(?=\s+P\d+\s+(?:DENOTES|DENOTE|=|IS)\b|$)/g;

/** Text with the provenance tags taken out. */
export const stripProvenance = (text: string): string => text.replace(PROVENANCE_PATTERN, ' ').replace(/\s+/g, ' ').trim();

/** What each P-number in a legend stands for ("P1" -> "PLAN 99R-00001"). */
export function readProvenanceLegend(texts: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of texts) {
    PROVENANCE_LEGEND.lastIndex = 0;
    for (let m = PROVENANCE_LEGEND.exec(t.toUpperCase()); m; m = PROVENANCE_LEGEND.exec(t.toUpperCase())) out[m[1]!] = m[2]!.trim();
  }
  return out;
}

/** Distances in a label with their provenance tags, in order ("30.48 (P1) 30.50 (P1&Meas)"). */
export function readDistances(text: string): { value: number; tags: string[] }[] {
  const out: { value: number; tags: string[] }[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:M\b|METRES?\b)?\s*(\(\s*[A-Z0-9&,\s]+\))?/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!m[1] || /\d\s*$/.test(text.slice(0, m.index))) continue;
    const tag = m[2] ? new RegExp(PROVENANCE_PATTERN.source, 'i').exec(m[2]) : null;
    out.push({ value: Number(m[1]), tags: tag ? tag[1]!.toUpperCase().split(/\s*(?:&|,|AND)\s*/) : [] });
  }
  return out;
}

/** The measured value where a label gives a plan value and a measured one; otherwise the first distance. */
export function measuredDistance(text: string): number | null {
  const ds = readDistances(text);
  if (!ds.length) return null;
  return (ds.find((d) => d.tags.some((t) => t.startsWith('MEAS'))) ?? ds[0]!).value;
}

/** A distance in metres: "0.3 m", "3.0m", "6 METRES". Feet are not read, and an area ("12 m²", "12 m2") is not a distance. */
export const METRES_PATTERN = /(\d+(?:\.\d+)?)\s*(?:M(?![²2])\b|METRES?\b(?!\s*SQ)|METERS?\b)(?!\s*SQ)/;

/** An area in square metres: "12.5 m²", "12.5 m2", "12.5 sq.m.", "12.5 sq. m.". Group: the number. */
export const AREA_PATTERN = /(\d+(?:\.\d+)?)\s*(?:M²|M2\b|SQ\.?\s?M\b\.?|SQUARE\s+METRES?\b)/;

/** Directions of an offset label. */
const DIRECTIONS = 'NORTHEAST|NORTHWEST|SOUTHEAST|SOUTHWEST|NORTH|SOUTH|EAST|WEST|NE|NW|SE|SW|N|S|E|W';
const SUBJECTS = 'FENCE|HEDGE|WALL|BLDG|BUILDING|GARAGE|SHED|DECK|PORCH|STRUCTURE';

/** "FENCE 0.4 m NORTH OF LINE", "BLDG 0.2 M E OF P.L.". Groups: subject, distance, direction. */
export const OFFSET_PATTERN = new RegExp(
  `\\b(${SUBJECTS})\\b[^0-9]{0,24}?(\\d+(?:\\.\\d+)?)\\s*(?:M\\b|METRES?\\b)?\\s*(${DIRECTIONS})\\b\\s*(?:OF|FROM)\\s+(?:THE\\s+)?(?:LINE|P\\.?\\s?L\\.?|PROPERTY\\s+LINE|LOT\\s+LINE|BOUNDARY)`,
);

/** A bare number and compass letter, with or without a subject: "FENCE 0.07S", "0.12 N". Groups: subject (may be empty), distance, direction. */
export const COMPASS_OFFSET_PATTERN = new RegExp(`(?:\\b(${SUBJECTS})\\b[^0-9]{0,24}?)?(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*(?:M\\s*)?(${DIRECTIONS})\\b(?!\\s*(?:OF|FROM)\\b)`);

/** "FENCE ON LINE", "on-line". Group: subject (may be empty). */
export const ON_LINE_PATTERN = new RegExp(`(?:\\b(${SUBJECTS})\\b.*?)?\\bON[- ]LINE\\b`);

/** "FENCE 0.4 m OVER", "BLDG OVER LINE 0.2 m": over the line, no direction. Groups: subject, distance. */
export const OVER_PATTERN = new RegExp(`\\b(${SUBJECTS})\\b[^0-9]{0,24}?(\\d+(?:\\.\\d+)?)\\s*(?:M\\b|METRES?\\b)?\\s*(?:OVER|ONTO|ACROSS)\\b`);

/** The word that makes a width label: "3.0 m WIDE". */
export const WIDE_PATTERN = /(\d+(?:\.\d+)?)\s*(?:M|METRES?)?\s*WIDE\b/;

/**
 * HP and LP are ambiguous: a high point and a low point on a grading plan, a hydro pole and a lamp pole on a
 * survey or topographic survey. Read by sheet type; on a survey or topo they are features, never grading.
 */
export function pointCodeMeaning(code: string, sheet: 'survey' | 'topo' | 'grading'): { meaning: string; grading: boolean } | null {
  const c = code.trim().toUpperCase();
  if (c !== 'HP' && c !== 'LP') return null;
  if (sheet === 'grading') return { meaning: c === 'HP' ? 'high point' : 'low point', grading: true };
  return { meaning: c === 'HP' ? 'hydro pole' : 'lamp pole', grading: false };
}
