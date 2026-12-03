import type { QueryResult } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { quoteSqlLiteral, quoteSqliteIdentifier } from '../../lexer/sql-primitives';
import { parseCreateTableMeta, rewriteSchemaSqlIdentifiers, sqlReferencesIdentifier } from '../../lexer/sql-structure-utils';
import type { ParsedCreateTableMeta, RebuildColumnSpec, SchemaObjectSnapshot, SqlJsDatabase, TableColumnMeta } from '../../types';

export function getCreateTableMeta(db: SqlJsDatabase, tableName: string): ParsedCreateTableMeta | null {
  const rows = db.exec(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND lower(name) = lower(${quoteSqlLiteral(tableName)}) LIMIT 1`,
  );
  const rawSql = String(rows[0]?.values[0]?.[0] ?? '').trim();
  if (!rawSql) return null;
  return parseCreateTableMeta(rawSql);
}

function buildColumnDefinitionFromPragma(row: unknown[], solePrimaryKey: boolean): string {
  const name = String(row[1] ?? '');
  const type = String(row[2] ?? 'TEXT').trim() || 'TEXT';
  const notNull = Number(row[3] ?? 0) === 1;
  const defaultValue = row[4];
  const primaryKey = Number(row[5] ?? 0) > 0 && solePrimaryKey;
  let definition = `${quoteSqliteIdentifier(name)} ${type}`;
  if (primaryKey) definition += ' PRIMARY KEY';
  if (notNull && !primaryKey) definition += ' NOT NULL';
  if (defaultValue !== null && defaultValue !== undefined && String(defaultValue).trim() !== '') {
    definition += ` DEFAULT ${String(defaultValue)}`;
  }
  return definition;
}

export function getTableColumnMeta(db: SqlJsDatabase, tableName: string): TableColumnMeta[] {
  const parsed = getCreateTableMeta(db, tableName);
  if (parsed && parsed.columns.length > 0) return parsed.columns;
  const pragma = db.exec(`PRAGMA table_info(${quoteSqliteIdentifier(tableName)})`);
  const rows = pragma[0]?.values ?? [];
  const pkCount = rows.filter((row) => Number(row[5] ?? 0) > 0).length;
  return rows.map((row) => ({
    name: String(row[1] ?? ''),
    definition: buildColumnDefinitionFromPragma(row, pkCount === 1),
  }));
}

export function specsOf(columns: TableColumnMeta[]): RebuildColumnSpec[] {
  return columns.map((column) => ({ name: column.name, definition: column.definition, sourceName: column.name }));
}

function captureSchemaObjects(db: SqlJsDatabase, tableName: string): SchemaObjectSnapshot[] {
  const rows = db.exec(
    `SELECT type, name, sql FROM sqlite_master WHERE lower(tbl_name) = lower(${quoteSqlLiteral(tableName)}) AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY type, name`,
  );
  return (rows[0]?.values ?? []).flatMap((row) => {
    const type = String(row[0] ?? '').toLowerCase();
    const name = String(row[1] ?? '').trim();
    const sql = String(row[2] ?? '').trim();
    if ((type !== 'index' && type !== 'trigger') || !name || !sql) return [];
    return [{ type, name, sql } satisfies SchemaObjectSnapshot];
  });
}

function pragmaFlag(db: SqlJsDatabase, name: string): string {
  try {
    return Number(db.exec(`PRAGMA ${name}`)[0]?.values[0]?.[0] ?? 0) === 1 ? 'ON' : 'OFF';
  } catch {
    return 'OFF';
  }
}

function foreignKeyMode(db: SqlJsDatabase): string {
  try {
    const rows = db.exec('PRAGMA foreign_keys');
    return Number(rows[0]?.values[0]?.[0] ?? 0) === 1 ? 'ON' : 'OFF';
  } catch {
    return 'ON';
  }
}

export function rebuildTableWithSpec(
  db: SqlJsDatabase,
  tableName: string,
  columns: RebuildColumnSpec[],
  rawSql: string,
  startTime: number,
  extraTableConstraints: string[] = [],
  keepConstraint: (constraint: string) => boolean = () => true,
): QueryResult {
  const oldTableSql = quoteSqliteIdentifier(tableName);
  const tempTable = `__qc_tmp_${tableName.replace(/[^\w$]/g, '_')}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const tempTableSql = quoteSqliteIdentifier(tempTable);
  const createTableMeta = getCreateTableMeta(db, tableName);
  const renameMap = new Map<string, string>();
  for (const column of columns) {
    if (column.sourceName) renameMap.set(column.sourceName.toLowerCase(), column.name);
  }
  const retained = new Set(columns.map((column) => column.sourceName?.toLowerCase()).filter((name): name is string => Boolean(name)));
  const droppedColumns = getTableColumnMeta(db, tableName).map((column) => column.name.toLowerCase()).filter((name) => !retained.has(name));
  const rewrittenConstraints = (createTableMeta?.tableConstraints ?? [])
    .map((constraint) => rewriteSchemaSqlIdentifiers(constraint, renameMap))
    .filter((constraint) => keepConstraint(constraint))
    .filter((constraint) => !droppedColumns.some((columnName) => sqlReferencesIdentifier(constraint, columnName)));
  const definitions = [
    // Renames must also reach inline CHECK expressions that mention the renamed column.
    ...columns.map((column) => rewriteSchemaSqlIdentifiers(column.definition.trim(), renameMap)),
    ...rewrittenConstraints,
    ...extraTableConstraints.map((constraint) => constraint.trim()).filter(Boolean),
  ];
  const trailing = createTableMeta?.trailingClause ? ` ${createTableMeta.trailingClause}` : '';
  const insertColumns: string[] = [];
  const selectColumns: string[] = [];
  for (const column of columns) {
    if (!column.sourceName) continue;
    insertColumns.push(quoteSqliteIdentifier(column.name));
    selectColumns.push(quoteSqliteIdentifier(column.sourceName));
  }
  const schemaObjects = captureSchemaObjects(db, tableName);
  const previousFk = foreignKeyMode(db);
  db.run('PRAGMA foreign_keys = OFF');
  // Views/triggers that mention the table are re-resolved after the rename; legacy mode skips the strict re-check.
  const previousLegacy = pragmaFlag(db, 'legacy_alter_table');
  db.run('PRAGMA legacy_alter_table = ON');
  try {
    db.run('SAVEPOINT __qc_rebuild');
    db.run(`CREATE TABLE ${tempTableSql} (${definitions.join(', ')})${trailing}`);
    if (insertColumns.length > 0) {
      db.run(`INSERT INTO ${tempTableSql} (${insertColumns.join(', ')}) SELECT ${selectColumns.join(', ')} FROM ${oldTableSql}`);
    }
    db.run(`DROP TABLE ${oldTableSql}`);
    db.run(`ALTER TABLE ${tempTableSql} RENAME TO ${oldTableSql}`);
    for (const object of schemaObjects) {
      if (droppedColumns.some((columnName) => sqlReferencesIdentifier(object.sql, columnName))) continue;
      const rewritten = rewriteSchemaSqlIdentifiers(object.sql, renameMap);
      if (droppedColumns.some((columnName) => sqlReferencesIdentifier(rewritten, columnName))) continue;
      db.run(rewritten);
    }
    db.run('RELEASE SAVEPOINT __qc_rebuild');
    return { columns: [], rows: [], rowCount: 0, executionTimeMs: performance.now() - startTime };
  } catch (error) {
    try { db.run('ROLLBACK TO SAVEPOINT __qc_rebuild'); } catch { /* savepoint may already be gone */ }
    try { db.run('RELEASE SAVEPOINT __qc_rebuild'); } catch { /* released by rollback */ }
    return sqlErrorEngine.fromUnknownError(error, { sql: rawSql, startTime });
  } finally {
    db.run(`PRAGMA legacy_alter_table = ${previousLegacy}`);
    db.run(`PRAGMA foreign_keys = ${previousFk}`);
  }
}
