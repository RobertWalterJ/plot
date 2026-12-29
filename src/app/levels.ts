/**
 * Lists of numbers written small and read back to the last digit (SPEC 24.1). A graded site holds the same grid of levels
 * several times over with small changes: the ground, the ground filled, the design, the design with its swales. Each list is
 * kept as its change from the number before it or from an earlier list, whichever leaves least to say, then its bytes are set
 * out place by place, which is what compression works well on. Nothing is rounded. Pure functions.
 */
export type NumberList = Float64Array | Float32Array | Int32Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Uint8Array;
/** One list in the whole: how many bytes, how wide each number is, and what it is a change from: 0 nothing, 1 the number before, 2 + n list n. */
export type ListEntry = [bytes: number, wide: number, from: number];

const bytesOf = (a: NumberList) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
/** The bits that differ from the number `back` places before, or from another list. */
const differ = (b: Uint8Array, by: Uint8Array | null, wide: number): Uint8Array => { const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b[i]! ^ (by ? by[i]! : i >= wide ? b[i - wide]! : 0); return out; };
const zeros = (b: Uint8Array) => { let n = 0; for (let i = 0; i < b.length; i++) if (!b[i]) n++; return n; };
/** Earlier lists looked at for each one: the last few of its size. */
const LOOK = 6;

export function writeLists(lists: readonly NumberList[]): { table: ListEntry[]; bytes: Uint8Array } {
  const raw = lists.map(bytesOf), table: ListEntry[] = [], bytes = new Uint8Array(raw.reduce((n, b) => n + b.length, 0)); let at = 0;
  raw.forEach((b, k) => {
    const wide = lists[k]!.BYTES_PER_ELEMENT, peers = raw.flatMap((p, i) => (i < k && p.length === b.length && lists[i]!.BYTES_PER_ELEMENT === wide ? [i] : [])).slice(-LOOK);
    let best = b, from = 0, most = zeros(b);
    for (const f of [1, ...peers.map((i) => i + 2)]) { const d = differ(b, f === 1 ? null : raw[f - 2]!, wide), z = zeros(d); if (z > most) { best = d; from = f; most = z; } }
    const n = b.length / wide; for (let i = 0; i < n; i++) for (let j = 0; j < wide; j++) bytes[at + j * n + i] = best[i * wide + j]!;
    at += b.length; table.push([b.length, wide, from]);
  });
  return { table, bytes };
}
/** The bytes of each list again. Throws where the table does not fit them. */
export function readLists(table: readonly ListEntry[], bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []; let at = 0;
  for (const [size, wide, from] of table) {
    if (!(size >= 0) || !(wide > 0) || size % wide || at + size > bytes.length || from < 0 || (from > 1 && out[from - 2]?.length !== size)) throw new Error('The levels in the file could not be read.');
    const b = new Uint8Array(size), n = size / wide, by = from > 1 ? out[from - 2]! : null;
    for (let i = 0; i < n; i++) for (let j = 0; j < wide; j++) { const p = i * wide + j; b[p] = bytes[at + j * n + i]! ^ (by ? by[p]! : from === 1 && p >= wide ? b[p - wide]! : 0); }
    out.push(b); at += size;
  }
  return out;
}
