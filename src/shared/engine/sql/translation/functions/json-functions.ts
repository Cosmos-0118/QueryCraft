import type { SqlJsDatabase } from '../../types';
import { isNull, register, toText } from './function-types';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function parseJson(value: unknown, fn: string, position: number): Json {
  try {
    return JSON.parse(String(value)) as Json;
  } catch {
    throw new Error(`Invalid JSON text in argument ${position} to function ${fn}`);
  }
}

/** MySQL-style JSON text: `, ` between elements and `: ` after object keys. */
function stringify(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(stringify).join(', ')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).map(([key, v]) => `${JSON.stringify(key)}: ${stringify(v)}`).join(', ')}}`;
  }
  return JSON.stringify(value);
}

/** Resolve `$`, `$.key`, `$."quoted key"`, `$[0]` paths. Returns undefined when the path does not exist. */
function resolvePath(doc: Json, path: string, fn: string, position: number): Json | undefined {
  const source = path.trim();
  if (!source.startsWith('$')) throw new Error(`Invalid JSON path expression in argument ${position} to function ${fn}`);
  let current: Json | undefined = doc;
  let rest = source.slice(1);
  while (rest.length > 0) {
    const key = /^\.(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_$][\w$]*))/.exec(rest);
    const index = /^\[(\d+)\]/.exec(rest);
    if (key) {
      const name = key[1] !== undefined ? (JSON.parse(`"${key[1]}"`) as string) : key[2];
      current = current !== null && typeof current === 'object' && !Array.isArray(current) ? current[name] : undefined;
      rest = rest.slice(key[0].length);
    } else if (index) {
      current = Array.isArray(current) ? current[Number(index[1])] : undefined;
      rest = rest.slice(index[0].length);
    } else {
      throw new Error(`Invalid JSON path expression in argument ${position} to function ${fn}`);
    }
    if (current === undefined) return undefined;
  }
  return current;
}

function isObject(value: Json | undefined): value is { [key: string]: Json } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** MySQL JSON_CONTAINS semantics (see "Containment" in the JSON function reference). */
function contains(target: Json, candidate: Json): boolean {
  if (Array.isArray(candidate)) {
    return Array.isArray(target) && candidate.every((item) => target.some((t) => contains(t, item)));
  }
  if (Array.isArray(target)) return target.some((t) => contains(t, candidate));
  if (isObject(candidate)) {
    return isObject(target) && Object.entries(candidate).every(([key, v]) => key in target && contains(target[key], v));
  }
  return !isObject(target) && target === candidate;
}

function jsonLength(doc: unknown, path?: unknown): number | null {
  if (isNull(doc) || path === null) return null;
  const root = parseJson(doc, 'json_length', 1);
  const node = path === undefined ? root : resolvePath(root, String(path), 'json_length', 2);
  if (node === undefined) return null;
  if (Array.isArray(node)) return node.length;
  return isObject(node) ? Object.keys(node).length : 1;
}

function jsonKeys(doc: unknown, path?: unknown): string | null {
  if (isNull(doc) || path === null) return null;
  const root = parseJson(doc, 'json_keys', 1);
  const node = path === undefined ? root : resolvePath(root, String(path), 'json_keys', 2);
  return isObject(node) ? stringify(Object.keys(node)) : null;
}

function jsonContains(target: unknown, candidate: unknown, path?: unknown): number | null {
  if (isNull(target) || isNull(candidate) || path === null) return null;
  const root = parseJson(target, 'json_contains', 1);
  const node = path === undefined ? root : resolvePath(root, String(path), 'json_contains', 3);
  if (node === undefined) return null;
  return contains(node, parseJson(candidate, 'json_contains', 2)) ? 1 : 0;
}

function jsonContainsPath(doc: unknown, mode: unknown, paths: unknown[]): number | null {
  if (isNull(doc) || isNull(mode) || paths.some(isNull)) return null;
  const oneOrAll = String(mode).toLowerCase();
  if (oneOrAll !== 'one' && oneOrAll !== 'all') {
    throw new Error("The oneOrAll argument to json_contains_path may take these values: 'one' or 'all'.");
  }
  const root = parseJson(doc, 'json_contains_path', 1);
  const found = paths.map((path) => resolvePath(root, String(path), 'json_contains_path', 3) !== undefined);
  return (oneOrAll === 'one' ? found.some(Boolean) : found.every(Boolean)) ? 1 : 0;
}

function jsonUnquote(value: unknown): string | null {
  const text = toText(value);
  if (text === null) return null;
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text) as string;
    } catch {
      throw new Error('Invalid JSON text in argument 1 to function json_unquote');
    }
  }
  return text;
}

export function registerJsonFunctions(db: SqlJsDatabase): void {
  register(db, 'json_unquote', (v) => jsonUnquote(v));
  register(db, 'json_length', (doc) => jsonLength(doc));
  register(db, 'json_length', (doc, path) => jsonLength(doc, path));
  register(db, 'json_keys', (doc) => jsonKeys(doc));
  register(db, 'json_keys', (doc, path) => jsonKeys(doc, path));
  register(db, 'json_contains', (target, candidate) => jsonContains(target, candidate));
  register(db, 'json_contains', (target, candidate, path) => jsonContains(target, candidate, path));
  register(db, 'json_contains_path', (doc, mode, p1) => jsonContainsPath(doc, mode, [p1]));
  register(db, 'json_contains_path', (doc, mode, p1, p2) => jsonContainsPath(doc, mode, [p1, p2]));
}
