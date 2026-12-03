import type { QueryResult } from '@/types/database';
import { quoteSqliteIdentifier, parseLeadingIdentifier } from '../../lexer/sql-primitives';
import { replaceLeadingIdentifier } from '../../lexer/sql-structure-utils';
import { rewriteCreateTable } from '../../translation/ddl-rewriter';
import { rewriteExpressions } from '../../translation/expression-rewriter';
import type { RebuildColumnSpec, SqlJsDatabase, TableColumnMeta } from '../../types';
import type { SqlCommandContext } from '../command-context';
import {
  parseAlterTable,
  stripDefaultClause,
  type AlterTableOperation,
  type ColumnPosition,
} from './alter-table-parser';
import {
  addPrimaryKey,
  assertForeignKeysHold,
  dropNamedConstraint,
  dropPrimaryKey,
} from './constraint-operations';
import { addIndex, addUniqueKey, dropIndex, quoteCols, renameIndex } from './index-operations';
import { getTableColumnMeta, rebuildTableWithSpec, specsOf } from './table-rebuilder';
import { applyTableOptions } from './table-options';

type Outcome = QueryResult | string | null;

function normalizeDefinition(definition: string): string {
  const rewritten = rewriteExpressions(definition).sql;
  const wrapped = rewriteCreateTable(`CREATE TABLE __qc_alter_norm (${rewritten})`);
  const match = /^CREATE\s+TABLE\s+__qc_alter_norm\s*\(([\s\S]*)\)$/i.exec(wrapped.sql.trim());
  return (match?.[1] ?? rewritten).trim();
}

function translateDefault(expression: string): string {
  const seeded = expression
    .replace(/\bNOW\s*\(\s*\)/gi, "(datetime('now'))")
    .replace(/\bCURDATE\s*\(\s*\)/gi, "(date('now'))")
    .replace(/\bCURTIME\s*\(\s*\)/gi, "(time('now'))")
    .replace(/\bCURRENT_TIMESTAMP(?:\s*\(\s*\))?/gi, "(datetime('now'))");
  return rewriteExpressions(seeded).sql;
}

function place(columns: RebuildColumnSpec[], next: RebuildColumnSpec, position?: ColumnPosition): string | null {
  if (!position) {
    columns.push(next);
    return null;
  }
  if (position.first) {
    columns.unshift(next);
    return null;
  }
  const index = columns.findIndex((column) => column.name.toLowerCase() === (position.after ?? '').toLowerCase());
  if (index < 0) return `Unknown column '${position.after}'`;
  columns.splice(index + 1, 0, next);
  return null;
}

function failureOf(result: QueryResult): Outcome {
  return result.error ? result : null;
}

export function handleAlterTable(ctx: SqlCommandContext): QueryResult | null {
  if (!/^ALTER\s+TABLE\b/i.test(ctx.cleaned.trim())) return null;
  const parsed = parseAlterTable(ctx.cleaned);
  if (!parsed.ok) return ctx.fail(parsed.error);
  const dbName = parsed.database ? (ctx.resolveDatabaseName(parsed.database) ?? parsed.database) : ctx.getActiveDatabase();
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (dbName !== ctx.getActiveDatabase()) {
    return ctx.fail(`ALTER TABLE on '${dbName}.${parsed.table}' requires that database to be selected`);
  }
  let tableName = parsed.table;
  try {
    db.run('SAVEPOINT __qc_alter');
    for (const operation of parsed.operations) {
      const failure = applyOperation(ctx, db, tableName, operation);
      if (typeof failure === 'string') {
        if (failure.startsWith('__rename__:')) {
          tableName = failure.slice('__rename__:'.length);
          continue;
        }
        throw new Error(failure);
      }
      if (failure) throw new Error(failure.error ?? 'ALTER TABLE failed');
    }
    db.run('RELEASE SAVEPOINT __qc_alter');
    return ctx.ok();
  } catch (error) {
    try { db.run('ROLLBACK TO SAVEPOINT __qc_alter'); } catch { /* no savepoint */ }
    try { db.run('RELEASE SAVEPOINT __qc_alter'); } catch { /* already cleared */ }
    return ctx.fail(error instanceof Error ? error.message : String(error));
  }
}

function applyOperation(
  ctx: SqlCommandContext,
  db: SqlJsDatabase,
  tableName: string,
  operation: AlterTableOperation,
): Outcome {
  const columnsMeta = getTableColumnMeta(db, tableName);
  if (columnsMeta.length === 0 && operation.kind !== 'rename-table') {
    return `Table '${tableName}' doesn't exist`;
  }
  const rebuild = (spec: RebuildColumnSpec[], extra: string[] = []): Outcome =>
    failureOf(rebuildTableWithSpec(db, tableName, spec, ctx.rawSql, ctx.startTime, extra));
  const replaceColumn = (name: string, definition: string): RebuildColumnSpec[] => columnsMeta.map((column) => (
    column.name.toLowerCase() === name.toLowerCase()
      ? { name: column.name, definition, sourceName: column.name }
      : { name: column.name, definition: column.definition, sourceName: column.name }
  ));

  switch (operation.kind) {
    case 'rename-table':
      db.run(`ALTER TABLE ${quoteSqliteIdentifier(tableName)} RENAME TO ${quoteSqliteIdentifier(operation.name)}`);
      return `__rename__:${operation.name}`;
    case 'table-options':
      applyTableOptions(db, tableName, operation);
      return null;
    case 'add-index':
      return addIndex(db, tableName, operation.unique, operation.columns, operation.name);
    case 'add-unique':
      return addUniqueKey(db, tableName, operation.columns, operation.name);
    case 'drop-index':
      return dropIndex(ctx, db, tableName, columnsMeta, operation.name);
    case 'rename-index':
      return renameIndex(db, tableName, operation.from, operation.to);
    case 'modify':
    case 'change':
    case 'add-column':
      return rebuildColumns(ctx, db, tableName, columnsMeta, operation);
    case 'rename-column': {
      if (!columnsMeta.some((column) => column.name.toLowerCase() === operation.from.toLowerCase())) {
        return `Unknown column '${operation.from}' in '${tableName}'`;
      }
      if (columnsMeta.some((column) => column.name.toLowerCase() === operation.to.toLowerCase()
        && column.name.toLowerCase() !== operation.from.toLowerCase())) {
        return `Duplicate column name '${operation.to}' in '${tableName}'`;
      }
      return rebuild(columnsMeta.map((column) => column.name.toLowerCase() === operation.from.toLowerCase()
        ? { name: operation.to, definition: replaceLeadingIdentifier(column.definition, operation.to), sourceName: column.name }
        : { name: column.name, definition: column.definition, sourceName: column.name }));
    }
    case 'drop-column': {
      const remaining = columnsMeta.filter((column) => column.name.toLowerCase() !== operation.name.toLowerCase());
      if (remaining.length === columnsMeta.length) return `Unknown column '${operation.name}' in '${tableName}'`;
      if (remaining.length === 0) return 'Cannot drop all columns from a table.';
      return rebuild(specsOf(remaining));
    }
    case 'drop-primary-key':
      return dropPrimaryKey(ctx, db, tableName, columnsMeta);
    case 'drop-foreign-key':
      return dropNamedConstraint(ctx, db, tableName, columnsMeta, operation.name, 'foreign');
    case 'drop-constraint':
      return dropNamedConstraint(ctx, db, tableName, columnsMeta, operation.name, operation.only ?? 'any');
    case 'set-default':
    case 'drop-default': {
      const existing = columnsMeta.find((column) => column.name.toLowerCase() === operation.column.toLowerCase());
      if (!existing) return `Unknown column '${operation.column}' in '${tableName}'`;
      const stripped = stripDefaultClause(existing.definition);
      const next = operation.kind === 'drop-default' ? stripped : `${stripped} DEFAULT ${translateDefault(operation.expression)}`;
      return rebuild(replaceColumn(operation.column, next));
    }
    case 'add-primary-key': {
      const names = quoteCols(operation.columns).split(',').map((part) => parseLeadingIdentifier(part.trim())?.identifier ?? part.trim());
      return addPrimaryKey(ctx, db, tableName, columnsMeta, names, quoteCols(operation.columns));
    }
    case 'add-check':
      return rebuild(specsOf(columnsMeta), [`CHECK ${translateDefault(operation.expression)}`]);
    case 'add-constraint':
      return rebuild(specsOf(columnsMeta), [`CONSTRAINT ${translateDefault(operation.body)}`]);
    case 'add-foreign-key': {
      const result = rebuild(specsOf(columnsMeta), [translateDefault(operation.clause)]);
      if (result) return result;
      assertForeignKeysHold(db, tableName);
      return null;
    }
  }
}

function rebuildColumns(
  ctx: SqlCommandContext,
  db: SqlJsDatabase,
  tableName: string,
  columnsMeta: TableColumnMeta[],
  operation: Extract<AlterTableOperation, { kind: 'modify' | 'change' | 'add-column' }>,
): Outcome {
  if (operation.kind === 'add-column') {
    const definition = normalizeDefinition(operation.definition);
    const parsed = parseLeadingIdentifier(definition);
    if (!parsed) return 'Invalid ALTER TABLE ADD COLUMN syntax';
    if (columnsMeta.some((column) => column.name.toLowerCase() === parsed.identifier.toLowerCase())) {
      return `Duplicate column name '${parsed.identifier}' in '${tableName}'`;
    }
    const spec = specsOf(columnsMeta);
    const placed = place(spec, { name: parsed.identifier, definition }, operation.position);
    if (placed) return `${placed} in '${tableName}' for AFTER clause`;
    return failureOf(rebuildTableWithSpec(db, tableName, spec, ctx.rawSql, ctx.startTime));
  }
  const definition = normalizeDefinition(operation.definition);
  const parsed = parseLeadingIdentifier(definition);
  if (!parsed) return `Invalid ALTER TABLE ${operation.kind.toUpperCase()} syntax`;
  const sourceName = operation.kind === 'change' ? operation.from : parsed.identifier;
  if (!columnsMeta.some((column) => column.name.toLowerCase() === sourceName.toLowerCase())) {
    return `Unknown column '${sourceName}' in '${tableName}'`;
  }
  const spec = columnsMeta.map((column) => column.name.toLowerCase() === sourceName.toLowerCase()
    ? { name: parsed.identifier, definition, sourceName: column.name }
    : { name: column.name, definition: column.definition, sourceName: column.name });
  if (operation.position) {
    const current = spec.findIndex((column) => column.sourceName?.toLowerCase() === sourceName.toLowerCase());
    if (current >= 0) {
      const [moved] = spec.splice(current, 1);
      const placed = place(spec, moved, operation.position);
      if (placed) return `${placed} in '${tableName}' for AFTER clause`;
    }
  }
  return failureOf(rebuildTableWithSpec(db, tableName, spec, ctx.rawSql, ctx.startTime));
}
