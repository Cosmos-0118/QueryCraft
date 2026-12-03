import {
  consumeBlockComment,
  consumeLineComment,
  consumeQuoted,
  findMatchingParen,
  isInsideStringOrComment,
  isMySqlLineCommentStart,
} from '../lexer/sql-primitives';

/**
 * Same-length copy of `sql` where string/identifier contents and comments are blanked with `_`
 * (quotes stay). Regex searches on the mask give positions that are valid in the original text.
 */
export function maskCode(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = consumeQuoted(sql, i, ch);
      out += ch + '_'.repeat(Math.max(0, end - i - 2)) + (end - i >= 2 ? ch : '');
      i = end;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      const end = consumeLineComment(sql, i + (ch === '#' ? 1 : 2));
      out += '_'.repeat(end - i);
      i = end;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = consumeBlockComment(sql, i);
      out += '_'.repeat(end - i);
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_$]/;

function skipSpaceBack(sql: string, from: number): number {
  let i = from;
  while (i >= 0 && /\s/.test(sql[i])) i -= 1;
  return i;
}

function matchOpenParenBack(sql: string, closeIndex: number): number {
  let depth = 0;
  for (let i = closeIndex; i >= 0; i -= 1) {
    const ch = sql[i];
    if (ch === ')') depth += 1;
    if (ch === '(') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function quotedStartBack(sql: string, endIndex: number): number {
  const quote = sql[endIndex];
  let i = endIndex - 1;
  while (i >= 0) {
    if (sql[i] === quote) {
      if (i > 0 && sql[i - 1] === quote) i -= 2;
      else return i;
    } else {
      i -= 1;
    }
  }
  return -1;
}

function segmentStartBack(sql: string, endIndex: number): number {
  const ch = sql[endIndex];
  if (ch === "'" || ch === '"' || ch === '`') return quotedStartBack(sql, endIndex);
  if (!IDENT_PART.test(ch)) return -1;
  let i = endIndex;
  while (i >= 0 && IDENT_PART.test(sql[i])) i -= 1;
  return i + 1;
}

/** Start of a (possibly dotted/quoted) identifier or number that ends at `endIndex` (inclusive). */
function qualifiedStartBack(sql: string, endIndex: number): number {
  let start = segmentStartBack(sql, endIndex);
  while (start > 0 && sql[start - 1] === '.' && start - 2 >= 0) {
    const previous = segmentStartBack(sql, start - 2);
    if (previous < 0) break;
    start = previous;
  }
  return start;
}

export interface Operand {
  text: string;
  start: number;
  end: number;
}

/** The operand (literal, identifier, qualified name, call or parenthesised group) ending before `opIndex`. */
export function readOperandBack(sql: string, opIndex: number): Operand | null {
  const i = skipSpaceBack(sql, opIndex - 1);
  if (i < 0) return null;
  const end = i + 1;
  let start: number;
  const ch = sql[i];
  if (ch === ')') {
    const open = matchOpenParenBack(sql, i);
    if (open < 0) return null;
    start = open;
    const prefix = /[A-Za-z_][A-Za-z0-9_$]*\s*$/.exec(sql.slice(0, open));
    if (prefix) start -= prefix[0].length;
  } else {
    start = qualifiedStartBack(sql, i);
  }
  if (start < 0 || start >= end) return null;
  return { text: sql.slice(start, end).trim(), start, end };
}

/** The operand starting at or after `from`, including a leading sign and function-call arguments. */
export function readOperandForward(sql: string, from: number): Operand | null {
  let i = from;
  while (i < sql.length && /\s/.test(sql[i])) i += 1;
  if (i >= sql.length) return null;
  const start = i;
  if (sql[i] === '-' || sql[i] === '+') i += 1;
  const ch = sql[i];
  if (ch === '(') {
    const close = findMatchingParen(sql, i);
    if (close < 0) return null;
    return { text: sql.slice(start, close + 1), start, end: close + 1 };
  }
  if (ch === "'" || ch === '"' || ch === '`') {
    i = consumeQuoted(sql, i, ch);
  } else {
    const word = /^(?:\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_$]*)/.exec(sql.slice(i));
    if (!word) return null;
    i += word[0].length;
    if (IDENT_START.test(word[0][0]) && /^\s*\(/.test(sql.slice(i))) {
      const open = i + sql.slice(i).indexOf('(');
      const close = findMatchingParen(sql, open);
      if (close < 0) return null;
      i = close + 1;
    }
  }
  while (sql[i] === '.' && /[A-Za-z_`"]/.test(sql[i + 1] ?? '')) {
    const next = sql[i + 1];
    if (next === '`' || next === '"') i = consumeQuoted(sql, i + 1, next);
    else i += 1 + (/^[A-Za-z_][A-Za-z0-9_$]*/.exec(sql.slice(i + 1))?.[0].length ?? 0);
  }
  return { text: sql.slice(start, i), start, end: i };
}

/** Index of the first top-level (depth 0) match of `pattern` in `masked`, or -1. `pattern` must be sticky-free. */
export function findTopLevel(masked: string, pattern: RegExp, from = 0): { index: number; length: number } | null {
  const regex = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  let depth = 0;
  let cursor = from;
  while (cursor < masked.length) {
    const ch = masked[cursor];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (depth === 0) {
      regex.lastIndex = cursor;
      const match = regex.exec(masked);
      if (match && match.index === cursor) return { index: cursor, length: match[0].length };
    }
    cursor += 1;
  }
  return null;
}

/**
 * Replace every `NAME(...)` call (outside strings/comments) with `replacementBuilder(NAME, argument)`.
 * Nested calls are rewritten first, so the builder receives an already-rewritten argument.
 */
export function rewriteFunctionCalls(
  sql: string,
  functionNames: readonly string[],
  replacementBuilder: (fnName: string, argument: string) => string,
): string {
  const pattern = new RegExp(`\\b(${functionNames.join('|')})\\s*\\(`, 'gi');
  let output = '';
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sql)) !== null) {
    if (isInsideStringOrComment(sql, match.index)) continue;
    const fnName = match[1];
    const fnStart = match.index;
    const openParenIndex = pattern.lastIndex - 1;
    const closeIndex = findMatchingParen(sql, openParenIndex);
    if (closeIndex < 0) break;
    const argument = rewriteFunctionCalls(sql.slice(openParenIndex + 1, closeIndex), functionNames, replacementBuilder);
    output += sql.slice(cursor, fnStart);
    output += replacementBuilder(fnName.toUpperCase(), argument.trim());
    cursor = closeIndex + 1;
    pattern.lastIndex = cursor;
  }
  return output + sql.slice(cursor);
}
