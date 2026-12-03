import {
  isIdentifierToken,
  isWordToken,
  skipParenthesized,
  tokenizeSql,
  type SqlToken,
} from './sql-tokenizer';

export interface SqlTableReference {
  database?: string;
  table: string;
}

export const DISALLOWED_ALIAS_WORDS = new Set([
  'ON',
  'USING',
  'WHERE',
  'GROUP',
  'ORDER',
  'LIMIT',
  'HAVING',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'SET',
  'VALUES',
  'RETURNING',
  'FROM',
  'INTO',
  'BY',
  'OUTER',
  'LATERAL',
  'STRAIGHT_JOIN',
  'WINDOW',
  'QUALIFY',
  'FOR',
  'LOCK',
  'WHEN',
]);

export const CLAUSE_BOUNDARIES = new Set([
  'WHERE',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'WINDOW',
  'QUALIFY',
  'RETURNING',
  'FOR',
  'LOCK',
  'SET',
  'VALUES',
  'ON',
  'WHEN',
  'USING',
]);

export const JOIN_MARKERS = new Set([
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'NATURAL',
  'OUTER',
  'LATERAL',
  'STRAIGHT_JOIN',
]);

const FROM_INSIDE_FUNCTION = new Set(['EXTRACT', 'SUBSTRING', 'SUBSTR', 'TRIM', 'CONVERT']);

export interface CteBodyRange {
  start: number;
  end: number;
}

export interface CteMetadata {
  names: Set<string>;
  statementStart: number;
  bodyRanges: CteBodyRange[];
}

export function collectCteMetadata(tokens: SqlToken[]): CteMetadata {
  const names = new Set<string>();
  const bodyRanges: CteBodyRange[] = [];
  if (!isWordToken(tokens[0], 'WITH')) {
    return { names, statementStart: 0, bodyRanges };
  }

  let i = 1;
  if (isWordToken(tokens[i], 'RECURSIVE')) i += 1;

  while (i < tokens.length) {
    if (!isIdentifierToken(tokens[i])) break;
    names.add(tokens[i].value.toLowerCase());
    i += 1;
    if (tokens[i]?.type === 'symbol' && tokens[i]?.value === '(') {
      i = skipParenthesized(tokens, i);
    }
    if (isWordToken(tokens[i], 'AS')) i += 1;
    if (tokens[i]?.type !== 'symbol' || tokens[i]?.value !== '(') break;
    const bodyStart = i + 1;
    const afterBody = skipParenthesized(tokens, i);
    const bodyEnd = afterBody - 1;
    if (bodyStart <= bodyEnd) bodyRanges.push({ start: bodyStart, end: bodyEnd });
    i = afterBody;
    if (tokens[i]?.type === 'symbol' && tokens[i]?.value === ',') {
      i += 1;
      continue;
    }
    break;
  }
  return { names, statementStart: i, bodyRanges };
}

function readAlias(tokens: SqlToken[], start: number): { alias?: string; nextIndex: number } {
  let i = start;
  if (isWordToken(tokens[i], 'AS')) {
    i += 1;
    if (!isIdentifierToken(tokens[i])) return { nextIndex: i };
    return { alias: tokens[i].value, nextIndex: i + 1 };
  }
  if (!isIdentifierToken(tokens[i])) return { nextIndex: i };
  if (DISALLOWED_ALIAS_WORDS.has(tokens[i].upper)) return { nextIndex: i };
  return { alias: tokens[i].value, nextIndex: i + 1 };
}

function skipTableHints(tokens: SqlToken[], start: number): number {
  let i = start;
  while (isWordToken(tokens[i], 'USE') || isWordToken(tokens[i], 'FORCE') || isWordToken(tokens[i], 'IGNORE')) {
    if (!isWordToken(tokens[i + 1], 'INDEX') && !isWordToken(tokens[i + 1], 'KEY')) return i;
    i += 2;
    if (tokens[i]?.type === 'symbol' && tokens[i]?.value === '(') i = skipParenthesized(tokens, i);
  }
  return i;
}

export function readQualifiedName(
  tokens: SqlToken[],
  start: number,
): { reference: SqlTableReference; nextIndex: number } | null {
  const first = tokens[start];
  if (!isIdentifierToken(first)) return null;
  const segments: string[] = [first.value];
  let i = start + 1;
  while (tokens[i]?.type === 'symbol' && tokens[i]?.value === '.' && isIdentifierToken(tokens[i + 1])) {
    segments.push(tokens[i + 1].value);
    i += 2;
  }
  if (segments.length === 1) return { reference: { table: segments[0] }, nextIndex: i };
  return {
    reference: { database: segments[segments.length - 2], table: segments[segments.length - 1] },
    nextIndex: i,
  };
}

export interface ParsedTableReference {
  reference: SqlTableReference | null;
  alias?: string;
  nextIndex: number;
}

export function readTableReferenceAtDetailed(
  tokens: SqlToken[],
  start: number,
  cteNames: Set<string>,
): ParsedTableReference {
  if (tokens[start]?.type === 'symbol' && tokens[start]?.value === '(') {
    const afterParen = skipParenthesized(tokens, start);
    const aliasRead = readAlias(tokens, afterParen);
    return { reference: null, alias: aliasRead.alias, nextIndex: skipTableHints(tokens, aliasRead.nextIndex) };
  }
  const read = readQualifiedName(tokens, start);
  if (!read) return { reference: null, nextIndex: start + 1 };
  const aliasRead = readAlias(tokens, read.nextIndex);
  const nextIndex = skipTableHints(tokens, aliasRead.nextIndex);
  if (!read.reference.database && cteNames.has(read.reference.table.toLowerCase())) {
    return { reference: null, alias: aliasRead.alias, nextIndex };
  }
  return { reference: read.reference, alias: aliasRead.alias, nextIndex };
}

export function readTableReferenceAt(
  tokens: SqlToken[],
  start: number,
  cteNames: Set<string>,
): { reference: SqlTableReference | null; nextIndex: number } {
  const parsed = readTableReferenceAtDetailed(tokens, start, cteNames);
  return { reference: parsed.reference, nextIndex: parsed.nextIndex };
}

/** `FROM DUAL` is MySQL's virtual one-row table; it never needs a SELECT privilege. */
function isVirtualDual(reference: SqlTableReference): boolean {
  return !reference.database && reference.table.toLowerCase() === 'dual';
}

export interface SqlTableSource {
  reference: SqlTableReference;
  alias?: string;
}

function mergeCteNames(outer: Set<string>, inner: Iterable<string>): Set<string> {
  const names = new Set(outer);
  for (const name of inner) names.add(name);
  return names;
}

function scanParenthesizedQuery(
  tokens: SqlToken[],
  openIndex: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): number {
  const afterParen = skipParenthesized(tokens, openIndex);
  const inner = tokens.slice(openIndex + 1, Math.max(openIndex + 1, afterParen - 1));
  const meta = collectCteMetadata(inner);
  const names = mergeCteNames(cteNames, meta.names);
  collectCteBodyReadReferences(inner, meta.bodyRanges, names, addReference);
  collectReadReferences(inner, meta.statementStart, inner.length, names, addReference);
  return afterParen;
}

export function collectFromClauseSources(
  tokens: SqlToken[],
  start: number,
  cteNames: Set<string>,
  addSource: (source: SqlTableSource) => void,
  stopIndex = tokens.length,
): number {
  let i = start;
  while (i < stopIndex) {
    const token = tokens[i];
    if (!token) break;
    if (token.type === 'symbol' && (token.value === ')' || token.value === ';')) return i;
    if (token.type === 'word' && CLAUSE_BOUNDARIES.has(token.upper)) return i;
    if (token.type === 'symbol' && token.value === ',') {
      i += 1;
      continue;
    }
    if (token.type === 'word' && JOIN_MARKERS.has(token.upper)) {
      i += 1;
      continue;
    }
    if (token.type === 'word' && FROM_INSIDE_FUNCTION.has(token.upper) && tokens[i + 1]?.value === '(') {
      i = skipParenthesized(tokens, i + 1);
      continue;
    }
    if (token.type === 'symbol' && token.value === '(') {
      const afterParen = scanParenthesizedQuery(tokens, i, cteNames, (reference) => addSource({ reference }));
      const aliasRead = readAlias(tokens, afterParen);
      i = skipTableHints(tokens, aliasRead.nextIndex);
      continue;
    }
    const parsed = readTableReferenceAtDetailed(tokens, i, cteNames);
    if (parsed.reference && !isVirtualDual(parsed.reference)) addSource({ reference: parsed.reference, alias: parsed.alias });
    i = parsed.nextIndex > i ? parsed.nextIndex : i + 1;
  }
  return i;
}

export function collectReadReferences(
  tokens: SqlToken[],
  start: number,
  stopIndex: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  let i = start;
  while (i < stopIndex) {
    const token = tokens[i];
    if (!token) break;
    if (token.type === 'word' && FROM_INSIDE_FUNCTION.has(token.upper) && tokens[i + 1]?.value === '(') {
      i = skipParenthesized(tokens, i + 1);
      continue;
    }
    if (token.type === 'word' && (token.upper === 'FROM' || token.upper === 'JOIN' || token.upper === 'STRAIGHT_JOIN')) {
      i = collectFromClauseSources(tokens, i + 1, cteNames, (source) => addReference(source.reference), stopIndex);
      continue;
    }
    if (token.type === 'symbol' && token.value === '(') {
      i = scanParenthesizedQuery(tokens, i, cteNames, addReference);
      continue;
    }
    i += 1;
  }
}

export function collectCteBodyReadReferences(
  tokens: SqlToken[],
  bodyRanges: CteBodyRange[],
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  for (const body of bodyRanges) {
    const inner = tokens.slice(body.start, body.end + 1);
    const nested = collectCteMetadata(inner);
    const names = mergeCteNames(cteNames, nested.names);
    collectCteBodyReadReferences(inner, nested.bodyRanges, names, addReference);
    collectReadReferences(inner, nested.statementStart, inner.length, names, addReference);
  }
}

export function tableRefKey(reference: SqlTableReference): string {
  return `${reference.database?.toLowerCase() ?? ''}.${reference.table.toLowerCase()}`;
}

export function tokenizeStatement(sql: string): SqlToken[] {
  return tokenizeSql(sql);
}
