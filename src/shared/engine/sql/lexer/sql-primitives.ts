/** Quote-, comment-, and escape-aware SQL scanning used by every other SQL module. */

export function isMySqlLineCommentStart(sql: string, index: number): boolean {
  const ch = sql[index];
  if (ch === '#') return true;
  if (ch !== '-' || sql[index + 1] !== '-') return false;
  const third = sql[index + 2];
  if (third === undefined) return true;
  return /\s/.test(third) || third.charCodeAt(0) <= 31;
}

export function isEscapedByBackslash(sql: string, index: number): boolean {
  let slashCount = 0;
  let cursor = index - 1;
  while (cursor >= 0 && sql[cursor] === '\\') {
    slashCount += 1;
    cursor -= 1;
  }
  return slashCount % 2 === 1;
}

export function consumeQuoted(sql: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < sql.length) {
    const ch = sql[i];
    const next = i + 1 < sql.length ? sql[i + 1] : '';
    if (quote !== '`' && ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      if (next === quote) {
        i += 2;
        continue;
      }
      return i + 1;
    }
    i += 1;
  }
  return sql.length;
}

export function consumeLineComment(sql: string, start: number): number {
  let i = start;
  while (i < sql.length && sql[i] !== '\n') i += 1;
  return i;
}

export function consumeBlockComment(sql: string, start: number): number {
  let i = start + 2;
  while (i < sql.length) {
    if (sql[i] === '*' && sql[i + 1] === '/') return i + 2;
    i += 1;
  }
  return sql.length;
}

function conditionalCommentBody(blockInner: string): string | null {
  const match = /^!(\d{5})?([\s\S]*)$/.exec(blockInner);
  if (!match) return null;
  return match[2] ?? '';
}

/**
 * Strip comments. Non-newline block comments become a space so `SELECT/*c*\/1`
 * stays two tokens. MySQL conditional comments `/*!50000 expr *\/` keep `expr`.
 */
export function stripSqlComments(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = consumeQuoted(sql, i, ch);
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      const end = consumeLineComment(sql, i + (ch === '#' ? 1 : 2));
      if (sql[end] === '\n') out += '\n';
      i = end;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = consumeBlockComment(sql, i);
      const inner = sql.slice(i + 2, Math.max(i + 2, end - 2));
      const conditional = conditionalCommentBody(inner);
      if (conditional !== null) {
        out += conditional;
      } else if (inner.includes('\n')) {
        for (const blockCh of inner) {
          if (blockCh === '\n') out += '\n';
        }
      } else {
        out += ' ';
      }
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out.trim();
}

export interface CodeTransformOptions {
  /** When false, backtick identifiers stay inside the transformed code (needed for MOD/DIV). */
  opaqueBackticks?: boolean;
}

/**
 * Apply `transformer` only to code. Strings and comments are copied through.
 * Backticks are opaque by default so identifier text is not rewritten by regexes.
 */
export function transformSqlCodeSegments(
  sql: string,
  transformer: (segment: string) => string,
  options: CodeTransformOptions = {},
): string {
  const opaqueBackticks = options.opaqueBackticks !== false;
  let out = '';
  let cursor = 0;
  let i = 0;

  const flush = (end: number) => {
    if (end > cursor) out += transformer(sql.slice(cursor, end));
  };

  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || (opaqueBackticks && ch === '`')) {
      flush(i);
      const end = consumeQuoted(sql, i, ch);
      out += sql.slice(i, end);
      i = end;
      cursor = i;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      flush(i);
      const prefixLen = ch === '#' ? 1 : 2;
      const end = consumeLineComment(sql, i + prefixLen);
      out += sql.slice(i, end);
      i = end;
      cursor = i;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      flush(i);
      const end = consumeBlockComment(sql, i);
      out += sql.slice(i, end);
      i = end;
      cursor = i;
      continue;
    }
    i += 1;
  }
  flush(sql.length);
  return out;
}

/** True when `index` sits inside a string literal or comment. Backticks count as code. */
export function isInsideStringOrComment(sql: string, index: number): boolean {
  let i = 0;
  while (i < index && i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const end = consumeQuoted(sql, i, ch);
      if (index < end) return true;
      i = end;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      const end = consumeLineComment(sql, i + (ch === '#' ? 1 : 2));
      if (index < end) return true;
      i = end;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = consumeBlockComment(sql, i);
      if (index < end) return true;
      i = end;
      continue;
    }
    i += 1;
  }
  return false;
}

export function maskSqlLiterals(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const end = consumeQuoted(sql, i, ch);
      out += "''";
      i = end;
      continue;
    }
    if (ch === '`') {
      const end = consumeQuoted(sql, i, ch);
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    if (isMySqlLineCommentStart(sql, i)) {
      const end = consumeLineComment(sql, i + (ch === '#' ? 1 : 2));
      out += ' ';
      i = end;
      continue;
    }
    if (ch === '/' && sql[i + 1] === '*') {
      const end = consumeBlockComment(sql, i);
      const inner = sql.slice(i + 2, Math.max(i + 2, end - 2));
      const conditional = conditionalCommentBody(inner);
      out += conditional ?? ' ';
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/** Code-only text for validators: comments removed, string contents masked, whitespace collapsed. */
export function sqlForAnalysis(sql: string): string {
  return maskSqlLiterals(stripSqlComments(sql)).replace(/\s+/g, ' ').trim();
}

export function findMatchingParen(sql: string, openIndex: number): number {
  if (sql[openIndex] !== '(') return -1;
  let depth = 0;
  let i = openIndex;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = consumeQuoted(sql, i, ch);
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
    if (ch === '(') depth += 1;
    if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

export function splitTopLevelComma(raw: string): string[] {
  const out: string[] = [];
  let current = '';
  let depth = 0;
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = consumeQuoted(raw, i, ch);
      current += raw.slice(i, end);
      i = end;
      continue;
    }
    if (isMySqlLineCommentStart(raw, i)) {
      const end = consumeLineComment(raw, i + (ch === '#' ? 1 : 2));
      current += raw.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '/' && raw[i + 1] === '*') {
      const end = consumeBlockComment(raw, i);
      current += raw.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      const piece = current.trim();
      if (piece) out.push(piece);
      current = '';
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  const tail = current.trim();
  if (tail) out.push(tail);
  return out;
}

export function normalizeIdentifier(raw: string): string {
  const value = raw.trim();
  if (!value) return value;
  const quote = value[0];
  if ((quote === "'" || quote === '"' || quote === '`') && value.endsWith(quote) && value.length >= 2) {
    const inner = value.slice(1, -1);
    return inner.split(quote + quote).join(quote);
  }
  return value;
}

export function quoteSqliteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export function quoteSqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function isProperlyQuoted(value: string, quote: string): boolean {
  if (value.length < 2 || value[0] !== quote || value[value.length - 1] !== quote) return false;
  let i = 1;
  while (i < value.length - 1) {
    if (value[i] === '\\' && quote !== '`') {
      i += 2;
      continue;
    }
    if (value[i] === quote) {
      if (value[i + 1] === quote) {
        i += 2;
        continue;
      }
      return false;
    }
    i += 1;
  }
  return true;
}

export function toSqlLiteral(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return 'NULL';
  if (/^null$/i.test(trimmed)) return 'NULL';
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  if (isProperlyQuoted(trimmed, "'")) return trimmed;
  if (isProperlyQuoted(trimmed, '"')) {
    const inner = trimmed.slice(1, -1).split('""').join('"').replace(/\\"/g, '"');
    return quoteSqlLiteral(inner);
  }
  return quoteSqlLiteral(trimmed);
}

export function parseLeadingIdentifier(raw: string): { identifier: string; rest: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const quote = trimmed[0];
  if (quote === '`' || quote === '"' || quote === "'") {
    const end = consumeQuoted(trimmed, 0, quote);
    if (end <= 1 || trimmed[end - 1] !== quote) return null;
    const identifier = normalizeIdentifier(trimmed.slice(0, end));
    return { identifier, rest: trimmed.slice(end) };
  }
  const match = /^([A-Za-z_][\w$]*)([\s\S]*)$/.exec(trimmed);
  if (!match) return null;
  return { identifier: match[1], rest: match[2] ?? '' };
}

export interface IdentifierSegment {
  raw: string;
  value: string;
  nextIndex: number;
}

export function readIdentifierSegment(value: string, start: number): IdentifierSegment | null {
  const ch = value[start];
  if (!ch) return null;
  if (ch === '`' || ch === '"' || ch === "'") {
    const end = consumeQuoted(value, start, ch);
    if (end <= start + 1 || value[end - 1] !== ch) return null;
    return {
      raw: value.slice(start, end),
      value: normalizeIdentifier(value.slice(start, end)),
      nextIndex: end,
    };
  }
  const unquoted = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(value.slice(start));
  if (!unquoted) return null;
  return { raw: unquoted[0], value: unquoted[0], nextIndex: start + unquoted[0].length };
}

export function skipWhitespace(value: string, start: number): number {
  let i = start;
  while (i < value.length && /\s/.test(value[i])) i += 1;
  return i;
}

export interface QualifiedIdentifier {
  raw: string;
  values: string[];
  nextIndex: number;
}

export function readQualifiedIdentifier(value: string, start: number): QualifiedIdentifier | null {
  let i = skipWhitespace(value, start);
  const first = readIdentifierSegment(value, i);
  if (!first) return null;
  const values = [first.value];
  const rawParts = [first.raw];
  i = first.nextIndex;
  while (true) {
    const after = skipWhitespace(value, i);
    if (value[after] !== '.') break;
    const next = readIdentifierSegment(value, skipWhitespace(value, after + 1));
    if (!next) return null;
    values.push(next.value);
    rawParts.push(next.raw);
    i = next.nextIndex;
  }
  return { raw: rawParts.join('.'), values, nextIndex: i };
}

export function readKeyword(value: string, start: number, keyword: string): number | null {
  const i = skipWhitespace(value, start);
  const candidate = value.slice(i, i + keyword.length);
  if (candidate.toUpperCase() !== keyword) return null;
  const next = value[i + keyword.length] ?? '';
  if (/[A-Za-z0-9_$]/.test(next)) return null;
  return i + keyword.length;
}
