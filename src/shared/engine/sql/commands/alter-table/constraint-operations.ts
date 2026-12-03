import type { QueryResult } from '@/types/database';
import { findMatchingParen, parseLeadingIdentifier, quoteSqliteIdentifier, splitTopLevelComma } from '../../lexer/sql-primitives';
import type { SqlJsDatabase, TableColumnMeta } from '../../types';
import type { SqlCommandContext } from '../command-context';
import { getCreateTableMeta, rebuildTableWithSpec, specsOf } from './table-rebuilder';

type Outcome = QueryResult | string | null;
type ConstraintKind = 'primary' | 'foreign' | 'unique' | 'check' | 'other';

export interface NamedConstraint {
  /** Explicit name, or the name MySQL would generate (`t_ibfk_1`, `t_chk_1`, first column, `PRIMARY`). */
  name: string;
  kind: ConstraintKind;
  sql: string;
  columns: string[];
}

const KIND_PATTERNS: Array<[RegExp, ConstraintKind]> = [
  [/^PRIMARY\s+KEY\b/i, 'primary'],
  [/^FOREIGN\s+KEY\b/i, 'foreign'],
  [/^UNIQUE\b/i, 'unique'],
  [/^CHECK\b/i, 'check'],
];

function columnList(body: string): string[] {
  const open = body.indexOf('(');
  const close = open < 0 ? -1 : findMatchingParen(body, open);
  if (close < 0) return [];
  return splitTopLevelComma(body.slice(open + 1, close)).map((part) => parseLeadingIdentifier(part)?.identifier ?? part.trim());
}

export function listConstraints(table: string, constraints: string[]): NamedConstraint[] {
  let foreignCount = 0;
  let checkCount = 0;
  return constraints.map((sql) => {
    let body = sql.trim();
    let explicit: string | undefined;
    const named = /^CONSTRAINT\s+/i.exec(body);
    if (named) {
      const id = parseLeadingIdentifier(body.slice(named[0].length));
      if (id) {
        explicit = id.identifier;
        body = id.rest.trim();
      }
    }
    const kind = KIND_PATTERNS.find(([pattern]) => pattern.test(body))?.[1] ?? 'other';
    if (kind === 'foreign') foreignCount += 1;
    if (kind === 'check') checkCount += 1;
    const columns = columnList(body);
    const generated = kind === 'primary' ? 'PRIMARY'
      : kind === 'foreign' ? `${table}_ibfk_${foreignCount}`
        : kind === 'check' ? `${table}_chk_${checkCount}`
          : (columns[0] ?? '');
    return { name: explicit ?? generated, kind, sql, columns };
  });
}

/** Predicate for `rebuildTableWithSpec` that removes exactly one occurrence of `constraintSql`. */
export function withoutConstraint(constraintSql: string): (constraint: string) => boolean {
  let removed = false;
  return (constraint) => {
    if (removed || constraint !== constraintSql) return true;
    removed = true;
    return false;
  };
}

function requireNotNull(definition: string): string {
  return /\bNOT\s+NULL\b/i.test(definition) ? definition : `${definition} NOT NULL`;
}

function failureOf(result: QueryResult): Outcome {
  return result.error ? result : null;
}

export function dropNamedConstraint(
  ctx: SqlCommandContext,
  db: SqlJsDatabase,
  table: string,
  columns: TableColumnMeta[],
  name: string,
  filter: 'foreign' | 'check' | 'any',
): Outcome {
  const target = listConstraints(table, getCreateTableMeta(db, table)?.tableConstraints ?? []).find(
    (constraint) => constraint.name.toLowerCase() === name.toLowerCase() && (filter === 'any' || constraint.kind === filter),
  );
  if (!target) {
    return filter === 'foreign'
      ? `Can't DROP FOREIGN KEY '${name}'; check that it exists`
      : `Can't DROP '${name}'; check that column/key exists`;
  }
  return failureOf(rebuildTableWithSpec(db, table, specsOf(columns), ctx.rawSql, ctx.startTime, [], withoutConstraint(target.sql)));
}

export function dropPrimaryKey(ctx: SqlCommandContext, db: SqlJsDatabase, table: string, columns: TableColumnMeta[]): Outcome {
  const primary = listConstraints(table, getCreateTableMeta(db, table)?.tableConstraints ?? []).find((c) => c.kind === 'primary');
  const inline = columns.filter((column) => /\bPRIMARY\s+KEY\b/i.test(column.definition));
  if (!primary && inline.length === 0) return "Can't DROP 'PRIMARY'; check that column/key exists";
  // MySQL primary key columns are NOT NULL, and they stay NOT NULL after the key is dropped.
  const keyColumns = new Set([...inline.map((column) => column.name), ...(primary?.columns ?? [])].map((name) => name.toLowerCase()));
  const spec = columns.map((column) => {
    const stripped = column.definition.replace(/\s+PRIMARY\s+KEY(?:\s+AUTOINCREMENT)?/i, '');
    const definition = keyColumns.has(column.name.toLowerCase()) ? requireNotNull(stripped) : stripped;
    return { name: column.name, definition, sourceName: column.name };
  });
  const keep = primary ? withoutConstraint(primary.sql) : () => true;
  return failureOf(rebuildTableWithSpec(db, table, spec, ctx.rawSql, ctx.startTime, [], keep));
}

export function addPrimaryKey(
  ctx: SqlCommandContext,
  db: SqlJsDatabase,
  table: string,
  columns: TableColumnMeta[],
  keyColumns: string[],
  quotedColumns: string,
): Outcome {
  const existing = listConstraints(table, getCreateTableMeta(db, table)?.tableConstraints ?? []).some((c) => c.kind === 'primary')
    || columns.some((column) => /\bPRIMARY\s+KEY\b/i.test(column.definition));
  if (existing) return 'Multiple primary key defined';
  const wanted = new Set(keyColumns.map((name) => name.toLowerCase()));
  for (const name of keyColumns) {
    if (!columns.some((column) => column.name.toLowerCase() === name.toLowerCase())) return `Key column '${name}' doesn't exist in table`;
  }
  const spec = columns.map((column) => ({
    name: column.name,
    definition: wanted.has(column.name.toLowerCase()) ? requireNotNull(column.definition) : column.definition,
    sourceName: column.name,
  }));
  return failureOf(rebuildTableWithSpec(db, table, spec, ctx.rawSql, ctx.startTime, [`PRIMARY KEY (${quotedColumns})`]));
}

/** Reject an added foreign key when existing rows already violate it, as MySQL does. */
export function assertForeignKeysHold(db: SqlJsDatabase, table: string): void {
  const violations = db.exec(`PRAGMA foreign_key_check(${quoteSqliteIdentifier(table)})`);
  if ((violations[0]?.values.length ?? 0) > 0) {
    throw new Error('Cannot add or update a child row: a foreign key constraint fails');
  }
}
