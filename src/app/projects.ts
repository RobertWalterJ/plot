/**
 * The projects kept in this browser (SPEC 24.9). The open project is saved as it changes; the others wait here, each whole:
 * its plan, its finished streets and lots, its versions and its sheet settings, as a project file has them. Opening another
 * puts the open one away first, so none is written over. A list in one browser is no backup: a file is.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';

export interface KeptProject { id: string; name: string; /** When it was last put away. */ savedAt: string; lots: number; homes: number; /** Of the site (m2). */ area: number; versions: number; /** Size here (bytes). */ size: number }
const NAME = 'plot-projects', ABOUT = 'about', FILES = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    if (typeof indexedDB === 'undefined') { fail(new Error('No store')); return; }
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(ABOUT, { keyPath: 'id' }); r.result.createObjectStore(FILES, { keyPath: 'id' }); };
    r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error ?? new Error('No store')); r.onblocked = () => fail(new Error('No store'));
  });
}
/** One piece of work on both lists: all of it is kept, or none. */
async function change<T>(mode: IDBTransactionMode, run: (about: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> {
  const d = await open();
  try {
    return await new Promise<T | undefined>((done, fail) => { const t = d.transaction([ABOUT, FILES], mode), r = run(t.objectStore(ABOUT), t.objectStore(FILES)); t.oncomplete = () => done(r?.result); t.onabort = t.onerror = () => fail(t.error ?? new Error('Not kept')); });
  } finally { d.close(); }
}

/** Every project kept here, the last put away first. */
export async function listProjects(): Promise<KeptProject[]> {
  try { return ((await change('readonly', (a) => a.getAll() as IDBRequest<KeptProject[]>)) ?? []).sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : a.id < b.id ? -1 : 1)); } catch { return []; }
}
/** True once the project is safely written. */
export async function putProject(about: Omit<KeptProject, 'size'>, text: string): Promise<boolean> {
  try { const bytes = gzipSync(strToU8(text), { level: 4, mtime: 0 }); await change('readwrite', (a, f) => { f.put({ id: about.id, bytes }); return a.put({ ...about, size: bytes.length }); }); return true; } catch { return false; }
}
export async function projectText(id: string): Promise<string | null> {
  try { const f = (await change('readonly', (_, x) => x.get(id) as IDBRequest<{ bytes: Uint8Array } | undefined>)); return f ? strFromU8(gunzipSync(f.bytes)) : null; } catch { return null; }
}
export async function removeProject(id: string): Promise<void> { try { await change('readwrite', (a, f) => { f.delete(id); a.delete(id); return null; }); } catch { /* It stays in the list, which is read again. */ } }
export async function nameProject(id: string, name: string): Promise<void> {
  try { const p = (await listProjects()).find((x) => x.id === id); if (p) await change('readwrite', (a) => a.put({ ...p, name })); } catch { /* As above. */ }
}
/** A name no other project in the list has. */
export function freeName(name: string, had: readonly string[]): string { let out = name, n = 2; while (had.includes(out)) out = `${name} (${n++})`; return out; }
