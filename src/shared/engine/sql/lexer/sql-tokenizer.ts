import {
  consumeBlockComment,
  consumeLineComment,
  consumeQuoted,
  isMySqlLineCommentStart,
} from './sql-primitives';

export type SqlTokenType = 'word' | 'quoted' | 'symbol';

export interface SqlToken {
  type: SqlTokenType;
  value: string;
  upper: string;
  start: number;
  end: number;
}

function isIdentifierStart(ch: string): boolean {
  return /[A-Za-z_]/.test(ch);
}

function isIdentifierChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      i = consumeLineComment(sql, i + (ch === '#' ? 1 : 2));
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      i = consumeBlockComment(sql, i);
      continue;
    }
    if (ch === "'") {
      i = consumeQuoted(sql, i, ch);
      continue;
    }
    if (ch === '"' || ch === '`') {
      const end = consumeQuoted(sql, i, ch);
      const raw = sql.slice(i + 1, Math.max(i + 1, end - 1));
      const unescaped = raw.split(ch + ch).join(ch);
      tokens.push({ type: 'quoted', value: unescaped, upper: unescaped.toUpperCase(), start: i, end });
      i = end;
      continue;
    }
    if (isIdentifierStart(ch)) {
      let end = i + 1;
      while (end < sql.length && isIdentifierChar(sql[end])) end += 1;
      const value = sql.slice(i, end);
      tokens.push({ type: 'word', value, upper: value.toUpperCase(), start: i, end });
      i = end;
      continue;
    }
    tokens.push({ type: 'symbol', value: ch, upper: ch, start: i, end: i + 1 });
    i += 1;
  }
  return tokens;
}

export function isIdentifierToken(token: SqlToken | undefined): boolean {
  if (!token) return false;
  return token.type === 'word' || token.type === 'quoted';
}

export function isWordToken(token: SqlToken | undefined, value: string): boolean {
  return Boolean(token && token.type === 'word' && token.upper === value);
}

export function skipParenthesized(tokens: SqlToken[], start: number): number {
  if (tokens[start]?.type !== 'symbol' || tokens[start]?.value !== '(') return start;
  let depth = 0;
  let i = start;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.type === 'symbol' && token.value === '(') depth += 1;
    else if (token.type === 'symbol' && token.value === ')') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return tokens.length;
}

const BOUNDARY_BEFORE = new Set(['.', '@', ':']);

/**
 * Replace identifiers. The token before the word is consulted, so `t./ *c* /col`
 * still sees the dot that a comment-split string replace would miss.
 */
export function replaceSqlIdentifiers(sql: string, replacements: ReadonlyMap<string, string>): string {
  if (replacements.size === 0) return sql;
  const tokens = tokenizeSql(sql);
  let out = '';
  let cursor = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!isIdentifierToken(token)) continue;
    const prev = tokens[i - 1];
    if (prev && BOUNDARY_BEFORE.has(prev.value)) continue;
    const replacement = replacements.get(token.value.toLowerCase());
    if (replacement === undefined) continue;
    out += sql.slice(cursor, token.start);
    out += replacement;
    cursor = token.end;
  }
  return out + sql.slice(cursor);
}
