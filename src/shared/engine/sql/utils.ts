import type { QueryResult, Row } from '@/types/database';
import { stripSqlComments } from './lexer/sql-primitives';

export function okResult(startTime: number): QueryResult {
  return {
    columns: [],
    rows: [],
    rowCount: 0,
    executionTimeMs: performance.now() - startTime,
  };
}

export function emptyOkResult(): QueryResult {
  return okResult(performance.now());
}

export function statusResult(rows: Row[]): QueryResult {
  return {
    columns: ['Table', 'Op', 'Msg_type', 'Msg_text'],
    rows,
    rowCount: rows.length,
    executionTimeMs: 0,
  };
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * MySQL LIKE matcher. `%` is any sequence, `_` is one character, `\` escapes.
 * The pattern is used as given, including spaces inside it.
 */
export function buildSqlLikeMatcher(pattern?: string): (value: string) => boolean {
  if (!pattern) return () => true;

  let regex = '^';
  let escaping = false;
  for (const ch of pattern) {
    if (escaping) {
      regex += escapeRegex(ch);
      escaping = false;
      continue;
    }
    if (ch === '\\') {
      escaping = true;
      continue;
    }
    if (ch === '%') {
      regex += '.*';
      continue;
    }
    if (ch === '_') {
      regex += '.';
      continue;
    }
    regex += escapeRegex(ch);
  }
  if (escaping) regex += '\\\\';
  regex += '$';
  return (value: string) => new RegExp(regex, 'i').test(value);
}

export function stripComments(sql: string): string {
  return stripSqlComments(sql);
}

export function rowsResult(columns: string[], rows: Row[], startTime: number): QueryResult {
  return {
    columns,
    rows,
    rowCount: rows.length,
    executionTimeMs: performance.now() - startTime,
  };
}
