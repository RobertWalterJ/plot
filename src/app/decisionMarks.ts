/** The mark a street, block, star, reserved area or access point carries to say how settled it is (SPEC 6.10). */
export type Decision = 'fixed' | 'preferred' | 'open' | 'unknown';
export const DECISION_LABEL: Record<Decision, string> = { fixed: 'Fixed', preferred: 'Preferred', open: 'Open', unknown: 'Unknown' };

/** Kept on the thing itself, so it is undone, saved and removed with it. An unknown street or block is also `keep`: it holds its place until it is settled. */
export interface Marked { mark?: 'preferred' | 'unknown'; /** The reason, or what is needed to settle it. */ why?: string }
type Keepable = Marked & { keep?: boolean };

export const decisionOf = (x: Keepable): Decision => x.mark ?? (x.keep ? 'fixed' : 'open');

export function withDecision<T extends Keepable>(x: T, d: Decision): T {
  const { keep: _k, mark: _m, why, ...rest } = x;
  return { ...rest, ...(d === 'fixed' || d === 'unknown' ? { keep: true } : {}), ...(d === 'preferred' || d === 'unknown' ? { mark: d } : {}), ...(why && d !== 'open' ? { why } : {}) } as T;
}

/** After the person moves or reshapes something: fixed, unless they have called it preferred or unknown. */
export const heldAfterEdit = <T extends Keepable>(x: T): T => (x.mark ? x : { ...x, keep: true });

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
