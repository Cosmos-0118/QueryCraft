import type { QueryResult } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { filterShowResult, splitShowWhere } from '../commands/show-filter';
import { quoteSqlLiteral, parseLeadingIdentifier } from '../lexer/sql-primitives';
import type { SqlJsDatabase, TranslatedQuery } from '../types';
import { buildSqlLikeMatcher, statusResult } from '../utils';

interface AdminContext {
  db: SqlJsDatabase;
  activeDatabase: string;
  activeUser: string;
}

function syntax(sql: string, near: string): TranslatedQuery {
  return {
    sql: null,
    result: sqlErrorEngine.fromMessage(`SQL syntax error near '${near}'`, { sql, startTime: performance.now() }),
  };
}

function ok(): TranslatedQuery {
  return {
    sql: null,
    result: { columns: [], rows: [], rowCount: 0, executionTimeMs: 0 },
  };
}

function showResult(result: QueryResult, sql: string, where?: string): TranslatedQuery {
  if (!where) return { sql: null, result };
  const fail = (message: string) => sqlErrorEngine.fromMessage(message, { sql, startTime: performance.now() });
  return { sql: null, result: filterShowResult(result, where, fail) };
}

function likeRows<T extends Record<string, unknown>>(rows: T[], pattern: string | undefined, field: keyof T): T[] {
  const matcher = buildSqlLikeMatcher(pattern);
  return rows.filter((row) => matcher(String(row[field] ?? '')));
}

function tableExists(db: SqlJsDatabase, table: string): boolean {
  const rows = db.exec(
    `SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND lower(name) = lower(${quoteSqlLiteral(table)}) LIMIT 1`,
  );
  return rows.length > 0 && rows[0].values.length > 0;
}

export function translateAdminCommand(sql: string, ctx: AdminContext): TranslatedQuery | null {
  const norm = sql.trim();

  if (/^SHOW\s+(?:COUNT\s*\(\s*\*\s*\)\s+)?(?:WARNINGS|ERRORS)\s*;?$/i.test(norm)) {
    return { sql: null, result: { columns: ['Level', 'Code', 'Message'], rows: [], rowCount: 0, executionTimeMs: 0 } };
  }
  if (/^SHOW\s+(?:STORAGE\s+)?ENGINES\s*;?$/i.test(norm)) {
    return {
      sql: null,
      result: {
        columns: ['Engine', 'Support', 'Comment'],
        rows: [{ Engine: 'SQLite', Support: 'DEFAULT', Comment: 'SQLite WASM backend (MySQL-compatible mode)' }],
        rowCount: 1,
        executionTimeMs: 0,
      },
    };
  }
  if (/^SHOW\s+(?:FULL\s+)?PROCESSLIST\b/i.test(norm)) {
    return {
      sql: null,
      result: {
        columns: ['Id', 'User', 'Host', 'db', 'Command', 'Time', 'State', 'Info'],
        rows: [{
          Id: 1,
          User: ctx.activeUser,
          Host: 'localhost',
          db: ctx.activeDatabase,
          Command: 'Query',
          Time: 0,
          State: 'simulated — no real server process list is tracked',
          Info: null,
        }],
        rowCount: 1,
        executionTimeMs: 0,
      },
    };
  }
  const { base: showBase, where: showWhere } = splitShowWhere(norm);
  if (/^SHOW\s+(?:GLOBAL\s+|SESSION\s+)?VARIABLES\b/i.test(showBase)) {
    const like = /\bLIKE\s+'((?:''|[^'])*)'/i.exec(showBase)?.[1]?.replace(/''/g, "'");
    const rows = likeRows([
      { Variable_name: 'version', Value: 'SQLite (WASM) — MySQL-compatible mode' },
      { Variable_name: 'max_connections', Value: '1' },
      { Variable_name: 'character_set_server', Value: 'utf8mb4' },
      { Variable_name: 'collation_server', Value: 'utf8mb4_general_ci' },
      { Variable_name: 'autocommit', Value: '1' },
      { Variable_name: 'foreign_key_checks', Value: '1' },
      { Variable_name: 'querycraft_emulation_notice', Value: 'Static placeholders — not live server state' },
    ], like, 'Variable_name');
    return showResult({ columns: ['Variable_name', 'Value'], rows, rowCount: rows.length, executionTimeMs: 0 }, norm, showWhere);
  }
  if (/^SHOW\s+(?:GLOBAL\s+|SESSION\s+)?STATUS\b/i.test(showBase)) {
    const like = /\bLIKE\s+'((?:''|[^'])*)'/i.exec(showBase)?.[1]?.replace(/''/g, "'");
    const rows = likeRows([
      { Variable_name: 'Uptime', Value: '0' },
      { Variable_name: 'querycraft_emulation_notice', Value: 'Status counters are not tracked; values are static placeholders' },
    ], like, 'Variable_name');
    return showResult({ columns: ['Variable_name', 'Value'], rows, rowCount: rows.length, executionTimeMs: 0 }, norm, showWhere);
  }
  if (/^SHOW\s+PRIVILEGES\s*;?$/i.test(norm)) {
    const rows = [
      { Privilege: 'Select', Context: 'Tables', Comment: 'To select rows from tables' },
      { Privilege: 'Insert', Context: 'Tables', Comment: 'To insert rows into tables' },
      { Privilege: 'Update', Context: 'Tables', Comment: 'To update rows in tables' },
      { Privilege: 'Delete', Context: 'Tables', Comment: 'To delete rows from tables' },
      { Privilege: 'Create', Context: 'Databases,Tables,Indexes', Comment: 'To create databases, tables and indexes' },
      { Privilege: 'Drop', Context: 'Databases,Tables', Comment: 'To drop databases and tables' },
      { Privilege: 'Alter', Context: 'Tables', Comment: 'To alter tables' },
      { Privilege: 'Index', Context: 'Tables', Comment: 'To create and drop indexes' },
      { Privilege: 'Execute', Context: 'Functions,Procedures', Comment: 'To execute stored routines' },
    ];
    return { sql: null, result: { columns: ['Privilege', 'Context', 'Comment'], rows, rowCount: rows.length, executionTimeMs: 0 } };
  }
  if (/^SHOW\s+ENGINE\s+\w+\s+STATUS\s*;?$/i.test(norm)) {
    return {
      sql: null,
      result: { columns: ['Type', 'Name', 'Status'], rows: [{ Type: 'SQLite', Name: 'WASM backend', Status: '' }], rowCount: 1, executionTimeMs: 0 },
    };
  }

  if (/^SET\b/i.test(norm)) return translateSet(norm);
  if (/^FLUSH\b/i.test(norm)) return translateFlush(norm);
  if (/^KILL\b/i.test(norm)) return translateKill(norm);
  if (/^LOCK\s+TABLES\b/i.test(norm)) return translateLock(norm);

  const maintenance = /^(OPTIMIZE|CHECK|REPAIR)\s+TABLE\s+(.+?)\s*;?$/i.exec(norm);
  if (maintenance) {
    const table = parseLeadingIdentifier(maintenance[2]);
    if (!table || table.rest.trim()) return syntax(norm, maintenance[1]);
    if (!tableExists(ctx.db, table.identifier)) {
      return {
        sql: null,
        result: sqlErrorEngine.fromMessage(`Table '${table.identifier}' doesn't exist`, {
          sql: norm,
          startTime: performance.now(),
        }),
      };
    }
    return {
      sql: null,
      result: statusResult([{
        Table: table.identifier,
        Op: maintenance[1].toLowerCase(),
        Msg_type: 'status',
        Msg_text: 'OK (simulated for the MySQL sandbox)',
      }]),
    };
  }

  return null;
}

function translateSet(sql: string): TranslatedQuery {
  const fk = /^SET\s+(?:GLOBAL\s+|SESSION\s+)?FOREIGN_KEY_CHECKS\s*=\s*(0|1|ON|OFF)\s*;?$/i.exec(sql);
  if (fk) {
    const on = fk[1] === '1' || /^on$/i.test(fk[1]);
    return { sql: `PRAGMA foreign_keys = ${on ? 'ON' : 'OFF'}` };
  }
  if (/^SET\s+NAMES\b.+$/i.test(sql) || /^SET\s+(?:CHARACTER\s+SET|CHARSET)\b.+$/i.test(sql)) return ok();
  if (/^SET\s+(?:SESSION\s+|GLOBAL\s+)?AUTOCOMMIT\s*=\s*(?:0|1|ON|OFF)\s*;?$/i.test(sql)) return ok();
  if (/^SET\s+TRANSACTION\b.+$/i.test(sql)) return ok();
  if (/^SET\s+(?:GLOBAL\s+|SESSION\s+)?[A-Za-z_][\w$]*\s*=\s*\S[\s\S]*;?$/i.test(sql)) return ok();
  if (/^SET\s+@@(?:(?:GLOBAL|SESSION)\s*\.\s*)?[A-Za-z_][\w$]*\s*=\s*\S[\s\S]*;?$/i.test(sql)) return ok();
  return syntax(sql, 'SET');
}

function translateFlush(sql: string): TranslatedQuery {
  if (/^FLUSH\s+(?:TABLES|STATUS|HOSTS|LOGS|QUERY\s+CACHE)\s*;?$/i.test(sql)) return ok();
  return syntax(sql, 'FLUSH');
}

function translateKill(sql: string): TranslatedQuery {
  if (/^KILL\s+(?:CONNECTION\s+|QUERY\s+)?\d+\s*;?$/i.test(sql)) return ok();
  return syntax(sql, 'KILL');
}

function translateLock(sql: string): TranslatedQuery {
  if (/^LOCK\s+TABLES\b[\s\S]*\b(?:READ|WRITE)\s*;?$/i.test(sql) && !/\bINSTANCE\b/i.test(sql)) return ok();
  return syntax(sql, 'LOCK TABLES');
}
