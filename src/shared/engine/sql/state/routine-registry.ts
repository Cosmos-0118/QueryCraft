import type { QueryResult } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { isInsideStringOrComment, findMatchingParen, splitTopLevelComma, toSqlLiteral } from '../lexer/sql-primitives';
import { replaceSqlIdentifiers } from '../lexer/sql-tokenizer';
import { runPlSqlBlock } from '../plsql-runtime';
import type { ProcedureParam, StoredCursor, StoredFunction, StoredProcedure, StoredTrigger } from '../types';

export interface RoutineRuntime {
  activeDatabase: string;
  useDatabase: (name: string) => QueryResult;
  execute: (sql: string) => QueryResult;
  hasPrivilege: (privilege: 'EXECUTE', database: string) => boolean;
  currentUser: string;
}

export class RoutineRegistry {
  readonly procedures = new Map<string, StoredProcedure>();
  readonly functions = new Map<string, StoredFunction>();
  readonly triggers = new Map<string, StoredTrigger>();
  readonly cursors = new Map<string, StoredCursor>();
  readonly runtimeCursorScope = 'session';

  clear(): void {
    this.procedures.clear();
    this.functions.clear();
    this.triggers.clear();
    this.cursors.clear();
  }

  procedureKey(database: string, name: string): string {
    return `${database.toLowerCase()}.${name.toLowerCase()}`;
  }

  functionKey(database: string, name: string): string {
    return `${database.toLowerCase()}.${name.toLowerCase()}`;
  }

  triggerKey(database: string, name: string): string {
    return `${database.toLowerCase()}.${name.toLowerCase()}`;
  }

  cursorKey(database: string, procedureName: string, cursorName: string): string {
    return `${database.toLowerCase()}.${procedureName.toLowerCase()}.${cursorName.toLowerCase()}`;
  }

  clearProcedure(database: string, procedureName: string): void {
    this.procedures.delete(this.procedureKey(database, procedureName));
    const prefix = `${database.toLowerCase()}.${procedureName.toLowerCase()}.`;
    for (const key of Array.from(this.cursors.keys())) {
      if (key.startsWith(prefix)) this.cursors.delete(key);
    }
  }

  clearDatabase(database: string): void {
    const prefix = `${database.toLowerCase()}.`;
    for (const map of [this.procedures, this.functions, this.triggers, this.cursors]) {
      for (const key of Array.from(map.keys())) {
        if (key.startsWith(prefix)) map.delete(key);
      }
    }
  }

  executeStoredProcedure(procedure: StoredProcedure, argsRaw: string, startTime: number, rawSql: string, runtime: RoutineRuntime): QueryResult {
    if (!runtime.hasPrivilege('EXECUTE', procedure.database)) {
      return sqlErrorEngine.fromMessage(
        `Access denied for user '${runtime.currentUser}' to EXECUTE procedure '${procedure.name}'`,
        { sql: rawSql, startTime },
      );
    }
    const args = argsRaw.trim() ? splitTopLevelComma(argsRaw) : [];
    if (args.length !== procedure.params.length) {
      return sqlErrorEngine.fromMessage(
        `Procedure '${procedure.name}' expects ${procedure.params.length} argument(s) but received ${args.length}`,
        { sql: rawSql, startTime },
      );
    }
    const substituted = this.substituteParams(procedure.body, procedure.params, args);
    if (substituted.error) return sqlErrorEngine.fromMessage(substituted.error, { sql: rawSql, startTime });
    const previous = runtime.activeDatabase;
    const switched = runtime.useDatabase(procedure.database);
    if (switched.error) return switched;
    try {
      const result = runtime.execute(`BEGIN ${substituted.sql.trim()} END;`);
      return { ...result, executionTimeMs: performance.now() - startTime };
    } finally {
      runtime.useDatabase(previous);
    }
  }

  substituteUserFunctionCalls(sql: string, runtime: RoutineRuntime): { sql: string; error?: string } {
    const names = Array.from(this.functions.values())
      .filter((fn) => fn.database === runtime.activeDatabase)
      .map((fn) => fn.name);
    if (names.length === 0) return { sql };
    const pattern = new RegExp(`\\b(${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*\\(`, 'gi');
    let output = '';
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(sql)) !== null) {
      if (isInsideStringOrComment(sql, match.index)) continue;
      const openParen = pattern.lastIndex - 1;
      const close = findMatchingParen(sql, openParen);
      if (close < 0) break;
      const fn = this.functions.get(this.functionKey(runtime.activeDatabase, match[1]));
      const args = splitTopLevelComma(sql.slice(openParen + 1, close));
      if (!fn) {
        pattern.lastIndex = close + 1;
        continue;
      }
      const evaluated = this.evaluateStoredFunction(fn, args, runtime);
      if (evaluated.error) return { sql: '', error: evaluated.error };
      output += sql.slice(cursor, match.index);
      output += toSqlLiteral(evaluated.value === null || evaluated.value === undefined ? 'NULL' : String(evaluated.value));
      cursor = close + 1;
      pattern.lastIndex = cursor;
    }
    return { sql: output + sql.slice(cursor) };
  }

  private substituteParams(body: string, params: ProcedureParam[], args: string[]): { sql: string; error?: string } {
    const replacements = new Map<string, string>();
    for (let i = 0; i < params.length; i += 1) {
      const param = params[i];
      if (!param) continue;
      if (param.mode !== 'IN') {
        return { sql: '', error: `Procedure parameter mode '${param.mode}' is not supported yet. Use IN parameters only.` };
      }
      replacements.set(param.name.toLowerCase(), toSqlLiteral(args[i] ?? 'NULL'));
    }
    return { sql: replaceSqlIdentifiers(body, replacements) };
  }

  private evaluateStoredFunction(fn: StoredFunction, args: string[], runtime: RoutineRuntime): { value: unknown; error?: string } {
    if (args.length !== fn.params.length) {
      return { value: null, error: `Function '${fn.name}' expects ${fn.params.length} argument(s) but received ${args.length}` };
    }
    const substituted = this.substituteParams(fn.body, fn.params, args);
    if (substituted.error) return { value: null, error: substituted.error };
    const previous = runtime.activeDatabase;
    const switched = runtime.useDatabase(fn.database);
    if (switched.error) return { value: null, error: switched.error };
    try {
      const result = runPlSqlBlock(`BEGIN ${substituted.sql.trim()} END;`, { executeSql: (statement) => runtime.execute(statement) });
      if (result.error) return { value: null, error: result.error };
      if (result.returnValue !== undefined) return { value: result.returnValue };
      if (result.rows.length > 0) return { value: Object.values(result.rows[0])[0] ?? null };
      return { value: null };
    } finally {
      runtime.useDatabase(previous);
    }
  }
}
