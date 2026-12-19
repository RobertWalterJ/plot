// Uses sql.js (MIT) with SQLite (public domain). Credited in NOTICE.
/**
 * Lazy loader for sql.js (SQLite compiled to WebAssembly, MIT). The module and
 * its wasm file are fetched only when a GeoPackage is read or written, so
 * the main bundle stays small. In the browser the wasm is served as a Vite
 * asset (`?url`); in Node (tests) sql.js finds its own file, or the caller
 * passes `wasmBinary`.
 */
import type { SqlJsStatic } from 'sql.js';

export type { SqlJsStatic, Database } from 'sql.js';

let cached: Promise<SqlJsStatic> | null = null;

export interface LoadSqlOptions { wasmBinary?: Uint8Array; locateFile?: (file: string) => string }

export function loadSql(opts: LoadSqlOptions = {}): Promise<SqlJsStatic> {
  if (cached && !opts.wasmBinary && !opts.locateFile) return cached;
  const p = (async () => {
    const mod = (await import('sql.js')) as unknown as { default: (cfg?: object) => Promise<SqlJsStatic> };
    const init = mod.default;
    const cfg: Record<string, unknown> = {};
    if (opts.wasmBinary) cfg.wasmBinary = opts.wasmBinary;
    else if (opts.locateFile) cfg.locateFile = opts.locateFile;
    else if (typeof window !== 'undefined') {
      const url = (await import('sql.js/dist/sql-wasm.wasm?url')).default;
      cfg.locateFile = () => url;
    }
    return init(cfg);
  })();
  if (!opts.wasmBinary && !opts.locateFile) cached = p;
  return p;
}
