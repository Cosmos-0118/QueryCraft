import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { stripComments } from '../utils';
import type { SqlJsDatabase, TranslatedQuery } from '../types';
import { translateAdminCommand } from './admin-commands';
import { rewriteCreateTable } from './ddl-rewriter';
import { rewriteStructuralDml } from './dml-rewriter';
import { rewriteExpressions } from './expression-rewriter';
import { rewriteFromDual } from './rewrite-logical';
import { rewriteSubqueryOperators } from './subquery-rewriter';
import { MySqlTranslationError } from './translation-error';

export function translateMySQL(
  raw: string,
  db: SqlJsDatabase,
  activeDatabase: string,
  activeUser: string,
): TranslatedQuery {
  try {
    return translateUnchecked(raw, db, activeDatabase, activeUser);
  } catch (error) {
    if (!(error instanceof MySqlTranslationError)) throw error;
    return { sql: null, result: sqlErrorEngine.fromMessage(error.message, { sql: raw, startTime: performance.now() }) };
  }
}

function translateUnchecked(
  raw: string,
  db: SqlJsDatabase,
  activeDatabase: string,
  activeUser: string,
): TranslatedQuery {
  const cleaned = stripComments(raw).trim();
  const admin = translateAdminCommand(cleaned, { db, activeDatabase, activeUser });
  if (admin) return admin;

  const structural = rewriteStructuralDml(cleaned, db);
  if (structural?.sql === null) return structural;
  if (structural?.retranslate && structural.innerSql) {
    const inner = translateUnchecked(structural.innerSql, db, activeDatabase, activeUser);
    if (inner.sql === null) return inner;
    return {
      sql: `EXPLAIN QUERY PLAN ${inner.sql}`,
      columnRenames: inner.columnRenames,
      postSql: inner.postSql,
    };
  }

  let sql = rewriteFromDual(structural?.sql ?? cleaned, db);
  let postSql = [...(structural?.postSql ?? [])];
  const expressions = rewriteExpressions(sql);
  sql = expressions.sql;
  const ddl = rewriteCreateTable(sql);
  sql = ddl.sql;
  postSql = [...postSql, ...ddl.postSql];
  sql = rewriteSubqueryOperators(sql);
  return {
    sql,
    columnRenames: expressions.columnRenames,
    postSql: postSql.length > 0 ? postSql : undefined,
  };
}

export { rewriteSubqueryOperators } from './subquery-rewriter';
export { validateMySqlBeforeTranslation, validateTranslatedMySql, mysqlCompatibilityFallback } from './mysql-validator';
export { registerMySqlFunctions, type MySqlFunctionHooks } from './functions';
