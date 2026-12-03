import {
  collectCteBodyReadReferences,
  collectCteMetadata,
  collectFromClauseSources,
  collectReadReferences,
  JOIN_MARKERS,
  readTableReferenceAt,
  tableRefKey,
  tokenizeStatement,
  type SqlTableReference,
  type SqlTableSource,
} from './sql-table-refs';
import { isIdentifierToken, isWordToken, skipParenthesized, type SqlToken } from './sql-tokenizer';

export type { SqlTableReference } from './sql-table-refs';

export interface SqlPrivilegeTableTarget extends SqlTableReference {
  privilege: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'ALTER';
}

const INSERT_MODIFIERS = new Set(['LOW_PRIORITY', 'DELAYED', 'HIGH_PRIORITY', 'IGNORE']);
const DELETE_MODIFIERS = new Set(['LOW_PRIORITY', 'QUICK', 'IGNORE']);
const UPDATE_MODIFIERS = new Set(['LOW_PRIORITY', 'IGNORE']);

function skipJoinPredicate(tokens: SqlToken[], start: number, stopIndex: number): number {
  let depth = 0;
  let i = start;
  while (i < stopIndex) {
    const token = tokens[i];
    if (!token) break;
    if (token.type === 'symbol' && token.value === '(') depth += 1;
    else if (token.type === 'symbol' && token.value === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (token.type === 'word' && (token.upper === 'SET' || JOIN_MARKERS.has(token.upper))) return i;
      if (token.type === 'symbol' && token.value === ',') return i;
    }
    i += 1;
  }
  return i;
}

function collectUpdateTargets(
  tokens: SqlToken[],
  start: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
  stopIndex = tokens.length,
): number {
  let i = start;
  while (tokens[i]?.type === 'word' && UPDATE_MODIFIERS.has(tokens[i].upper)) i += 1;
  while (i < stopIndex) {
    const token = tokens[i];
    if (!token) break;
    if (token.type === 'word' && token.upper === 'SET') return i;
    if (token.type === 'symbol' && token.value === ',') {
      i += 1;
      continue;
    }
    if (token.type === 'word' && JOIN_MARKERS.has(token.upper)) {
      i += 1;
      continue;
    }
    if (token.type === 'word' && token.upper === 'ON') {
      i = skipJoinPredicate(tokens, i + 1, stopIndex);
      continue;
    }
    if (token.type === 'word' && token.upper === 'USING' && tokens[i + 1]?.value === '(') {
      i = skipParenthesized(tokens, i + 1);
      continue;
    }
    const parsed = readTableReferenceAt(tokens, i, cteNames);
    if (parsed.reference) addReference(parsed.reference);
    i = parsed.nextIndex > i ? parsed.nextIndex : i + 1;
  }
  return i;
}

function collectInsertTarget(
  tokens: SqlToken[],
  statementStart: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  let i = statementStart + 1;
  while (tokens[i]?.type === 'word' && INSERT_MODIFIERS.has(tokens[i].upper)) i += 1;
  if (isWordToken(tokens[i], 'INTO')) i += 1;
  const parsed = readTableReferenceAt(tokens, i, cteNames);
  if (parsed.reference) addReference(parsed.reference);
}

function collectIdentifierTargets(tokens: SqlToken[], start: number, end: number): string[] {
  const targets: string[] = [];
  let i = start;
  while (i < end) {
    const token = tokens[i];
    if (!token) break;
    if (token.type === 'symbol' && token.value === ',') {
      i += 1;
      continue;
    }
    if (isIdentifierToken(token)) {
      targets.push(token.value.toLowerCase());
      i += 1;
      continue;
    }
    i += 1;
  }
  return targets;
}

function resolveIdentifierTargets(
  names: string[],
  sources: SqlTableSource[],
  addReference: (reference: SqlTableReference) => void,
): void {
  for (const name of names) {
    const matched = sources.find(
      (source) => source.alias?.toLowerCase() === name || source.reference.table.toLowerCase() === name,
    );
    if (matched) addReference(matched.reference);
  }
}

function findWordTokenBeforeBoundaries(
  tokens: SqlToken[],
  start: number,
  word: string,
  boundaries: Set<string>,
): number {
  let i = start;
  while (i < tokens.length) {
    const token = tokens[i];
    if (!token || token.type !== 'word') {
      i += 1;
      continue;
    }
    if (token.upper === word) return i;
    if (boundaries.has(token.upper)) return -1;
    i += 1;
  }
  return -1;
}

function collectDeleteTargets(
  tokens: SqlToken[],
  statementStart: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  let i = statementStart + 1;
  while (tokens[i]?.type === 'word' && DELETE_MODIFIERS.has(tokens[i].upper)) i += 1;

  if (isWordToken(tokens[i], 'FROM')) {
    const usingIndex = findWordTokenBeforeBoundaries(
      tokens,
      i + 1,
      'USING',
      new Set(['WHERE', 'ORDER', 'LIMIT', 'RETURNING']),
    );
    if (usingIndex > i + 1) {
      const targetNames = collectIdentifierTargets(tokens, i + 1, usingIndex);
      if (targetNames.length > 0) {
        const sources: SqlTableSource[] = [];
        collectFromClauseSources(tokens, usingIndex + 1, cteNames, (source) => sources.push(source));
        resolveIdentifierTargets(targetNames, sources, addReference);
        if (sources.length > 0) {
          const anyResolved = targetNames.some((name) =>
            sources.some(
              (source) => source.alias?.toLowerCase() === name || source.reference.table.toLowerCase() === name,
            ),
          );
          if (!anyResolved) addReference(sources[0].reference);
        }
        return;
      }
    }
    const parsed = readTableReferenceAt(tokens, i + 1, cteNames);
    if (parsed.reference) addReference(parsed.reference);
    return;
  }

  const fromIndex = findWordTokenBeforeBoundaries(
    tokens,
    i,
    'FROM',
    new Set(['WHERE', 'ORDER', 'LIMIT', 'RETURNING']),
  );
  if (fromIndex === -1) return;
  const targetNames = collectIdentifierTargets(tokens, i, fromIndex);
  if (targetNames.length === 0) return;
  const sources: SqlTableSource[] = [];
  collectFromClauseSources(tokens, fromIndex + 1, cteNames, (source) => sources.push(source));
  resolveIdentifierTargets(targetNames, sources, addReference);
  if (sources.length > 0) {
    const anyResolved = targetNames.some((name) =>
      sources.some((source) => source.alias?.toLowerCase() === name || source.reference.table.toLowerCase() === name),
    );
    if (!anyResolved) addReference(sources[0].reference);
  }
}

function collectTruncateTarget(
  tokens: SqlToken[],
  statementStart: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  const index = isWordToken(tokens[statementStart + 1], 'TABLE') ? statementStart + 2 : statementStart + 1;
  const parsed = readTableReferenceAt(tokens, index, cteNames);
  if (parsed.reference) addReference(parsed.reference);
}

function collectAlterTarget(
  tokens: SqlToken[],
  statementStart: number,
  cteNames: Set<string>,
  addReference: (reference: SqlTableReference) => void,
): void {
  let i = statementStart + 1;
  if (isWordToken(tokens[i], 'IGNORE')) i += 1;
  if (!isWordToken(tokens[i], 'TABLE')) return;
  const parsed = readTableReferenceAt(tokens, i + 1, cteNames);
  if (parsed.reference) addReference(parsed.reference);
}

export function extractLeadingSqlVerb(sql: string): string | null {
  const tokens = tokenizeStatement(sql);
  if (tokens.length === 0) return null;
  const { statementStart } = collectCteMetadata(tokens);
  for (let i = statementStart; i < tokens.length; i += 1) {
    if (tokens[i].type === 'word') return tokens[i].upper;
  }
  return null;
}

export function extractPrivilegeTableTargets(sql: string): SqlPrivilegeTableTarget[] {
  const tokens = tokenizeStatement(sql);
  if (tokens.length === 0) return [];
  const targets: SqlPrivilegeTableTarget[] = [];
  const seen = new Set<string>();
  const addTarget = (reference: SqlTableReference, privilege: SqlPrivilegeTableTarget['privilege']) => {
    const key = `${privilege}:${tableRefKey(reference)}`;
    if (seen.has(key)) return;
    seen.add(key);
    targets.push({ ...reference, privilege });
  };

  const { names: cteNames, statementStart, bodyRanges } = collectCteMetadata(tokens);
  let leadingVerb: string | null = null;
  let verbIndex = statementStart;
  for (let i = statementStart; i < tokens.length; i += 1) {
    if (tokens[i].type === 'word') {
      leadingVerb = tokens[i].upper;
      verbIndex = i;
      break;
    }
  }
  if (!leadingVerb) return [];

  if (['SELECT', 'SHOW', 'DESC', 'DESCRIBE', 'EXPLAIN'].includes(leadingVerb)) {
    collectCteBodyReadReferences(tokens, bodyRanges, cteNames, (reference) => addTarget(reference, 'SELECT'));
    collectReadReferences(tokens, statementStart, tokens.length, cteNames, (reference) => addTarget(reference, 'SELECT'));
    return targets;
  }
  if (leadingVerb === 'INSERT' || leadingVerb === 'REPLACE') {
    collectInsertTarget(tokens, verbIndex, cteNames, (reference) => addTarget(reference, 'INSERT'));
    collectCteBodyReadReferences(tokens, bodyRanges, cteNames, (reference) => addTarget(reference, 'SELECT'));
    collectReadReferences(tokens, statementStart, tokens.length, cteNames, (reference) => addTarget(reference, 'SELECT'));
    return targets;
  }
  if (leadingVerb === 'UPDATE') {
    collectUpdateTargets(tokens, verbIndex + 1, cteNames, (reference) => addTarget(reference, 'UPDATE'));
    collectCteBodyReadReferences(tokens, bodyRanges, cteNames, (reference) => addTarget(reference, 'SELECT'));
    collectReadReferences(tokens, statementStart, tokens.length, cteNames, (reference) => addTarget(reference, 'SELECT'));
    return targets;
  }
  if (leadingVerb === 'DELETE') {
    const deleteTargets: SqlTableReference[] = [];
    const deleteSeen = new Set<string>();
    collectDeleteTargets(tokens, verbIndex, cteNames, (reference) => {
      const key = tableRefKey(reference);
      if (deleteSeen.has(key)) return;
      deleteSeen.add(key);
      deleteTargets.push(reference);
      addTarget(reference, 'DELETE');
    });
    collectCteBodyReadReferences(tokens, bodyRanges, cteNames, (reference) => addTarget(reference, 'SELECT'));
    const deleteTargetKeys = new Set(deleteTargets.map((reference) => tableRefKey(reference)));
    collectReadReferences(tokens, statementStart, tokens.length, cteNames, (reference) => {
      if (!deleteTargetKeys.has(tableRefKey(reference))) addTarget(reference, 'SELECT');
    });
    return targets;
  }
  if (leadingVerb === 'TRUNCATE') {
    collectTruncateTarget(tokens, verbIndex, cteNames, (reference) => addTarget(reference, 'DELETE'));
    return targets;
  }
  if (leadingVerb === 'ALTER') {
    collectAlterTarget(tokens, verbIndex, cteNames, (reference) => addTarget(reference, 'ALTER'));
  }
  return targets;
}

export function extractReferencedTables(sql: string): SqlTableReference[] {
  const references: SqlTableReference[] = [];
  const seen = new Set<string>();
  for (const target of extractPrivilegeTableTargets(sql)) {
    const key = tableRefKey(target);
    if (seen.has(key)) continue;
    seen.add(key);
    references.push({ database: target.database, table: target.table });
  }
  return references;
}
