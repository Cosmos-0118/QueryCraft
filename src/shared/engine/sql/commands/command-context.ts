import type { QueryResult } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import type { MySqlFunctionHooks } from '../translation/mysql-functions';
import type { SqlJs, SqlJsDatabase } from '../types';
import { okResult } from '../utils';
import type { PrivilegeManager } from '../state/privilege-manager';
import type { RoutineRegistry } from '../state/routine-registry';

export interface SqlCommandContext {
  rawSql: string;
  cleaned: string;
  startTime: number;
  privileges: PrivilegeManager;
  routines: RoutineRegistry;
  sqlModule: SqlJs | null;
  mysqlHooks: MySqlFunctionHooks;
  getActiveDatabase(): string;
  setActiveDatabase(name: string): void;
  listDatabases(): string[];
  resolveDatabaseName(name: string): string | undefined;
  getDatabase(name: string): SqlJsDatabase | undefined;
  createDatabase(name: string): SqlJsDatabase | null;
  dropDatabase(name: string): void;
  executeSql(sql: string): QueryResult;
  fail(message: string): QueryResult;
  ok(): QueryResult;
}

export function makeCommandHelpers(
  rawSql: string,
  startTime: number,
): Pick<SqlCommandContext, 'fail' | 'ok'> {
  return {
    fail(message: string): QueryResult {
      return sqlErrorEngine.fromMessage(message, { sql: rawSql, startTime });
    },
    ok(): QueryResult {
      return okResult(startTime);
    },
  };
}
