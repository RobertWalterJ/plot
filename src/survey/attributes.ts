/**
 * Title facts read from a constraint's labels (SPEC 21.11 and 21.14): every
 * instrument, part and plan, the PIN, direction, lifecycle, purpose, width,
 * area, "in gross", conveyed base information and road status. Everything is
 * copied as written and never verified. Pure.
 */
import {
  AREA_PATTERN, BENEFIT_PATTERN, BURDEN_PATTERN, CONVEYED_BASE_PATTERN, IN_GROSS_PATTERN, LIFECYCLE_WORDS, PART_PATTERN, PIN_PATTERN, PURPOSE_PATTERN,
  ROAD_STATUS_PATTERN, WIDE_PATTERN, partNumbers, readInstruments, readPlans, stripProvenance, type PlanRef,
} from './patterns.ts';
import { readDistances } from './patterns.ts';
import type { ConstraintRole, Lifecycle, PinRef } from './types.ts';

export interface LabelAttributes {
  instruments: string[];
  /** The first part reference as written ("2", "1, 3") and its numbers. */
  part?: string;
  parts: string[];
  plans: PlanRef[];
  pin?: PinRef;
  role?: ConstraintRole;
  lifecycle?: Lifecycle;
  lifecycleWords: string[];
  purposes: string[];
  width?: number;
  area?: number;
  inGross: boolean;
  /** The wording describes land already conveyed (base information). */
  conveyedBase: boolean;
  roadStatus?: string;
}

/** Read a label (or several joined), upper case. Provenance tags are taken out first, and a measured value preferred. */
export function readLabelAttributes(upper: string): LabelAttributes {
  const text = upper;
  const plain = stripProvenance(upper);
  const part = PART_PATTERN.exec(plain);
  const pin = PIN_PATTERN.exec(text);
  const words = LIFECYCLE_WORDS.filter((w) => w.pattern.test(text));
  const purposes = [...new Set([...plain.matchAll(PURPOSE_PATTERN)].map((m) => m[1]!.toLowerCase().replace(/\s+/g, ' ').replace(/^services$/, 'service').replace(/^utilities$/, 'utility')))];
  const wide = WIDE_PATTERN.exec(plain);
  const width = wide ? widthBeforeWide(upper) ?? Number(wide[1]) : undefined;
  const area = AREA_PATTERN.exec(plain);
  const road = ROAD_STATUS_PATTERN.exec(text);
  const burden = BURDEN_PATTERN.test(text), benefit = BENEFIT_PATTERN.test(text);
  const conveyedBase = CONVEYED_BASE_PATTERN.test(text);
  const role: ConstraintRole | undefined = conveyedBase ? 'conveyed-adjoining' : burden && !benefit ? 'burden' : benefit && !burden ? 'benefit' : undefined;
  return {
    instruments: readInstruments(plain),
    ...(part ? { part: part[1]!.replace(/\s+/g, ' ') } : {}),
    parts: part ? partNumbers(part[1]!) : [],
    plans: readPlans(plain),
    ...(pin ? { pin: { pin: `${pin[1]!.replace(/\s/g, '')}-${pin[2]!.replace(/\s/g, '')}`, ...(pin[3] ? { suffix: pin[3] } : {}) } } : {}),
    ...(role ? { role } : {}),
    ...(words.length ? { lifecycle: words[0]!.lifecycle } : {}),
    lifecycleWords: words.map((w) => w.word),
    purposes,
    ...(width !== undefined ? { width } : {}),
    ...(area ? { area: Number(area[1]) } : {}),
    inGross: IN_GROSS_PATTERN.test(text),
    conveyedBase,
    ...(road ? { roadStatus: road[1]!.toLowerCase().replace(/\s+/g, ' ') } : {}),
  };
}

/** The width before WIDE, from the text with its provenance tags: the measured value where one is tagged, else the nearest. */
function widthBeforeWide(upper: string): number | null {
  const at = upper.search(/\bWIDE\b/);
  if (at < 0) return null;
  const ds = readDistances(upper.slice(Math.max(0, at - 48), at));
  if (!ds.length) return null;
  return (ds.find((d) => d.tags.some((t) => t.startsWith('MEAS'))) ?? ds[ds.length - 1]!).value;
}
