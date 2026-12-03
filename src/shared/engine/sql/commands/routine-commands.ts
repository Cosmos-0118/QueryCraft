import type { QueryResult, Row } from '@/types/database';
import { extractCursorDefinitions, normalizeMySqlTriggerDefinition } from '../mysql-compat';
import { parseLeadingIdentifier, quoteSqliteIdentifier } from '../lexer/sql-primitives';
import { extractRoutineBody, parseProcedureParams } from '../lexer/sql-structure-utils';
import { translateMySQL } from '../translation';
import { buildSqlLikeMatcher, rowsResult } from '../utils';
import type { SqlCommandContext } from './command-context';

function qualified(raw: string): { database?: string; name: string } | null {
  const first = parseLeadingIdentifier(raw.trim().replace(/;\s*$/, ''));
  if (!first) return null;
  if (first.rest.trim().startsWith('.')) {
    const second = parseLeadingIdentifier(first.rest.trim().slice(1));
    if (!second || second.rest.trim()) return null;
    return { database: first.identifier, name: second.identifier };
  }
  if (first.rest.trim()) return null;
  return { name: first.identifier };
}

function resolveDb(ctx: SqlCommandContext, database: string | undefined): string {
  if (!database) return ctx.getActiveDatabase();
  return ctx.resolveDatabaseName(database) ?? database;
}

export function handleRoutineCommand(ctx: SqlCommandContext): QueryResult | null {
  const text = ctx.cleaned.trim();
  if (/^CREATE\s+OR\s+REPLACE\s+VIEW\b/i.test(text)) return createOrReplaceView(ctx, text);
  if (/^CREATE\s+TRIGGER\b/i.test(text)) return createTrigger(ctx);
  if (/^CREATE\s+PROCEDURE\b/i.test(text)) return createProcedure(ctx, text);
  if (/^CREATE\s+FUNCTION\b/i.test(text)) return createFunction(ctx, text);
  if (/^DROP\s+TRIGGER\b/i.test(text)) return dropTrigger(ctx, text);
  if (/^DROP\s+PROCEDURE\b/i.test(text)) return dropProcedure(ctx, text);
  if (/^DROP\s+FUNCTION\b/i.test(text)) return dropFunction(ctx, text);
  if (/^SHOW\s+PROCEDURE\s+STATUS\b/i.test(text)) return showRoutineStatus(ctx, text, 'PROCEDURE');
  if (/^SHOW\s+FUNCTION\s+STATUS\b/i.test(text)) return showRoutineStatus(ctx, text, 'FUNCTION');
  if (/^SHOW\s+CURSORS\b/i.test(text)) return showCursors(ctx, text);
  if (/^SHOW\s+CREATE\s+CURSOR\b/i.test(text)) return showCreateCursor(ctx, text);
  if (/^SHOW\s+CREATE\s+PROCEDURE\b/i.test(text)) return showCreateRoutine(ctx, text, 'procedure');
  if (/^SHOW\s+CREATE\s+FUNCTION\b/i.test(text)) return showCreateRoutine(ctx, text, 'function');
  if (/^CALL\b/i.test(text)) return callProcedure(ctx, text);
  return null;
}

function createOrReplaceView(ctx: SqlCommandContext, text: string): QueryResult {
  const body = text.replace(/^CREATE\s+OR\s+REPLACE\s+VIEW\s+/i, '');
  const nameMatch = /^(?:ALGORITHM\s*=\s*\w+\s+)?(?:DEFINER\s*=\s*\S+\s+)?(?:SQL\s+SECURITY\s+\w+\s+)?(?:TEMPORARY\s+)?(\S+)/i.exec(body);
  const parsed = nameMatch ? qualified(nameMatch[1]) : null;
  if (!parsed) return ctx.fail('Invalid view name in CREATE VIEW');
  const dbName = resolveDb(ctx, parsed.database);
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('CREATE', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to CREATE view in database '${dbName}'`);
  }
  const asAt = /\bAS\b/i.exec(body);
  if (!asAt) return ctx.fail('SQL syntax error in CREATE VIEW');
  const selectSql = body.slice(asAt.index + asAt[0].length).replace(/;\s*$/, '').trim();
  const translated = translateMySQL(selectSql, db, dbName, ctx.privileges.getCurrentUserDisplay());
  if (!translated.sql) return translated.result ?? ctx.fail('SQL syntax error in CREATE VIEW');
  const createSql = `CREATE VIEW ${quoteSqliteIdentifier(parsed.name)} AS ${translated.sql}`;
  try {
    db.run('SAVEPOINT __qc_view');
    db.run(`DROP VIEW IF EXISTS ${quoteSqliteIdentifier(parsed.name)}`);
    db.run(createSql);
    db.run('RELEASE SAVEPOINT __qc_view');
  } catch (error) {
    try { db.run('ROLLBACK TO SAVEPOINT __qc_view'); } catch { /* keep the previous view */ }
    try { db.run('RELEASE SAVEPOINT __qc_view'); } catch { /* already released */ }
    const message = error instanceof Error ? error.message : String(error);
    return ctx.fail(message);
  }
  return ctx.ok();
}

function createTrigger(ctx: SqlCommandContext): QueryResult {
  const normalization = normalizeMySqlTriggerDefinition(ctx.cleaned);
  if (normalization.error) return ctx.fail(normalization.error);
  if (!normalization.normalized) return ctx.fail('SQL syntax error in CREATE TRIGGER');
  const normalized = normalization.normalized;
  const parsed = qualified(normalized.name) ?? { name: normalized.name };
  const dbName = resolveDb(ctx, parsed.database);
  const db = ctx.getDatabase(dbName);
  if (!db) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('CREATE', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to CREATE trigger in database '${dbName}'`);
  }
  const key = ctx.routines.triggerKey(dbName, parsed.name);
  if (ctx.routines.triggers.has(key)) {
    if (/\bIF\s+NOT\s+EXISTS\b/i.test(ctx.cleaned)) return ctx.ok();
    return ctx.fail(`Trigger '${parsed.name}' already exists`);
  }
  try {
    db.run(normalized.sqliteSql);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return ctx.fail(message);
  }
  ctx.routines.triggers.set(key, {
    database: dbName,
    name: parsed.name,
    table: normalized.table,
    definition: normalized.definition,
    sqliteDefinition: normalized.sqliteSql,
  });
  return ctx.ok();
}

function createProcedure(ctx: SqlCommandContext, text: string): QueryResult {
  const header = /^CREATE\s+PROCEDURE(?:\s+IF\s+NOT\s+EXISTS)?\s+(\S+)\s*\(([\s\S]*)\)\s*BEGIN\b/i.exec(text);
  const extracted = extractRoutineBody(text);
  if (!header || !extracted) return ctx.fail('SQL syntax error in CREATE PROCEDURE. Expected BEGIN ... END.');
  const parsed = qualified(header[1]);
  if (!parsed) return ctx.fail('Invalid procedure name in CREATE PROCEDURE');
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('CREATE', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to CREATE procedure in database '${dbName}'`);
  }
  const key = ctx.routines.procedureKey(dbName, parsed.name);
  if (ctx.routines.procedures.has(key)) {
    if (/\bIF\s+NOT\s+EXISTS\b/i.test(text)) return ctx.ok();
    return ctx.fail(`Procedure '${parsed.name}' already exists`);
  }
  ctx.routines.procedures.set(key, {
    database: dbName,
    name: parsed.name,
    params: parseProcedureParams(header[2] ?? ''),
    body: extracted.body,
    definition: text.replace(/;\s*$/, ''),
  });
  for (const cursor of extractCursorDefinitions(extracted.body)) {
    ctx.routines.cursors.set(ctx.routines.cursorKey(dbName, parsed.name, cursor.name), {
      database: dbName,
      procedureName: parsed.name,
      name: cursor.name,
      query: cursor.query,
      definition: cursor.definition,
    });
  }
  return ctx.ok();
}

function createFunction(ctx: SqlCommandContext, text: string): QueryResult {
  const header = /^CREATE\s+FUNCTION(?:\s+IF\s+NOT\s+EXISTS)?\s+(\S+)\s*\(([\s\S]*?)\)\s*RETURNS\s+[\s\S]+?\s+(?:DETERMINISTIC\s+)?BEGIN\b/i.exec(text);
  if (!header) return ctx.fail('SQL syntax error in CREATE FUNCTION. Expected RETURNS and BEGIN ... END.');
  const extracted = extractRoutineBody(text);
  if (!extracted) return ctx.fail('Invalid CREATE FUNCTION body. Expected BEGIN ... END block.');
  const parsed = qualified(header[1]);
  if (!parsed) return ctx.fail('Invalid function name in CREATE FUNCTION');
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('CREATE', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to CREATE function in database '${dbName}'`);
  }
  const key = ctx.routines.functionKey(dbName, parsed.name);
  if (ctx.routines.functions.has(key)) {
    if (/\bIF\s+NOT\s+EXISTS\b/i.test(text)) return ctx.ok();
    return ctx.fail(`Function '${parsed.name}' already exists`);
  }
  ctx.routines.functions.set(key, {
    database: dbName,
    name: parsed.name,
    params: parseProcedureParams(header[2] ?? ''),
    body: extracted.body,
    definition: text.replace(/;\s*$/, ''),
  });
  return ctx.ok();
}

function dropTrigger(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^DROP\s+TRIGGER(?:\s+IF\s+EXISTS)?\s+(.+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in DROP TRIGGER');
  const parsed = qualified(match[1]);
  if (!parsed) return ctx.fail('Invalid trigger name in DROP TRIGGER');
  const hasIfExists = /\bIF\s+EXISTS\b/i.test(text);
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.privileges.hasPrivilege('DROP', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to DROP trigger in database '${dbName}'`);
  }
  const db = ctx.getDatabase(dbName);
  if (!db) {
    if (hasIfExists) return ctx.ok();
    return ctx.fail(`Unknown database '${dbName}'`);
  }
  const key = ctx.routines.triggerKey(dbName, parsed.name);
  const existing = db.exec(
    `SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND lower(name) = lower('${parsed.name.replace(/'/g, "''")}') LIMIT 1`,
  );
  const exists = ctx.routines.triggers.has(key) || (existing[0]?.values.length ?? 0) > 0;
  if (!exists) {
    if (hasIfExists) return ctx.ok();
    return ctx.fail(`Trigger '${parsed.name}' doesn't exist`);
  }
  try {
    db.run(`DROP TRIGGER ${quoteSqliteIdentifier(parsed.name)}`);
  } catch (error) {
    return ctx.fail(error instanceof Error ? error.message : String(error));
  }
  ctx.routines.triggers.delete(key);
  return ctx.ok();
}

function dropProcedure(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^DROP\s+PROCEDURE(?:\s+IF\s+EXISTS)?\s+(.+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in DROP PROCEDURE');
  const parsed = qualified(match[1]);
  if (!parsed) return ctx.fail('Invalid procedure name in DROP PROCEDURE');
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('DROP', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to DROP procedure in database '${dbName}'`);
  }
  const key = ctx.routines.procedureKey(dbName, parsed.name);
  if (!ctx.routines.procedures.has(key)) {
    if (/\bIF\s+EXISTS\b/i.test(text)) return ctx.ok();
    return ctx.fail(`Unknown procedure '${parsed.name}'`);
  }
  ctx.routines.clearProcedure(dbName, parsed.name);
  return ctx.ok();
}

function dropFunction(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^DROP\s+FUNCTION(?:\s+IF\s+EXISTS)?\s+(.+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in DROP FUNCTION');
  const parsed = qualified(match[1]);
  if (!parsed) return ctx.fail('Invalid function name in DROP FUNCTION');
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  if (!ctx.privileges.hasPrivilege('DROP', dbName)) {
    return ctx.fail(`Access denied for user '${ctx.privileges.getCurrentUserDisplay()}' to DROP function in database '${dbName}'`);
  }
  const key = ctx.routines.functionKey(dbName, parsed.name);
  if (!ctx.routines.functions.has(key)) {
    if (/\bIF\s+EXISTS\b/i.test(text)) return ctx.ok();
    return ctx.fail(`Unknown function '${parsed.name}'`);
  }
  ctx.routines.functions.delete(key);
  return ctx.ok();
}

function showRoutineStatus(ctx: SqlCommandContext, text: string, kind: 'PROCEDURE' | 'FUNCTION'): QueryResult {
  const match = /^SHOW\s+(?:PROCEDURE|FUNCTION)\s+STATUS(?:\s+(?:FROM|IN)\s+(\S+))?(?:\s+LIKE\s+'((?:''|[^'])*)')?\s*;?$/i.exec(text);
  const requested = match?.[1];
  const filtered = requested ? (ctx.resolveDatabaseName(requested.replace(/^[`"']|[`"']$/g, '')) ?? requested.replace(/^[`"']|[`"']$/g, '')) : null;
  if (filtered && !ctx.getDatabase(filtered)) return ctx.fail(`Unknown database '${filtered}'`);
  const matcher = buildSqlLikeMatcher(match?.[2]?.replace(/''/g, "'"));
  const source = kind === 'PROCEDURE' ? ctx.routines.procedures.values() : ctx.routines.functions.values();
  const rows = Array.from(source)
    .filter((item) => !filtered || item.database === filtered)
    .filter((item) => ctx.privileges.hasPrivilege('SELECT', item.database))
    .filter((item) => matcher(item.name))
    .sort((a, b) => `${a.database}.${a.name}`.localeCompare(`${b.database}.${b.name}`))
    .map((item) => ({ Db: item.database, Name: item.name, Type: kind }));
  return rowsResult(['Db', 'Name', 'Type'], rows, ctx.startTime);
}

function showCursors(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^SHOW\s+CURSORS(?:\s+(?:FROM|IN)\s+(\S+))?(?:\s+LIKE\s+'((?:''|[^'])*)')?\s*;?$/i.exec(text);
  const requested = match?.[1]?.replace(/^[`"']|[`"']$/g, '');
  const dbName = requested ? (ctx.resolveDatabaseName(requested) ?? requested) : ctx.getActiveDatabase();
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  const matcher = buildSqlLikeMatcher(match?.[2]?.replace(/''/g, "'"));
  const rows = Array.from(ctx.routines.cursors.values())
    .filter((cursor) => cursor.database.toLowerCase() === dbName.toLowerCase())
    .filter((cursor) => matcher(cursor.name))
    .sort((a, b) => `${a.procedureName}.${a.name}`.localeCompare(`${b.procedureName}.${b.name}`))
    .map((cursor) => ({ Db: cursor.database, Procedure: cursor.procedureName, Cursor: cursor.name, Query: cursor.query }));
  return rowsResult(['Db', 'Procedure', 'Cursor', 'Query'], rows, ctx.startTime);
}

function showCreateCursor(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^SHOW\s+CREATE\s+CURSOR\s+(.+)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('Invalid cursor name in SHOW CREATE CURSOR');
  const parts = match[1].trim().split('.').map((part) => parseLeadingIdentifier(part)?.identifier ?? part.trim()).filter(Boolean);
  const name = parts[parts.length - 1];
  const procedureName = parts.length >= 2 ? parts[parts.length - 2] : undefined;
  const database = parts.length === 3 ? parts[0] : ctx.getActiveDatabase();
  if (!name) return ctx.fail('Invalid cursor name in SHOW CREATE CURSOR');
  const matches = Array.from(ctx.routines.cursors.values()).filter((cursor) => {
    const dbMatches = cursor.database.toLowerCase() === database.toLowerCase();
    const procedureMatches = procedureName ? cursor.procedureName.toLowerCase() === procedureName.toLowerCase() : true;
    return dbMatches && procedureMatches && cursor.name.toLowerCase() === name.toLowerCase();
  });
  if (matches.length === 0) return ctx.fail(`Unknown cursor '${name}'`);
  const cursor = matches[0];
  return rowsResult(['Cursor', 'Create Cursor'], [{ Cursor: `${cursor.procedureName}.${cursor.name}`, 'Create Cursor': cursor.definition }], ctx.startTime);
}

function showCreateRoutine(ctx: SqlCommandContext, text: string, kind: 'procedure' | 'function'): QueryResult {
  const match = new RegExp(`^SHOW\\s+CREATE\\s+${kind.toUpperCase()}\\s+(.+)\\s*;?$`, 'i').exec(text);
  const parsed = match ? qualified(match[1]) : null;
  if (!parsed) return ctx.fail(`Invalid ${kind} name in SHOW CREATE ${kind.toUpperCase()}`);
  const dbName = resolveDb(ctx, parsed.database);
  const item = kind === 'procedure'
    ? ctx.routines.procedures.get(ctx.routines.procedureKey(dbName, parsed.name))
    : ctx.routines.functions.get(ctx.routines.functionKey(dbName, parsed.name));
  if (!item) return ctx.fail(`Unknown ${kind} '${parsed.name}'`);
  const label = kind === 'procedure' ? 'Procedure' : 'Function';
  const rows: Row[] = [{ [label]: `${item.database}.${item.name}`, [`Create ${label}`]: item.definition }];
  return rowsResult([label, `Create ${label}`], rows, ctx.startTime);
}

function callProcedure(ctx: SqlCommandContext, text: string): QueryResult {
  const match = /^CALL\s+(\S+)\s*\(([\s\S]*)\)\s*;?$/i.exec(text);
  if (!match) return ctx.fail('SQL syntax error in CALL');
  const parsed = qualified(match[1]);
  if (!parsed) return ctx.fail('Invalid procedure name in CALL');
  const dbName = resolveDb(ctx, parsed.database);
  if (!ctx.getDatabase(dbName)) return ctx.fail(`Unknown database '${dbName}'`);
  const procedure = ctx.routines.procedures.get(ctx.routines.procedureKey(dbName, parsed.name));
  if (!procedure) return ctx.fail(`Unknown procedure '${parsed.name}'`);
  return ctx.routines.executeStoredProcedure(procedure, match[2] ?? '', ctx.startTime, ctx.rawSql, {
    activeDatabase: ctx.getActiveDatabase(),
    useDatabase: (name) => ctx.executeSql(`USE "${name.replace(/"/g, '""')}"`),
    execute: (sql) => ctx.executeSql(sql),
    hasPrivilege: (privilege, database) => ctx.privileges.hasPrivilege(privilege, database),
    currentUser: ctx.privileges.getCurrentUserDisplay(),
  });
}
