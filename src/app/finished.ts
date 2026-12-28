/**
 * Finished results, kept so that a plan already worked out is shown and not worked out again (SPEC 24.3): on a reload,
 * an undo, a scenario loaded, or a project file opened. Each is kept under a key made from everything it was worked
 * out from and the version of Plot that made it, so a result is never shown for inputs it does not belong to. A plan or
 * scenario remembers its own keys: a newer Plot shows it as it was saved, says so, and offers to work it out again.
 */
import { textHash as hash } from '../core/textHash.ts';
import { BUILD_INFO } from './buildInfo.ts';
import { DEFAULTS } from './defaults.ts';
import { customEntries } from './rulesets.ts';

/** `pieces`: the blocks a finished lot layout was put together from (pieceCache.ts), so that the first edit of a plan opened again cuts only what it changes. */
export type ResultKind = 'roads' | 'fabric' | 'grading' | 'pieces';
export const piecesOf = (fabricKey: string): string => `pieces:${fabricKey}`;
export interface Finished { key: string; kind: ResultKind; value: unknown; /** The version of Plot that worked it out, and when. */ by: string; at: string; /** Where it was first kept, if this is a saved plan shown under this version's key. */ from?: string }
/** The results a plan was last shown with. */
export type PlanKeys = Partial<Record<ResultKind, string>>;
export const cleanPlanKeys = (raw: unknown): PlanKeys | null => { const r = raw as PlanKeys | null, out: PlanKeys = {}; for (const k of ['roads', 'fabric', 'grading'] as const) if (r && typeof r === 'object' && typeof r[k] === 'string') out[k] = r[k]; return Object.keys(out).length ? out : null; };
export const ENGINE = `${BUILD_INFO.version} ${BUILD_INFO.commit}`;

/** The key of a result: its kind, everything asked of the generator, and any rulesets of the person's own it reads. */
export function keyOf(kind: ResultKind, asked: unknown): string {
  const text = JSON.stringify(asked, (_, v: unknown) => (ArrayBuffer.isView(v) ? hash(String(v)) : typeof v === 'number' && !Number.isFinite(v) ? String(v) : v));
  const own = customEntries().filter((c) => text.includes(JSON.stringify(c.id))).map((c) => c.ruleset);
  return `${kind}:${hash(text + (own.length ? JSON.stringify(own) : ''))}:${ENGINE}`;
}

const inHand = new Map<string, Finished>();
function hold(f: Finished) { inHand.delete(f.key); inHand.set(f.key, f); while (inHand.size > DEFAULTS.results.inHand) inHand.delete(inHand.keys().next().value!); }

const STORE = 'results';
let open: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  return (open ??= new Promise((done) => {
    if (typeof indexedDB === 'undefined') { done(null); return; }
    try {
      const r = indexedDB.open(DEFAULTS.results.db, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('used', 'used'); };
      r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(null);
    } catch { done(null); }
  }));
}
const wait = <T,>(r: IDBRequest<T>) => new Promise<T | undefined>((done) => { r.onsuccess = () => done(r.result); r.onerror = () => done(undefined); });

/** Results that belong to a saved scenario: they are not among those let go to make room. */
let held: () => readonly string[] = () => [];
export const holdFor = (keys: () => readonly string[]): void => { held = keys; };

/** Put results in the browser's own store. It holds the ones used last; a full or blocked store is no fault. */
export async function store(keys: readonly (string | undefined)[]): Promise<void> {
  try {
    const d = await db();
    for (const key of keys) {
      const f = inHandNow(key), s = f && d?.transaction(STORE, 'readwrite').objectStore(STORE);
      if (s) await wait(s.put({ ...f, used: Date.now() }));
    }
    const s = d?.transaction(STORE, 'readwrite').objectStore(STORE), all = s ? ((await wait(s.index('used').getAllKeys())) ?? []) : [], safe = new Set(held());
    await Promise.all(all.slice(0, Math.max(0, all.length - DEFAULTS.results.stored)).filter((k) => !safe.has(String(k))).map((k) => wait(s!.delete(k))));
  } catch { /* The plan is worked out again next time. */ }
}

const due = new Map<ResultKind, string>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** Keep a finished result. Written to the browser's store once the person pauses, so editing is not slowed by it. */
export function keep(f: Omit<Finished, 'by' | 'at'> & Partial<Finished>): void {
  hold({ by: ENGINE, at: new Date().toISOString(), ...f });
  due.set(f.kind, f.key);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { const keys = [...due.values()]; due.clear(); timer = null; void store(keys); }, DEFAULTS.results.pauseMs);
}

/** A short mark of a text, to tell whether it is the one a file was saved with. */
export const markOf = (text: string): string => hash(text);
export const inHandNow = (key: string | undefined): Finished | undefined => (key ? inHand.get(key) : undefined);
export async function find(key: string | undefined): Promise<Finished | undefined> {
  if (!key) return undefined;
  const had = inHand.get(key);
  if (had) { hold(had); return had; }
  try {
    const s = (await db())?.transaction(STORE).objectStore(STORE), got = s && ((await wait(s.get(key))) as Finished | undefined);
    if (!got) return undefined;
    const { key: k, kind, value, by, at, from } = got, f: Finished = { key: k, kind, value, by, at, ...(from ? { from } : {}) };
    hold(f);
    return f;
  } catch { return undefined; }
}
