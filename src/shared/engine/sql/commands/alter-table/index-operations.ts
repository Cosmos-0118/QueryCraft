import type { QueryResult } from '@/types/database';
import { parseLeadingIdentifier, quoteSqlLiteral, quoteSqliteIdentifier, splitTopLevelComma } from '../../lexer/sql-primitives';
import type { SqlJsDatabase, TableColumnMeta } from '../../types';
import type { SqlCommandContext } from '../command-context';
import { listConstraints, withoutConstraint } from './constraint-operations';
import { getCreateTableMeta, rebuildTableWithSpec, specsOf } from './table-rebuilder';

type Outcome = QueryResult | string | null;

export function quoteCols(raw: string): string {
  const inner = raw.trim().replace(/^\(/, '').replace(/\)$/, '');
  return splitTopLevelComma(inner).map((part) => {
    const parsed = parseLeadingIdentifier(part.trim());
    return parsed ? quoteSqliteIdentifier(parsed.identifier) : part.trim();
  }).join(', ');
}

function indexExists(db: SqlJsDatabase, name: string): boolean {
  const rows = db.exec(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND lower(name) = lower(${quoteSqlLiteral(name)}) LIMIT 1`);
  return (rows[0]?.values.length ?? 0) > 0;
}

export function addIndex(db: SqlJsDatabase, table: string, unique: boolean, columns: string, name?: string): Outcome {
  const indexName = name ?? `${table}_${columns.replace(/[^A-Za-z0-9_]+/g, '_')}_idx`;
  db.run(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${quoteSqliteIdentifier(indexName)} ON ${quoteSqliteIdentifier(table)} (${quoteCols(columns)})`);
  return null;
}

/** MySQL names an unnamed UNIQUE key after its first column (`email`, then `email_2`, ...). */
export function addUniqueKey(db: SqlJsDatabase, table: string, columns: string, name?: string): Outcome {
  const first = parseLeadingIdentifier(columns.trim().replace(/^\(/, ''))?.identifier ?? 'unique_key';
  let indexName = name ?? first;
  for (let n = 2; !name && indexExists(db, indexName); n += 1) indexName = `${first}_${n}`;
  if (indexExists(db, indexName)) return `Duplicate key name '${indexName}'`;
  return addIndex(db, table, true, columns, indexName);
}

function ownedIndex(db: SqlJsDatabase, table: string, name: string): { found: boolean; sql: string | null; mine: boolean } {
  const rows = db.exec(
    `SELECT tbl_name, sql FROM sqlite_master WHERE type = 'index' AND lower(name) = lower(${quoteSqlLiteral(name)}) LIMIT 1`,
  );
  const row = rows[0]?.values[0];
  if (!row) return { found: false, sql: null, mine: false };
  return { found: true, sql: row[1] === null ? null : String(row[1]), mine: String(row[0]).toLowerCase() === table.toLowerCase() };
}

/** Drop a UNIQUE constraint that SQLite keeps as an unnamed automatic index (MySQL exposes it as a named key). */
function dropUniqueConstraint(
  ctx: SqlCommandContext,
  db: SqlJsDatabase,
  table: string,
  columns: TableColumnMeta[],
  name: string,
): Outcome | undefined {
  const lower = name.toLowerCase();
  const tableLevel = listConstraints(table, getCreateTableMeta(db, table)?.tableConstraints ?? [])
    .find((constraint) => constraint.kind === 'unique' && constraint.name.toLowerCase() === lower);
  if (tableLevel) {
    const result = rebuildTableWithSpec(db, table, specsOf(columns), ctx.rawSql, ctx.startTime, [], withoutConstraint(tableLevel.sql));
    return result.error ? result : null;
  }
  const inline = columns.find((column) => column.name.toLowerCase() === lower && /\bUNIQUE\b/i.test(column.definition));
  if (!inline) return undefined;
  const spec = columns.map((column) => ({
    name: column.name,
    definition: column === inline ? column.definition.replace(/\s+UNIQUE\b/i, '') : column.definition,
    sourceName: column.name,
  }));
  const result = rebuildTableWithSpec(db, table, spec, ctx.rawSql, ctx.startTime);
  return result.error ? result : null;
}

export function dropIndex(ctx: SqlCommandContext, db: SqlJsDatabase, table: string, columns: TableColumnMeta[], name: string): Outcome {
  const index = ownedIndex(db, table, name);
  if (!index.found || index.sql === null) {
    const dropped = dropUniqueConstraint(ctx, db, table, columns, name);
    if (dropped !== undefined) return dropped;
    return `Can't DROP '${name}'; check that index exists on table '${table}'`;
  }
  if (!index.mine) return `Can't DROP '${name}'; it does not belong to table '${table}'`;
  db.run(`DROP INDEX ${quoteSqliteIdentifier(name)}`);
  return null;
}

export function renameIndex(db: SqlJsDatabase, table: string, from: string, to: string): Outcome {
  const index = ownedIndex(db, table, from);
  if (!index.found || !index.mine) return `Key '${from}' doesn't exist in table '${table}'`;
  if (index.sql === null) return `Can't rename key '${from}': it is backed by a PRIMARY KEY or UNIQUE constraint`;
  if (from.toLowerCase() !== to.toLowerCase() && indexExists(db, to)) return `Duplicate key name '${to}'`;
  const renamed = index.sql.replace(
    /^(CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?)("(?:[^"]|"")*"|`[^`]*`|[^\s(]+)(\s+ON\b)/i,
    (_all, head: string, _old: string, tail: string) => `${head}${quoteSqliteIdentifier(to)}${tail}`,
  );
  db.run(`DROP INDEX ${quoteSqliteIdentifier(from)}`);
  db.run(renamed);
  return null;
}
