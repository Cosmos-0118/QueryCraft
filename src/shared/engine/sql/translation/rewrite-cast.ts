import { splitTopLevelComma } from '../lexer/sql-primitives';
import { castIntegerResults } from './rewrite-integer-results';
import { findTopLevel, maskCode, rewriteFunctionCalls } from './rewrite-utils';

/** Map a MySQL CAST/CONVERT target type onto SQLite expressions. Returns null for types SQLite already understands. */
export function castExpression(expr: string, rawType: string): string | null {
  const type = rawType
    .trim()
    .replace(/\s+(?:CHARACTER\s+SET|CHARSET)\s+\w+/i, '')
    .replace(/\s+COLLATE\s+\w+/i, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();
  if (/^(?:SIGNED|UNSIGNED)(?: (?:INTEGER|INT))?$/.test(type)) return `CAST(${expr} AS INTEGER)`;
  const char = /^(N?CHAR)(?:\s*\(\s*(\d+)\s*\))?$/.exec(type);
  if (char) {
    const text = castIntegerResults(expr);
    return char[2] ? `substr(CAST(${text} AS TEXT), 1, ${char[2]})` : `CAST(${text} AS TEXT)`;
  }
  const decimal = /^(?:DECIMAL|DEC|NUMERIC|FIXED)(?:\s*\(\s*\d+\s*(?:,\s*(\d+)\s*)?\))?$/.exec(type);
  if (decimal) return `ROUND(CAST(${expr} AS REAL), ${decimal[1] ?? '0'})`;
  if (/^(?:FLOAT|DOUBLE(?: PRECISION)?|REAL)(?:\s*\([^)]*\))?$/.test(type)) return `CAST(${expr} AS REAL)`;
  if (type === 'DATE') return `date(${expr})`;
  if (/^DATETIME(?:\s*\(\s*\d+\s*\))?$/.test(type)) return `datetime(${expr})`;
  if (/^TIME(?:\s*\(\s*\d+\s*\))?$/.test(type)) return `time(${expr})`;
  if (/^BINARY(?:\s*\(\s*\d+\s*\))?$/.test(type)) return `CAST(${expr} AS BLOB)`;
  if (type === 'JSON') return `json(${expr})`;
  return null;
}

/** Split `expr AS type` / `expr USING charset` at the last top-level keyword. */
function splitAtLast(argument: string, keyword: RegExp): { head: string; tail: string } | null {
  const masked = maskCode(argument);
  let found: { index: number; length: number } | null = null;
  let from = 0;
  for (;;) {
    const next = findTopLevel(masked, keyword, from);
    if (!next) break;
    found = next;
    from = next.index + next.length;
  }
  if (!found) return null;
  return { head: argument.slice(0, found.index).trim(), tail: argument.slice(found.index + found.length).trim() };
}

/**
 * Rewrite `CAST(x AS type)`, `CONVERT(x, type)` and `CONVERT(x USING charset)`.
 * `renames` maps the rewritten text back to the MySQL call so result headers keep their original name.
 */
export function rewriteCasts(sql: string, renames: Record<string, string>): string {
  return rewriteFunctionCalls(sql, ['CAST', 'CONVERT'], (fnName, argument) => {
    const original = `${fnName}(${argument})`;
    let rewritten: string | null = null;
    if (fnName === 'CAST') {
      const parts = splitAtLast(argument, /\bAS\b/i);
      if (parts?.head && parts.tail) rewritten = castExpression(parts.head, parts.tail);
    } else {
      const using = splitAtLast(argument, /\bUSING\b/i);
      if (using?.head) {
        rewritten = `CAST(${using.head} AS TEXT)`;
      } else {
        const pieces = splitTopLevelComma(argument);
        if (pieces.length === 2) rewritten = castExpression(pieces[0], pieces[1]);
      }
    }
    if (!rewritten) return original;
    renames[rewritten] = original;
    return rewritten;
  });
}
