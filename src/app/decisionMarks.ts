/** The mark a street, block, star, reserved area or access point carries to say how settled it is (SPEC 6.10). */
export type Decision = 'fixed' | 'preferred' | 'open' | 'unknown';
export const DECISION_LABEL: Record<Decision, string> = { fixed: 'Fixed', preferred: 'Preferred', open: 'Open', unknown: 'Unknown' };

/** Kept on the thing itself, so it is undone, saved and removed with it. An unknown street or block is also `keep`: it holds its place until it is settled. */
export interface Marked { mark?: 'preferred' | 'unknown'; /** The reason, or what is needed to settle it. */ why?: string }
type Keepable = Marked & { keep?: boolean };

/**
 * What is fixed about a fixed block (SPEC 6.10). With nothing said, its exact outline is, and with it where and how large
 * it is. Otherwise Plot may shape it, and holds only what is listed. `use` and `program` are held in the block list.
 */
export type Hold = 'place' | 'size' | 'use' | 'program';
export const HOLDS: readonly Hold[] = ['place', 'size', 'use', 'program'];
export const HOLD_LABEL: Record<Hold, string> = { place: 'Location', size: 'Area', use: 'Land use', program: 'Homes, floor area and students' };
export interface Holding { hold?: Hold[]; /** It is meant to fill the street block it is in (SPEC 26.11). */ whole?: true; /** What it must stay beside: a fixed street, a fixed block, reserved land or a star. */ beside?: string }
/** The outline itself is fixed: nothing changes it without the person. An unknown block holds its outline too. */
export const exactly = (x: Keepable & Holding): boolean => !!x.keep && !x.hold;
/** Fixed in some other way, so Plot may place it again. */
export const movable = (x: Holding): boolean => !!x.hold && !x.hold.includes('place');
export function cleanHold(raw: Holding | null | undefined): Holding {
  const hold = Array.isArray(raw?.hold) ? HOLDS.filter((h) => raw!.hold!.includes(h)) : null;
  return { ...(hold ? { hold } : {}), ...(hold?.includes('place') && raw?.whole === true ? { whole: true as const } : {}), ...(typeof raw?.beside === 'string' ? { beside: raw.beside } : {}) };
}

/**
 * How far a block's outline is settled (SPEC 26.11): the exact outline; where it is and what it is for, with a shape that may
 * follow the streets and lots round it; the whole of its street block; or nothing about where or how large it is.
 */
export type ShapeState = 'exact' | 'adapts' | 'whole' | 'open';
export const shapeOf = (x: Keepable & Holding): ShapeState => (exactly(x) ? 'exact' : x.whole ? 'whole' : x.keep && x.hold?.includes('place') ? 'adapts' : 'open');
/** What is held where only the shape is left to Plot. */
export const SHAPE_FREE: readonly Hold[] = ['place', 'use', 'program'];

export const decisionOf = (x: Keepable): Decision => x.mark ?? (x.keep ? 'fixed' : 'open');

export function withDecision<T extends Keepable>(x: T, d: Decision): T {
  const { keep: _k, mark: _m, why, hold, beside, whole, ...rest } = x as T & Holding;
  return { ...rest, ...(d === 'fixed' || d === 'unknown' ? { keep: true } : {}), ...(d === 'preferred' || d === 'unknown' ? { mark: d } : {}), ...(why && d !== 'open' ? { why } : {}), ...(d === 'fixed' && hold ? { hold } : {}), ...(d === 'fixed' && whole ? { whole } : {}), ...(d === 'fixed' && beside ? { beside } : {}) } as T;
}

/** After the person moves or reshapes something: fixed, unless they have called it preferred or unknown. */
export function heldAfterEdit<T extends Keepable>(x: T): T {
  // A change Plot suggested was to the shape it had.
  const { offer: _, ...rest } = x as T & { offer?: unknown };
  return (x.mark ? rest : { ...rest, keep: true }) as T;
}

/** A saved mark, for each of the saved kinds. */
export function cleanMark(raw: Marked | null | undefined): Marked {
  const why = typeof raw?.why === 'string' ? raw.why.trim().slice(0, 200) : '';
  return { ...(raw?.mark === 'preferred' || raw?.mark === 'unknown' ? { mark: raw.mark } : {}), ...(why ? { why } : {}) };
}

/** Lists that differ from an earlier one only in how settled things are, by the list they came from. */
const drawnAs = new WeakMap<object, object>();
export const sameLayout = <T extends object>(next: T, was: T): T => { drawnAs.set(next, asDrawn(was)); return next; };
/** The list the plan was drawn from: a decision makes a new list, but nothing in it has moved. */
export const asDrawn = <T extends object>(list: T): T => (drawnAs.get(list) as T | undefined) ?? list;
