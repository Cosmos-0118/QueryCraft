import type { QueryResult, Row } from '@/types/database';
import { parseLeadingIdentifier, quoteSqlLiteral, quoteSqliteIdentifier } from '../lexer/sql-primitives';
import type { SqlJsDatabase } from '../types';
import { buildSqlLikeMatcher, rowsResult } from '../utils';
import type { SqlCommandContext } from './command-context';
import { filterShowResult, splitShowWhere } from './show-filter';
import {
  databaseFromClause,
  likePattern,
  showCharsets,
  showCollations,
  showEvents,
  showOpenTables,
  showTableStatus,
  showTables,
  unquote,
} from './schema-show-commands';

function describeRelation(db: SqlJsDatabase, table: string): Row[] {
  const info = db.exec(`PRAGMA table_info(${quoteSqliteIdentifier(table)})`);
  const indexes = db.exec(`PRAGMA index_list(${quoteSqliteIdentifier(table)})`);
  const uniqueCols = new Set<string>();
  const indexedCols = new Set<string>();
  for (const row of indexes[0]?.values ?? []) {
    const indexName = String(row[1] ?? '');
    const unique = Number(row[2] ?? 0) === 1;
    if (!indexName) continue;
    const cols = db.exec(`PRAGMA index_info(${quoteSqliteIdentifier(indexName)})`);
    for (const col of cols[0]?.values ?? []) {
      const name = String(col[2] ?? '').toLowerCase();
      if (!name) continue;
      indexedCols.add(name);
      if (unique) uniqueCols.add(name);
    }
  }
  const createRows = db.exec(
    `SELECT sql FROM sqlite_master WHERE lower(name) = lower(${quoteSqlLiteral(table)}) LIMIT 1`,
  );
  const createSql = String(createRows[0]?.values[0]?.[0] ?? '');
  return (info[0]?.values ?? []).map((row) => {
    const name = String(row[1] ?? '');
    const pk = Number(row[5] ?? 0) >= 1;
    let key = '';
    if (pk) key = 'PRI';
    else if (uniqueCols.has(name.toLowerCase())) key = 'UNI';
    else if (indexedCols.has(name.toLowerCase())) key = 'MUL';
    const auto = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b[\\s\\S]{0,80}\\bAUTOINCREMENT\\b`, 'i').test(createSql)
      || new RegExp(`\\bAUTOINCREMENT\\b[\\s\\S]{0,40}\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(createSql);
    return {
      Field: name,
      Type: String(row[2] || 'TEXT'),
      Null: Number(row[3] ?? 0) === 0 ? 'YES' : 'NO',
      Key: key,
      Default: (row[4] as string | null) ?? null,
      Extra: auto ? 'auto_increment' : '',
    };
  });
}

function relationExists(db: SqlJsDatabase, name: string, kinds: string): boolean {
  const rows = db.exec(
    `SELECT 1 FROM sqlite_master WHERE type IN (${kinds}) AND lower(name) = lower(${quoteSqlLiteral(name)}) LIMIT 1`,
  );
  return rows.length > 0 && rows[0].values.length > 0;
}

export function handleSchemaIntrospectionCommand(ctx: SqlCommandContext): QueryResult | null {
  const split = splitShowWhere(ctx.cleaned.trim());
  if (!split.where) return dispatchSchemaCommand(ctx, ctx.cleaned.trim());
  const result = dispatchSchemaCommand(ctx, split.base);
  return result ? filterShowResult(result, split.where, (message) => ctx.fail(message)) : null;
}

function dispatchSchemaCommand(ctx: SqlCommandContext, text: string): QueryResult | null {

  const databases = /^SHOW\s+DATABASES(?:\s+LIKE\s+'((?:\\'|''|[^'])*)')?\s*;?$/i.exec(text);
  if (databases) {
    const matcher = buildSqlLikeMatcher(databases[1]?.replace(/''/g, "'"));
    const rows = ctx.listDatabases().filter((name) => ctx.privileges.hasPrivilege('SELECT', name)).filter((name) => matcher(name)).map((name) => ({ Database: name }));
    return rowsResult(['Database'], rows, ctx.startTime);
  }

  const createDb = /^SHOW\s+CREATE\s+(?:DATABASE|SCHEMA)\s+(.+?)\s*;?$/i.exec(text);
  if (createDb) {
    const requested = unquote(createDb[1]);
    const dbName = ctx.resolveDatabaseName(requested);
    if (!dbName) return ctx.fail(`Unknown database '${requested}'`);
    return rowsResult(['Database', 'Create Database'], [{ Database: dbName, 'Create Database': `CREATE DATABASE "${dbName}"` }], ctx.startTime);
  }

  const columns = /^SHOW\s+(?:EXTENDED\s+)?(?:FULL\s+)?(?:COLUMNS|FIELDS)\s+(?:FROM|IN)\s+(.+?)\s*;?$/i.exec(text);
  if (columns) return showColumns(ctx, columns[1]);

  const describe = /^(?:DESC(?:RIBE)?|EXPLAIN)\s+(\S+)\s*;?$/i.exec(text);
  if (describe && !/\s/.test(describe[1])) return describeRelationCommand(ctx, describe[1]);

  if (/^SHOW\s+CREATE\s+EVENT\b/i.test(text)) {
    const name = /^SHOW\s+CREATE\s+EVENT\s+(.+)\s*;?$/i.exec(text);
    const parsed = name ? parseLeadingIdentifier(name[1]) : null;
    if (!parsed) return ctx.fail('Invalid event name in SHOW CREATE EVENT');
    return ctx.fail(`Unknown event '${parsed.identifier}'`);
  }

  const tables = /^SHOW\s+(FULL\s+)?TABLES\b([\s\S]*)$/i.exec(text);
  if (tables) return showTables(ctx, Boolean(tables[1]), tables[2] ?? '');
  if (/^SHOW\s+OPEN\s+TABLES\b/i.test(text)) return showOpenTables(ctx, text);
  if (/^SHOW\s+TABLE\s+TYPES\s*;?$/i.test(text)) {
    return rowsResult(['Table_type'], [{ Table_type: 'BASE TABLE' }, { Table_type: 'VIEW' }], ctx.startTime);
  }
  if (/^SHOW\s+TABLE\s+STATUS\b/i.test(text)) return showTableStatus(ctx, text);
  if (/^SHOW\s+(?:CHARACTER\s+SET|CHARSET)\b/i.test(text)) return showCharsets(ctx, text);
  if (/^SHOW\s+COLLATION\b/i.test(text)) return showCollations(ctx, text);
  if (/^SHOW\s+PLUGINS\s*;?$/i.test(text)) {
    return rowsResult(['Name', 'Status', 'Type', 'Library', 'License'], [{
      Name: 'querycraft_emulator', Status: 'ACTIVE', Type: 'EMULATOR', Library: null, License: 'MIT',
    }], ctx.startTime);
  }
  if (/^SHOW\s+EVENTS\b/i.test(text)) return showEvents(ctx, text);
  if (/^SHOW\s+CREATE\s+TABLE\b/i.test(text)) return showCreate(ctx, text, 'table', 'Table', 'Create Table', 'table');
  if (/^SHOW\s+(?:INDEX|INDEXES|KEYS)\b/i.test(text)) return showIndexes(ctx, text);
  if (/^SHOW\s+CREATE\s+VIEW\b/i.test(text)) return showCreate(ctx, text, 'view', 'View', 'Create View', 'view');
  if (/^SHOW\s+TRIGGERS\b/i.test(text)) return showTriggers(ctx, text);
  if (/^SHOW\s+CREATE\s+TRIGGER\b/i.test(text)) return showCreateTrigger(ctx, text);
  return null;
}

function showColumns(ctx: SqlCommandContext, rest: string): QueryResult {
  const like = likePattern(rest);
  const withoutLike = rest.replace(/\s+LIKE\s+'(?:\\'|''|[^'])*'\s*;?$/i, '').trim();
  const dbClause = /\s+(?:FROM|IN)\s+(\S+)\s*$/i.exec(withoutLike);
  const tableRaw = dbClause ? withoutLike.slice(0, dbClause.index).trim() : withoutLike.replace(/;\s*$/, '');
  const parsed = parseLeadingIdentifier(tableRaw);
  if (!parsed) return ctx.fail('Invalid table name in SHOW COLUMNS');
  let table = parsed.identifier;
  let embeddedDb: string | undefined;
  if (parsed.rest.trim().startsWith('.')) {
    const next = parseLeadingIdentifier(parsed.rest.trim().slice(1));
    if (!next) return ctx.fail('Invalid table name in SHOW COLUMNS');
    embeddedDb = parsed.identifier;
    table = next.identifier;
  }
  const dbName = dbClause ? ctx.resolveDatabaseName(unquote(dbClause[1])) : embeddedDb ? ctx.resolveDatabaseName(embeddedDb) : ctx.getActiveDatabase();
  if (!dbName || !ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbClause ? unquote(dbClause[1]) : embeddedDb ?? dbName}'`);
  if (!ctx.privileges.hasPrivilege('SELECT', dbName, table)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW COLUMNS on database '${dbName}'`);
  }
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!relationExists(db, table, "'table', 'view'")) return ctx.fail(`Unknown table '${table}'`);
  const matcher = buildSqlLikeMatcher(like);
  const rows = describeRelation(db, table).filter((row) => matcher(String(row.Field)));
  return rowsResult(['Field', 'Type', 'Null', 'Key', 'Default', 'Extra'], rows, ctx.startTime);
}

function describeRelationCommand(ctx: SqlCommandContext, token: string): QueryResult {
  const parsed = parseLeadingIdentifier(token);
  if (!parsed) return ctx.fail('SQL syntax error in DESCRIBE');
  let table = parsed.identifier;
  let embedded: string | undefined;
  if (parsed.rest.trim().startsWith('.')) {
    const next = parseLeadingIdentifier(parsed.rest.trim().slice(1));
    if (!next) return ctx.fail('SQL syntax error in DESCRIBE');
    embedded = table;
    table = next.identifier;
  }
  const dbName = embedded ? (ctx.resolveDatabaseName(embedded) ?? embedded) : ctx.getActiveDatabase();
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('SELECT', dbName, table)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to DESCRIBE on database '${dbName}'`);
  }
  if (!relationExists(db, table, "'table', 'view'")) return ctx.fail(`Table '${table}' doesn't exist`);
  const rows = describeRelation(db, table);
  return rowsResult(['Field', 'Type', 'Null', 'Key', 'Default', 'Extra'], rows, ctx.startTime);
}

function showCreate(ctx: SqlCommandContext, text: string, kind: 'table' | 'view', label: string, sqlLabel: string, type: string): QueryResult {
  const name = /^SHOW\s+CREATE\s+(?:TABLE|VIEW)\s+(.+)\s*;?$/i.exec(text);
  const parsed = name ? parseLeadingIdentifier(name[1]) : null;
  if (!parsed) return ctx.fail(`Invalid ${kind} name in SHOW CREATE ${kind.toUpperCase()}`);
  let objectName = parsed.identifier;
  let embedded: string | undefined;
  if (parsed.rest.trim().startsWith('.')) {
    const next = parseLeadingIdentifier(parsed.rest.trim().slice(1));
    if (!next) return ctx.fail(`Invalid ${kind} name in SHOW CREATE ${kind.toUpperCase()}`);
    embedded = objectName;
    objectName = next.identifier;
  }
  const dbName = embedded ? (ctx.resolveDatabaseName(embedded) ?? embedded) : ctx.getActiveDatabase();
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('SELECT', dbName, objectName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW CREATE ${kind.toUpperCase()} on database '${dbName}'`);
  }
  const result = db.exec(
    `SELECT sql FROM sqlite_master WHERE type = ${quoteSqlLiteral(type)} AND lower(name) = lower(${quoteSqlLiteral(objectName)}) LIMIT 1`,
  );
  if (!result[0]?.values.length) return ctx.fail(`Unknown ${kind} '${objectName}'`);
  return rowsResult([label, sqlLabel], [{ [label]: objectName, [sqlLabel]: String(result[0].values[0]?.[0] ?? '') }], ctx.startTime);
}

function showIndexes(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^SHOW\s+(?:INDEX|INDEXES|KEYS)\s+(?:FROM|IN)\s+(.+?)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('Invalid table name in SHOW INDEX');
  const fromDb = /\s+(?:FROM|IN)\s+(\S+)\s*$/i.exec(match[1]);
  const tableToken = fromDb ? match[1].slice(0, fromDb.index).trim() : match[1];
  const parsed = parseLeadingIdentifier(tableToken);
  if (!parsed) return ctx.fail('Invalid table name in SHOW INDEX');
  let table = parsed.identifier;
  let embedded: string | undefined;
  if (parsed.rest.trim().startsWith('.')) {
    const next = parseLeadingIdentifier(parsed.rest.trim().slice(1));
    if (!next) return ctx.fail('Invalid table name in SHOW INDEX');
    embedded = table;
    table = next.identifier;
  }
  const dbName = fromDb
    ? ctx.resolveDatabaseName(unquote(fromDb[1]))
    : embedded
      ? (ctx.resolveDatabaseName(embedded) ?? embedded)
      : ctx.getActiveDatabase();
  if (!dbName) return ctx.fail(`Unknown database '${fromDb ? unquote(fromDb[1]) : embedded}'`);
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('SELECT', dbName, table)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW INDEX on database '${dbName}'`);
  }
  if (!relationExists(db, table, "'table'")) return ctx.fail(`Unknown table '${table}'`);
  const indexList = db.exec(`PRAGMA index_list(${quoteSqliteIdentifier(table)})`);
  const rows: Row[] = [];
  for (const row of indexList[0]?.values ?? []) {
    const indexName = String(row[1] ?? '');
    if (!indexName) continue;
    const nonUnique = Number(row[2] ?? 0) === 1 ? 0 : 1;
    const info = db.exec(`PRAGMA index_info(${quoteSqliteIdentifier(indexName)})`);
    const values = info[0]?.values ?? [];
    if (values.length === 0) {
      rows.push({ Table: table, Non_unique: nonUnique, Key_name: indexName, Seq_in_index: 1, Column_name: null, Index_type: 'BTREE' });
      continue;
    }
    for (const infoRow of values) {
      rows.push({
        Table: table,
        Non_unique: nonUnique,
        Key_name: indexName,
        Seq_in_index: Number(infoRow[0] ?? 0) + 1,
        Column_name: String(infoRow[2] ?? ''),
        Index_type: 'BTREE',
      });
    }
  }
  return rowsResult(['Table', 'Non_unique', 'Key_name', 'Seq_in_index', 'Column_name', 'Index_type'], rows, ctx.startTime);
}

function showTriggers(ctx: SqlCommandContext, text: string): QueryResult {
  const located = databaseFromClause(ctx, text);
  if (!located.dbName) return ctx.fail(located.error ?? 'Unknown database');
  if (!ctx.privileges.hasPrivilege('SELECT', located.dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to SHOW TRIGGERS on database '${located.dbName}'`);
  }
  const db = ctx.getDatabase(located.dbName);
  if (!db) return ctx.fail(`Unknown database '${located.dbName}'`);
  const matcher = buildSqlLikeMatcher(likePattern(text));
  const result = db.exec("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name");
  const rowsByTrigger = new Map<string, Row>();
  for (const [name, table, statement] of result[0]?.values ?? []) {
    rowsByTrigger.set(String(name).toLowerCase(), { Trigger: String(name), Table: String(table), Statement: String(statement ?? '') });
  }
  for (const trigger of ctx.routines.triggers.values()) {
    if (trigger.database === located.dbName) {
      rowsByTrigger.set(trigger.name.toLowerCase(), { Trigger: trigger.name, Table: trigger.table, Statement: trigger.definition });
    }
  }
  const rows = Array.from(rowsByTrigger.values()).filter((row) => matcher(String(row.Trigger))).sort((a, b) => String(a.Trigger).localeCompare(String(b.Trigger)));
  return rowsResult(['Trigger', 'Table', 'Statement'], rows, ctx.startTime);
}

function showCreateTrigger(ctx: SqlCommandContext, text: string): QueryResult {
  const name = /^SHOW\s+CREATE\s+TRIGGER\s+(.+)\s*;?$/i.exec(text);
  const parsed = name ? parseLeadingIdentifier(name[1]) : null;
  if (!parsed) return ctx.fail('Invalid trigger name in SHOW CREATE TRIGGER');
  let triggerName = parsed.identifier;
  let embedded: string | undefined;
  if (parsed.rest.trim().startsWith('.')) {
    const next = parseLeadingIdentifier(parsed.rest.trim().slice(1));
    if (!next) return ctx.fail('Invalid trigger name in SHOW CREATE TRIGGER');
    embedded = triggerName;
    triggerName = next.identifier;
  }
  const dbName = embedded ? (ctx.resolveDatabaseName(embedded) ?? embedded) : ctx.getActiveDatabase();
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  const stored = ctx.routines.triggers.get(ctx.routines.triggerKey(dbName, triggerName));
  const result = db.exec(
    `SELECT sql FROM sqlite_master WHERE type = 'trigger' AND lower(name) = lower(${quoteSqlLiteral(triggerName)})`,
  );
  if (!stored && !result[0]?.values.length) return ctx.fail(`Unknown trigger '${triggerName}'`);
  const statement = stored ? stored.definition : String(result[0]?.values[0]?.[0] ?? '');
  return rowsResult(['Trigger', 'Create Trigger'], [{ Trigger: triggerName, 'Create Trigger': statement }], ctx.startTime);
}
