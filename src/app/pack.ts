/**
 * Results written as text and read back exactly (SPEC 24.3). Plain JSON would turn a grid of levels into a list of
 * names, lose an infinite limit, and copy an outline that two parts of a plan share. Those are marked; the rest is plain JSON.
 */
import type { NumberList } from './levels.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const ARRAYS = { Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array } as const;
const MARK = '$plot';

const toText = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const fromText = (t: string) => { const s = atob(t), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };

/** With `lists`, lists of numbers are put there and named by their place, to be written small (levels.ts). */
export function pack(value: unknown, lists?: NumberList[]): Json {
  const seen = new Map<object, number>(), names = new Map<object, number>();
  const count = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    const n = seen.get(v) ?? 0; seen.set(v, n + 1);
    if (n || ArrayBuffer.isView(v)) return;
    if (v instanceof Map) for (const [k, x] of v) { count(k); count(x); } else if (v instanceof Set) for (const x of v) count(x); else for (const x of Object.values(v)) count(x);
  };
  count(value);
  const put = (v: unknown): Json => {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? (Object.is(v, -0) ? 0 : v) : { [MARK]: 'number', v: String(v) };
    if (v === undefined || typeof v === 'function') return { [MARK]: 'none' };
    const o = v as object, was = names.get(o);
    if (was !== undefined) return { [MARK]: 'same', n: was };
    const id = seen.get(o)! > 1 ? names.size : -1;
    if (id >= 0) names.set(o, id);
    const kind = Object.keys(ARRAYS).find((k) => o instanceof ARRAYS[k as keyof typeof ARRAYS]);
    const body: Json = kind && lists ? { [MARK]: kind, at: lists.push(o as NumberList) - 1 }
      : kind ? { [MARK]: kind, v: toText(new Uint8Array((o as Uint8Array).buffer, (o as Uint8Array).byteOffset, (o as Uint8Array).byteLength)) }
      : o instanceof Map ? { [MARK]: 'map', v: [...o].map(([k, x]) => [put(k), put(x)]) } : o instanceof Set ? { [MARK]: 'set', v: [...o].map(put) }
      : Array.isArray(o) ? o.map(put) : Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined).map(([k, x]) => [k, put(x)]));
    return id >= 0 ? { [MARK]: 'first', n: id, v: body } : body;
  };
  return put(value);
}

export function unpack(json: unknown, lists?: readonly Uint8Array[]): unknown {
  const had = new Map<number, unknown>();
  const get = (v: Json, name?: number): unknown => {
    const keep = <T,>(x: T): T => { if (name !== undefined) had.set(name, x); return x; };
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) { const out = keep([] as unknown[]); for (const x of v) out.push(get(x)); return out; }
    const m = v[MARK];
    if (m === undefined) { const out = keep({} as Record<string, unknown>); for (const [k, x] of Object.entries(v)) if (k !== '__proto__') out[k] = get(x); return out; }
    if (m === 'none') return undefined;
    if (m === 'number') return Number(v.v);
    if (m === 'same') { if (!had.has(v.n as number)) throw new Error('A part of the saved plan is missing.'); return had.get(v.n as number); }
    if (m === 'first') return get(v.v!, v.n as number);
    if (m === 'map') { const out = keep(new Map<unknown, unknown>()); for (const e of v.v as Json[][]) out.set(get(e[0]!), get(e[1]!)); return out; }
    if (m === 'set') { const out = keep(new Set<unknown>()); for (const e of v.v as Json[]) out.add(get(e)); return out; }
    if (typeof m === 'string' && m in ARRAYS && typeof v.at === 'number') { const b = lists?.[v.at]; if (!b) throw new Error('A part of the saved plan is missing.'); return keep(new ARRAYS[m as keyof typeof ARRAYS](b.slice().buffer as ArrayBuffer)); }
    if (typeof m === 'string' && m in ARRAYS) return keep(new ARRAYS[m as keyof typeof ARRAYS](fromText(v.v as string).buffer as ArrayBuffer));
    throw new Error('The saved plan holds something this version cannot read.');
  };
  return get(json as Json);
}
