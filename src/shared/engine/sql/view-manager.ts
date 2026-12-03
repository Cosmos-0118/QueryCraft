import { quoteSqlLiteral, quoteSqliteIdentifier, sqlForAnalysis } from './lexer/sql-primitives';
import type { SqlJsDatabase } from './types';

interface ViewDefinition {
  name: string;
  baseTable: string;
  whereClause: string | null;
}

export type ViewRewrite = { sql: string } | { error: string } | null;

function getViewSql(db: SqlJsDatabase, name: string): string | null {
  try {
    const result = db.exec(
      `SELECT sql FROM sqlite_master WHERE type = 'view' AND lower(name) = lower(${quoteSqlLiteral(name)})`,
    );
    if (!result[0]?.values.length) return null;
    return String(result[0].values[0][0]);
  } catch {
    return null;
  }
}

function readIdentifier(sql: string, start: number): { name: string; end: number } | null {
  let i = start;
  while (i < sql.length && /\s/.test(sql[i])) i += 1;
  const ch = sql[i];
  if (!ch) return null;
  if (ch === '`' || ch === '"' || ch === "'") {
    let end = i + 1;
    while (end < sql.length && sql[end] !== ch) end += 1;
    if (end >= sql.length) return null;
    return { name: sql.slice(i + 1, end), end: end + 1 };
  }
  const match = /^[A-Za-z_][\w$]*/.exec(sql.slice(i));
  if (!match) return null;
  return { name: match[0], end: i + match[0].length };
}

function findClause(sql: string, keyword: string, from = 0): number {
  let depth = 0;
  let i = from;
  const pattern = new RegExp(`^${keyword}\\b`, 'i');
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === '\\') { i += 2; continue; }
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) { i += 2; continue; }
          break;
        }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && pattern.test(sql.slice(i))) return i;
    i += 1;
  }
  return -1;
}

function parseSimpleView(sql: string): ViewDefinition | { error: string } | null {
  const analyzed = sqlForAnalysis(sql);
  const header = /^CREATE\s+VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?(\S+)\s+AS\s+([\s\S]+)$/i.exec(sql.trim());
  if (!header) return null;
  const select = header[2].trim().replace(/;\s*$/, '');
  if (/\bDISTINCT\b|\bGROUP\s+BY\b|\bHAVING\b|\bLIMIT\b|\bJOIN\b|\bUNION\b|\b(?:COUNT|SUM|AVG|MIN|MAX|GROUP_CONCAT)\s*\(/i.test(analyzed)) {
    return { error: 'not-updatable' };
  }
  const fromAt = findClause(select, 'FROM');
  if (fromAt < 0) return null;
  const table = readIdentifier(select, fromAt + 4);
  if (!table) return null;
  const afterTable = select.slice(table.end);
  if (/\bJOIN\b/i.test(sqlForAnalysis(afterTable.split(/\bWHERE\b/i)[0] ?? ''))) return { error: 'not-updatable' };
  const whereAt = findClause(select, 'WHERE', table.end);
  let whereClause: string | null = null;
  if (whereAt >= 0) {
    const tail = select.slice(whereAt + 5);
    const endMarkers = ['ORDER', 'GROUP', 'LIMIT', 'HAVING'];
    let end = tail.length;
    for (const marker of endMarkers) {
      const at = findClause(tail, marker);
      if (at >= 0) end = Math.min(end, at);
    }
    whereClause = tail.slice(0, end).trim() || null;
  }
  return { name: header[1].replace(/^[`"']|[`"']$/g, ''), baseTable: table.name, whereClause };
}

function targetName(sql: string, pattern: RegExp): string | null {
  const match = pattern.exec(sql.trim().replace(/;\s*$/, ''));
  if (!match) return null;
  return match[1].replace(/^[`"']|[`"']$/g, '');
}

function mergeWhere(viewWhere: string | null, statementWhere: string | null): string {
  if (viewWhere && statementWhere) return ` WHERE (${viewWhere}) AND (${statementWhere})`;
  if (viewWhere) return ` WHERE ${viewWhere}`;
  if (statementWhere) return ` WHERE ${statementWhere}`;
  return '';
}

function statementWhere(sql: string, keywordAt: number): string | null {
  const whereAt = findClause(sql, 'WHERE', keywordAt);
  if (whereAt < 0) return null;
  const tail = sql.slice(whereAt + 5);
  let end = tail.length;
  for (const marker of ['ORDER', 'GROUP', 'LIMIT', 'RETURNING']) {
    const at = findClause(tail, marker);
    if (at >= 0) end = Math.min(end, at);
  }
  return tail.slice(0, end).trim() || null;
}

function notUpdatable(name: string, verb: string): ViewRewrite {
  return { error: `The target table ${name} of the ${verb} is not updatable` };
}

export function isView(db: SqlJsDatabase, name: string): boolean {
  return getViewSql(db, name) !== null;
}

export function rewriteViewUpdate(db: SqlJsDatabase, rawSql: string): ViewRewrite {
  const sql = rawSql.trim().replace(/;\s*$/, '');
  const name = targetName(sql, /^UPDATE\s+([^\s]+)\s+SET\b/i);
  if (!name) return null;
  const viewSql = getViewSql(db, name);
  if (!viewSql) return null;
  const parsed = parseSimpleView(viewSql);
  if (!parsed) return notUpdatable(name, 'UPDATE');
  if ('error' in parsed) return notUpdatable(name, 'UPDATE');
  const setAt = findClause(sql, 'SET');
  if (setAt < 0) return null;
  const whereAt = findClause(sql, 'WHERE', setAt);
  const setClause = sql.slice(setAt + 3, whereAt >= 0 ? whereAt : undefined).trim().replace(/;\s*$/, '');
  return {
    sql: `UPDATE ${quoteSqliteIdentifier(parsed.baseTable)} SET ${setClause}${mergeWhere(parsed.whereClause, statementWhere(sql, setAt))}`,
  };
}

export function rewriteViewDelete(db: SqlJsDatabase, rawSql: string): ViewRewrite {
  const sql = rawSql.trim().replace(/;\s*$/, '');
  const name = targetName(sql, /^DELETE\s+FROM\s+([^\s]+)/i);
  if (!name) return null;
  const viewSql = getViewSql(db, name);
  if (!viewSql) return null;
  const parsed = parseSimpleView(viewSql);
  if (!parsed || 'error' in parsed) return notUpdatable(name, 'DELETE');
  const fromAt = findClause(sql, 'FROM');
  return {
    sql: `DELETE FROM ${quoteSqliteIdentifier(parsed.baseTable)}${mergeWhere(parsed.whereClause, statementWhere(sql, fromAt < 0 ? 0 : fromAt))}`,
  };
}

export function rewriteViewInsert(db: SqlJsDatabase, sql: string): ViewRewrite {
  const name = targetName(sql, /^INSERT\s+(?:OR\s+\w+\s+)?INTO\s+([^\s]+)/i);
  if (!name) return null;
  const viewSql = getViewSql(db, name);
  if (!viewSql) return null;
  const parsed = parseSimpleView(viewSql);
  if (!parsed || 'error' in parsed) return notUpdatable(name, 'INSERT');
  const intoAt = findClause(sql, 'INTO');
  const ident = readIdentifier(sql, intoAt + 4);
  if (!ident) return null;
  return { sql: `INSERT INTO ${quoteSqliteIdentifier(parsed.baseTable)}${sql.slice(ident.end).replace(/;\s*$/, '')}` };
}
