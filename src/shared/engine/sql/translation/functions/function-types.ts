import type { SqlJsDatabase, SqlJsFunction } from '../../types';

export interface MySqlFunctionHooks {
  getDatabase: () => string;
  getUser: () => string;
  getRowCount: () => number;
  getVersion: () => string;
}

/**
 * sql.js binds the SQLite arity to `fn.length`, so every UDF must declare fixed
 * parameters (never rest params or defaults). Overload a name by registering
 * several functions with different fixed arities.
 */
export function register(db: SqlJsDatabase, name: string, fn: SqlJsFunction): void {
  db.create_function(name, fn);
}

export function isNull(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

/** Coerce a SQL value to a finite number, or null when it is NULL / not numeric. */
export function toNumber(value: unknown): number | null {
  if (isNull(value)) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const parsed = Number(String(value).trim());
  if (String(value).trim() === '' || !Number.isFinite(parsed)) return null;
  return parsed;
}

/** Coerce a SQL value to text, or null for NULL. Numbers use their integer form when exact. */
export function toText(value: unknown): string | null {
  if (isNull(value)) return null;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return String(value);
}

export function utf8Bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}
