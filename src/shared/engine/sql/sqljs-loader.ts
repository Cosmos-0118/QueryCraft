import type { SqlJs } from './types';

let sqlPromise: Promise<SqlJs> | null = null;

export function loadSqlJs(): Promise<SqlJs> {
  if (!sqlPromise) {
    sqlPromise = import('sql.js').then(async (mod) => {
      const initSqlJs = mod.default;
      const loaded = await initSqlJs({
        locateFile: () =>
          typeof window === 'undefined'
            ? 'node_modules/sql.js/dist/sql-wasm.wasm'
            : '/sql-wasm.wasm',
      });
      // sql.js 1.15 ships create_function; its published Database type omits it.
      return loaded as unknown as SqlJs;
    });
  }
  return sqlPromise;
}

export function resetSqlJsLoader(): void {
  sqlPromise = null;
}