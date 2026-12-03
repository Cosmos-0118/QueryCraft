import type { QueryResult } from '@/types/database';
import { parseLeadingIdentifier, quoteSqliteIdentifier } from '../lexer/sql-primitives';
import { buildSqlLikeMatcher, rowsResult } from '../utils';
import type { SqlCommandContext } from './command-context';

export function unquote(raw: string): string {
  return parseLeadingIdentifier(raw)?.identifier ?? raw.replace(/^[`"']|[`"']$/g, '');
}

export function likePattern(sql: string): string | undefined {
  return /\bLIKE\s+'((?:\\'|''|[^'])*)'/i.exec(sql)?.[1]?.replace(/''/g, "'").replace(/\\'/g, "'");
}

export function databaseFromClause(ctx: SqlCommandContext, tail: string): { dbName?: string; error?: string } {
  const from = /\b(?:FROM|IN)\s+(\S+)/i.exec(tail);
  if (!from) return { dbName: ctx.getActiveDatabase() };
  const dbName = ctx.resolveDatabaseName(unquote(from[1]));
  if (!dbName) return { error: `Unknown database '${unquote(from[1])}'` };
  return { dbName };
}

export function showTables(ctx: SqlCommandContext, full: boolean, tail: string): QueryResult {
  const located = databaseFromClause(ctx, tail);
  if (!located.dbName) return ctx.fail(located.error ?? 'Unknown database');
  if (!ctx.privileges.hasPrivilege('SELECT', located.dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW TABLES on database '${located.dbName}'`);
  }
  const db = ctx.getDatabase(located.dbName);
  if (!db) return ctx.fail(`Unknown database '${located.dbName}'`);
  const matcher = buildSqlLikeMatcher(likePattern(tail));
  const result = db.exec("SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const key = `Tables_in_${located.dbName}`;
  const rows = (result[0]?.values ?? []).filter(([name]) => matcher(String(name))).map(([name, type]) => (
    full ? { [key]: String(name), Table_type: String(type).toLowerCase() === 'view' ? 'VIEW' : 'BASE TABLE' } : { [key]: String(name) }
  ));
  return rowsResult(full ? [key, 'Table_type'] : [key], rows, ctx.startTime);
}

export function showOpenTables(ctx: SqlCommandContext, text: string): QueryResult {
  const located = databaseFromClause(ctx, text);
  if (!located.dbName) return ctx.fail(located.error ?? 'Unknown database');
  if (!ctx.privileges.hasPrivilege('SELECT', located.dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW OPEN TABLES on database '${located.dbName}'`);
  }
  const db = ctx.getDatabase(located.dbName);
  if (!db) return ctx.fail(`Unknown database '${located.dbName}'`);
  const matcher = buildSqlLikeMatcher(likePattern(text));
  const result = db.exec("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const rows = (result[0]?.values ?? []).map(([name]) => String(name)).filter((name) => matcher(name)).map((name) => ({
    Database: located.dbName, Table: name, In_use: 0, Name_locked: 0,
  }));
  return rowsResult(['Database', 'Table', 'In_use', 'Name_locked'], rows, ctx.startTime);
}

export function showTableStatus(ctx: SqlCommandContext, text: string): QueryResult {
  const located = databaseFromClause(ctx, text);
  if (!located.dbName) return ctx.fail(located.error ?? 'Unknown database');
  if (!ctx.privileges.hasPrivilege('SELECT', located.dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW TABLE STATUS on database '${located.dbName}'`);
  }
  const db = ctx.getDatabase(located.dbName);
  if (!db) return ctx.fail(`Unknown database '${located.dbName}'`);
  const matcher = buildSqlLikeMatcher(likePattern(text));
  const result = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const rows = (result[0]?.values ?? []).map(([name]) => String(name)).filter((name) => matcher(name)).map((name) => {
    let rowCount = 0;
    try {
      const count = db.exec(`SELECT COUNT(*) FROM ${quoteSqliteIdentifier(name)}`);
      rowCount = Number(count[0]?.values[0]?.[0] ?? 0);
    } catch {
      rowCount = 0;
    }
    return { Name: name, Engine: 'SQLite', Rows: rowCount };
  });
  return rowsResult(['Name', 'Engine', 'Rows'], rows, ctx.startTime);
}

export function showCharsets(ctx: SqlCommandContext, text: string): QueryResult {
  const matcher = buildSqlLikeMatcher(likePattern(text));
  const rows = [
    { Charset: 'utf8mb4', Description: 'UTF-8 Unicode', 'Default collation': 'utf8mb4_general_ci', Maxlen: 4 },
    { Charset: 'utf8', Description: 'UTF-8 Unicode', 'Default collation': 'utf8_general_ci', Maxlen: 3 },
    { Charset: 'latin1', Description: 'cp1252 West European', 'Default collation': 'latin1_swedish_ci', Maxlen: 1 },
  ].filter((row) => matcher(row.Charset));
  return rowsResult(['Charset', 'Description', 'Default collation', 'Maxlen'], rows, ctx.startTime);
}

export function showCollations(ctx: SqlCommandContext, text: string): QueryResult {
  const matcher = buildSqlLikeMatcher(likePattern(text));
  const rows = [
    { Collation: 'utf8mb4_general_ci', Charset: 'utf8mb4', Id: 45, Default: 'Yes', Compiled: 'Yes', Sortlen: 1 },
    { Collation: 'utf8_general_ci', Charset: 'utf8', Id: 33, Default: 'Yes', Compiled: 'Yes', Sortlen: 1 },
    { Collation: 'latin1_swedish_ci', Charset: 'latin1', Id: 8, Default: 'Yes', Compiled: 'Yes', Sortlen: 1 },
  ].filter((row) => matcher(row.Collation));
  return rowsResult(['Collation', 'Charset', 'Id', 'Default', 'Compiled', 'Sortlen'], rows, ctx.startTime);
}

export function showEvents(ctx: SqlCommandContext, text: string): QueryResult {
  const located = databaseFromClause(ctx, text);
  const requested = /\b(?:FROM|IN)\s+(\S+)/i.exec(text)?.[1];
  const dbName = located.dbName ?? (requested ? unquote(requested) : ctx.getActiveDatabase());
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('SELECT', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW EVENTS on database '${dbName}'`);
  }
  return rowsResult(['Db', 'Name', 'Definer', 'Type', 'Status'], [], ctx.startTime);
}
