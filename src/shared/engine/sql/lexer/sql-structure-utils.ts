import {
  consumeBlockComment,
  consumeLineComment,
  consumeQuoted,
  findMatchingParen,
  isMySqlLineCommentStart,
  normalizeIdentifier,
  parseLeadingIdentifier,
  quoteSqliteIdentifier,
  readKeyword,
  splitTopLevelComma,
  toSqlLiteral,
} from './sql-primitives';
import { isIdentifierToken, isWordToken, skipParenthesized, tokenizeSql, type SqlToken } from './sql-tokenizer';
import type { ParsedCreateTableMeta, ProcedureParam, TableColumnMeta } from '../types';

export { splitTopLevelComma, parseLeadingIdentifier, quoteSqliteIdentifier, toSqlLiteral };

const BLOCK_END_FOLLOWERS = new Set(['IF', 'LOOP', 'WHILE', 'REPEAT']);

function nextCodeWord(sql: string, start: number): { word: string; end: number } | null {
  let i = start;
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
    if (!/[A-Za-z_]/.test(ch)) return null;
    let end = i + 1;
    while (end < sql.length && /[A-Za-z0-9_$]/.test(sql[end])) end += 1;
    return { word: sql.slice(i, end).toUpperCase(), end };
  }
  return null;
}

/**
 * Split a routine into the text before its outer BEGIN and the body inside it.
 * Inline `CASE ... END` and `END REPEAT` / `END WHILE` do not close the routine.
 */
export function extractRoutineBody(sql: string): { preamble: string; body: string } | null {
  let beginIdx = -1;
  let i = 0;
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
    const word = nextCodeWord(sql, i);
    if (word && word.end - word.word.length === i && word.word === 'BEGIN') {
      beginIdx = i;
      break;
    }
    if (word && word.end - word.word.length === i) i = word.end;
    else i += 1;
  }
  if (beginIdx < 0) return null;

  const preamble = sql.slice(0, beginIdx).trim();
  const afterBegin = beginIdx + 'BEGIN'.length;
  let depth = 1;
  let caseDepth = 0;
  i = afterBegin;
  while (i < sql.length && depth > 0) {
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
    const word = nextCodeWord(sql, i);
    if (!word || word.end - word.word.length !== i) {
      i += 1;
      continue;
    }
    if (word.word === 'BEGIN') {
      depth += 1;
      i = word.end;
      continue;
    }
    if (word.word === 'CASE') {
      caseDepth += 1;
      i = word.end;
      continue;
    }
    if (word.word === 'END') {
      const follower = nextCodeWord(sql, word.end);
      if (follower && BLOCK_END_FOLLOWERS.has(follower.word)) {
        i = follower.end;
        continue;
      }
      if (caseDepth > 0) {
        caseDepth -= 1;
        i = follower?.word === 'CASE' ? follower.end : word.end;
        continue;
      }
      depth -= 1;
      if (depth === 0) {
        return { preamble, body: sql.slice(afterBegin, i).trim() };
      }
      i = word.end;
      continue;
    }
    i = word.end;
  }
  return null;
}

export function splitCommaSafe(raw: string): string[] {
  return splitTopLevelComma(raw);
}

function isTableLevelDefinition(definition: string): boolean {
  const trimmed = definition.trim();
  return /^(?:CONSTRAINT\b|PRIMARY\s+KEY\b|UNIQUE\b|CHECK\b|FOREIGN\s+KEY\b|(?:FULLTEXT|SPATIAL)\s+(?:INDEX|KEY)\b|(?:UNIQUE\s+)?(?:KEY|INDEX)\b)/i.test(
    trimmed,
  );
}

export function parseCreateTableMeta(createTableSql: string): ParsedCreateTableMeta | null {
  const normalized = createTableSql.trim().replace(/;\s*$/, '');
  let openParen = -1;
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = consumeQuoted(normalized, i, ch);
      continue;
    }
    if (isMySqlLineCommentStart(normalized, i)) {
      i = consumeLineComment(normalized, i + (ch === '#' ? 1 : 2));
      continue;
    }
    if (ch === '/' && normalized[i + 1] === '*') {
      i = consumeBlockComment(normalized, i);
      continue;
    }
    if (ch === '(') {
      openParen = i;
      break;
    }
    i += 1;
  }
  if (openParen < 0) return null;
  const closeParen = findMatchingParen(normalized, openParen);
  if (closeParen <= openParen) return null;

  const pieces = splitTopLevelComma(normalized.slice(openParen + 1, closeParen));
  if (pieces.length === 0) return null;
  const columns: TableColumnMeta[] = [];
  const tableConstraints: string[] = [];
  for (const piece of pieces) {
    const trimmed = piece.replace(/^\s*(?:--[^\n]*|#[^\n]*)/, '').trim();
    if (!trimmed) continue;
    if (isTableLevelDefinition(trimmed)) {
      tableConstraints.push(trimmed);
      continue;
    }
    const parsed = parseLeadingIdentifier(trimmed);
    if (!parsed) {
      tableConstraints.push(trimmed);
      continue;
    }
    columns.push({ name: parsed.identifier, definition: trimmed });
  }
  return { columns, tableConstraints, trailingClause: normalized.slice(closeParen + 1).trim() };
}

function referenceClauseEnd(tokens: SqlToken[], referencesIndex: number): number {
  let i = referencesIndex + 1;
  if (!isIdentifierToken(tokens[i])) return i;
  i += 1;
  while (tokens[i]?.value === '.' && isIdentifierToken(tokens[i + 1])) i += 2;
  if (tokens[i]?.value === '(') return skipParenthesized(tokens, i);
  return i;
}

function precededByDot(tokens: SqlToken[], index: number): boolean {
  const prev = tokens[index - 1];
  return prev?.value === '.' || prev?.value === '@' || prev?.value === ':';
}

/**
 * True when `identifier` is used as a name in `sql`, ignoring strings, comments,
 * and column lists that belong to another table (`REFERENCES users(id)`).
 */
export function sqlReferencesIdentifier(sql: string, identifier: string): boolean {
  const target = identifier.toLowerCase();
  const tokens = tokenizeSql(sql);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (isWordToken(token, 'REFERENCES')) {
      i = referenceClauseEnd(tokens, i) - 1;
      continue;
    }
    if (!isIdentifierToken(token) || precededByDot(tokens, i)) continue;
    if (token.value.toLowerCase() === target) return true;
  }
  return false;
}

export function rewriteSchemaSqlIdentifiers(sql: string, replacements: ReadonlyMap<string, string>): string {
  if (replacements.size === 0) return sql;
  const tokens = tokenizeSql(sql);
  let out = '';
  let cursor = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (isWordToken(token, 'REFERENCES')) {
      const end = referenceClauseEnd(tokens, i);
      const stop = tokens[end - 1]?.end ?? token.end;
      out += sql.slice(cursor, stop);
      cursor = stop;
      i = end - 1;
      continue;
    }
    if (!isIdentifierToken(token) || precededByDot(tokens, i)) continue;
    const nextName = replacements.get(token.value.toLowerCase());
    if (!nextName || nextName.toLowerCase() === token.value.toLowerCase()) continue;
    out += sql.slice(cursor, token.start);
    const quote = sql[token.start];
    out += token.type === 'quoted' && quote === '`' ? `\`${nextName.replace(/`/g, '``')}\`` : quoteSqliteIdentifier(nextName);
    cursor = token.end;
  }
  return out + sql.slice(cursor);
}

export function replaceLeadingIdentifier(
  definition: string,
  nextName: string,
  quoteIdentifier: (identifier: string) => string = quoteSqliteIdentifier,
): string {
  const parsed = parseLeadingIdentifier(definition);
  if (!parsed) return definition;
  return `${quoteIdentifier(nextName)} ${parsed.rest.trim()}`.trim();
}

export function parseProcedureParams(raw: string): ProcedureParam[] {
  const source = raw.trim();
  if (!source) return [];
  return splitTopLevelComma(source)
    .map((token) => {
      const normalized = token.trim().replace(/\s+/g, ' ');
      if (!normalized) return null;
      const match =
        /^(?:(IN|OUT|INOUT)\s+)?(?:`([^`]+)`|"([^"]+)"|([A-Za-z_][\w$]*))(?:\s+.+)?$/i.exec(normalized);
      if (!match) return null;
      const mode = (match[1]?.toUpperCase() ?? 'IN') as ProcedureParam['mode'];
      const name = match[2] || match[3] || match[4];
      if (!name) return null;
      return { name, mode } satisfies ProcedureParam;
    })
    .filter((param): param is ProcedureParam => param !== null);
}

export function quoteSqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function readRoutineKeyword(value: string, start: number, keyword: string): number | null {
  return readKeyword(value, start, keyword);
}

export function normalizeIdent(raw: string): string {
  return normalizeIdentifier(raw);
}
