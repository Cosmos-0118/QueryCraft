import type { QueryResult, StatementQueryResult, TableSchema, Row } from '@/types/database';
import { sqlErrorEngine } from '@/shared/engine/sql-error-engine';
import { handleAlterTableCompatibility, handleDatabaseCommand } from './commands';
import { makeCommandHelpers, type SqlCommandContext } from './commands/command-context';
import { handlePreparedStatementCommand } from './commands/prepared-statements';
import { quoteSqliteIdentifier } from './lexer/sql-primitives';
import { extractCursorDefinitions } from './mysql-compat';
import { isPlSqlBlock, runPlSqlBlock } from './plsql-runtime';
import { loadSqlJs, resetSqlJsLoader } from './sqljs-loader';
import { PrivilegeManager } from './state/privilege-manager';
import { RoutineRegistry } from './state/routine-registry';
import {
  mysqlCompatibilityFallback,
  registerMySqlFunctions,
  translateMySQL,
  validateMySqlBeforeTranslation,
  validateTranslatedMySql,
  type MySqlFunctionHooks,
} from './translation';
import type { SqlJs, SqlJsDatabase } from './types';
import { stripComments } from './utils';
import { splitSqlStatements } from './statement-splitter';
import { rewriteViewDelete, rewriteViewInsert, rewriteViewUpdate } from './view-manager';

export class SqlExecutor {
  private sqlModule: SqlJs | null = null;
  private databases = new Map<string, SqlJsDatabase>();
  private readonly privileges = new PrivilegeManager();
  private readonly routines = new RoutineRegistry();
  private activeDatabase = 'main';
  private lastRowCount = 0;
  private sqliteVersion = '3.54.0';
  private readonly preparedStatements = new Map<string, string>();
  private readonly sessionVariables = new Map<string, string>();
  private readonly mysqlHooks: MySqlFunctionHooks = {
    getDatabase: () => this.activeDatabase,
    getUser: () => this.privileges.getCurrentUserDisplay(),
    getRowCount: () => this.lastRowCount,
    getVersion: () => this.sqliteVersion,
  };

  private commandContext(rawSql: string, startTime: number): SqlCommandContext {
    const helpers = makeCommandHelpers(rawSql, startTime);
    return {
      rawSql,
      cleaned: stripComments(rawSql),
      startTime,
      privileges: this.privileges,
      routines: this.routines,
      sqlModule: this.sqlModule,
      mysqlHooks: this.mysqlHooks,
      getActiveDatabase: () => this.activeDatabase,
      setActiveDatabase: (name: string) => { this.activeDatabase = name; },
      listDatabases: () => this.listDatabases(),
      resolveDatabaseName: (name: string) => this.resolveDatabaseName(name),
      getDatabase: (name: string) => this.databases.get(name),
      createDatabase: (name: string) => this.createDatabase(name),
      dropDatabase: (name: string) => this.dropDatabase(name),
      executeSql: (sql: string) => this.execute(sql),
      ...helpers,
    };
  }

  private createDatabase(name: string): SqlJsDatabase | null {
    if (!this.sqlModule) return null;
    const db = new this.sqlModule.Database();
    db.run('PRAGMA foreign_keys = ON;');
    this.captureVersion(db);
    registerMySqlFunctions(db, this.mysqlHooks);
    this.databases.set(name, db);
    return db;
  }

  private dropDatabase(name: string): void {
    const db = this.databases.get(name);
    if (!db) return;
    db.close();
    this.databases.delete(name);
    this.routines.clearDatabase(name);
    if (this.activeDatabase === name) this.activeDatabase = 'main';
  }

  private captureVersion(db: SqlJsDatabase): void {
    try {
      const rows = db.exec('SELECT sqlite_version()');
      const version = rows[0]?.values[0]?.[0];
      if (version) this.sqliteVersion = String(version);
    } catch {
      this.sqliteVersion = '3.54.0';
    }
  }

  private listDatabases(): string[] {
    return Array.from(this.databases.keys()).sort((a, b) => a.localeCompare(b));
  }

  private resolveDatabaseName(name: string): string | undefined {
    if (this.databases.has(name)) return name;
    const lower = name.toLowerCase();
    return this.listDatabases().find((dbName) => dbName.toLowerCase() === lower);
  }

  private getActiveDb(): SqlJsDatabase | null {
    return this.databases.get(this.activeDatabase) ?? null;
  }

  private registerRuntimeCursors(sql: string): void {
    for (const cursor of extractCursorDefinitions(sql)) {
      this.routines.cursors.set(this.routines.cursorKey(this.activeDatabase, this.routines.runtimeCursorScope, cursor.name), {
        database: this.activeDatabase,
        procedureName: this.routines.runtimeCursorScope,
        name: cursor.name,
        query: cursor.query,
        definition: cursor.definition,
      });
    }
  }

  private fail(message: string, sql: string, startTime: number, translatedSql?: string): QueryResult {
    return sqlErrorEngine.fromMessage(message, { sql, translatedSql, startTime });
  }

  private runOnDatabase(db: SqlJsDatabase, sql: string, postSql: string[] | undefined): { columns: string[]; values: unknown[][] }[] {
    if (!postSql || postSql.length === 0) return db.exec(sql);
    db.run('SAVEPOINT __qc_post');
    try {
      const results = db.exec(sql);
      for (const extra of postSql) db.run(extra);
      db.run('RELEASE SAVEPOINT __qc_post');
      return results;
    } catch (error) {
      try { db.run('ROLLBACK TO SAVEPOINT __qc_post'); } catch { /* partial DDL is discarded */ }
      try { db.run('RELEASE SAVEPOINT __qc_post'); } catch { /* released with the rollback */ }
      throw error;
    }
  }

  async init(): Promise<void> {
    const SQL = await loadSqlJs();
    this.sqlModule = SQL;
    for (const db of this.databases.values()) db.close();
    this.databases.clear();
    this.routines.clear();
    this.lastRowCount = 0;
    this.preparedStatements.clear();
    this.sessionVariables.clear();
    this.activeDatabase = 'main';
    this.createDatabase('main');
    this.privileges.seedAdmin();
  }

  isReady(): boolean {
    return this.getActiveDb() !== null;
  }

  getActiveDatabase(): string {
    return this.activeDatabase;
  }

  getDatabases(): string[] {
    return this.listDatabases();
  }

  getCurrentUserDisplay(): string {
    return this.privileges.getCurrentUserDisplay();
  }

  getUsers(): string[] {
    return this.privileges.listUsers()
      .sort((a, b) => this.privileges.displayUser(a).localeCompare(this.privileges.displayUser(b)))
      .map((user) => this.privileges.displayUser(user));
  }

  useUser(name: string): QueryResult {
    const parsed = this.privileges.parseUserSpec(name);
    if (!parsed) return this.fail(`Invalid user '${name}'`, `SET USER ${name}`, performance.now());
    return this.execute(`SET USER ${this.privileges.formatUser(parsed)}`);
  }

  useDatabase(name: string): QueryResult {
    return this.execute(`USE "${name.replace(/"/g, '""')}"`);
  }

  execute(sql: string): QueryResult {
    const start = performance.now();
    const activeDb = this.getActiveDb();
    if (!activeDb) return this.fail('Database not initialized. Call init() first.', sql, start);
    const normalizedSql = sql.trim();

    if (isPlSqlBlock(normalizedSql)) {
      this.registerRuntimeCursors(normalizedSql);
      const plSqlResult = runPlSqlBlock(normalizedSql, { executeSql: (statement) => this.execute(statement) });
      if (plSqlResult.error) return sqlErrorEngine.enrichResultWithError(plSqlResult, { sql });
      return {
        ...plSqlResult,
        executionTimeMs: plSqlResult.executionTimeMs > 0 ? plSqlResult.executionTimeMs : performance.now() - start,
      };
    }

    const context = this.commandContext(normalizedSql, start);
    const virtualResult = handleDatabaseCommand(context);
    if (virtualResult) return virtualResult;

    const prepared = handlePreparedStatementCommand(normalizedSql, context.cleaned, start, {
      sessionVariables: this.sessionVariables,
      preparedStatements: this.preparedStatements,
      executeSql: (statement) => this.execute(statement),
    });
    if (prepared) return prepared;

    const denied = this.privileges.denyMessage(normalizedSql, this.activeDatabase, (name) => this.resolveDatabaseName(name));
    if (denied) return this.fail(denied, sql, start);

    const blocked = validateMySqlBeforeTranslation(normalizedSql);
    if (blocked) return this.fail(blocked, sql, start);

    const altered = handleAlterTableCompatibility(context);
    if (altered) return altered;

    const viewRewrite = this.rewriteViewDml(activeDb, normalizedSql);
    if (viewRewrite && 'error' in viewRewrite) return this.fail(viewRewrite.error, sql, start);
    if (viewRewrite && 'sql' in viewRewrite) return this.execute(viewRewrite.sql);

    const translated = translateMySQL(normalizedSql, activeDb, this.activeDatabase, this.privileges.getCurrentUserDisplay());
    if (translated.sql === null && translated.result) {
      const resolved = { ...translated.result, executionTimeMs: performance.now() - start };
      if (!resolved.error) return resolved;
      return sqlErrorEngine.enrichResultWithError(resolved, { sql, translatedSql: translated.sql ?? undefined });
    }

    let finalSql = translated.sql ?? normalizedSql;
    const unsupported = validateTranslatedMySql(normalizedSql, finalSql);
    if (unsupported) return this.fail(unsupported, sql, start, finalSql);

    const substituted = this.routines.substituteUserFunctionCalls(finalSql, {
      activeDatabase: this.activeDatabase,
      useDatabase: (name) => this.useDatabase(name),
      execute: (statement) => this.execute(statement),
      hasPrivilege: (privilege, database) => this.privileges.hasPrivilege(privilege, database),
      currentUser: this.privileges.getCurrentUserDisplay(),
    });
    if (substituted.error) return this.fail(substituted.error, sql, start, finalSql);
    finalSql = substituted.sql;

    try {
      const results = this.runOnDatabase(activeDb, finalSql, translated.postSql);
      const elapsed = performance.now() - start;
      if (results.length === 0) {
        const isReadQuery = /^(SELECT|WITH|PRAGMA|EXPLAIN)/i.test(finalSql.trim());
        if (!isReadQuery) this.lastRowCount = activeDb.getRowsModified();
        return {
          columns: [],
          rows: [],
          rowCount: isReadQuery ? 0 : this.lastRowCount,
          executionTimeMs: elapsed,
        };
      }
      const { columns: rawColumns, values } = results[0];
      const renames = translated.columnRenames ?? {};
      const columns = rawColumns.map((column) => renames[column] ?? column);
      const rows: Row[] = values.map((vals) => {
        const row: Row = {};
        columns.forEach((column, index) => { row[column] = vals[index]; });
        return row;
      });
      return { columns, rows, rowCount: rows.length, executionTimeMs: elapsed };
    } catch (error) {
      const fallback = mysqlCompatibilityFallback(normalizedSql, finalSql, error);
      if (fallback) return this.fail(fallback, sql, start, finalSql);
      return sqlErrorEngine.fromUnknownError(error, { sql, translatedSql: finalSql, startTime: start });
    }
  }

  private rewriteViewDml(db: SqlJsDatabase, sql: string): { sql: string } | { error: string } | null {
    const verb = sql.trim().slice(0, 6).toUpperCase();
    if (verb.startsWith('UPDATE')) return rewriteViewUpdate(db, sql);
    if (verb.startsWith('DELETE')) return rewriteViewDelete(db, sql);
    if (verb.startsWith('INSERT')) return rewriteViewInsert(db, sql);
    return null;
  }

  getTables(): TableSchema[] {
    const activeDb = this.getActiveDb();
    if (!activeDb) return [];
    const result = activeDb.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    if (result.length === 0) return [];
    return result[0].values.map(([tableName]) => {
      const name = String(tableName);
      const quoted = quoteSqliteIdentifier(name);
      const pragmaResult = activeDb.exec(`PRAGMA table_info(${quoted})`);
      const fkResult = activeDb.exec(`PRAGMA foreign_key_list(${quoted})`);
      const fks: Record<string, { table: string; column: string }> = {};
      for (const row of fkResult[0]?.values ?? []) {
        fks[String(row[3])] = { table: String(row[2]), column: String(row[4]) };
      }
      const columns = (pragmaResult[0]?.values ?? []).map((row) => {
        const colName = String(row[1]);
        return {
          name: colName,
          type: String(row[2]),
          nullable: row[3] === 0,
          primaryKey: Number(row[5] ?? 0) > 0,
          foreignKey: fks[colName],
        };
      });
      return { name, columns };
    });
  }

  loadSQL(sql: string): QueryResult {
    const statements = splitSqlStatements(sql);
    if (statements.length === 0) return { columns: [], rows: [], rowCount: 0, executionTimeMs: 0 };
    let finalResult: QueryResult = { columns: [], rows: [], rowCount: 0, executionTimeMs: 0 };
    const statementResults: StatementQueryResult[] = [];
    for (const statement of statements) {
      const result = this.execute(statement);
      finalResult = result;
      statementResults.push({
        statement,
        database: this.activeDatabase,
        columns: result.columns,
        rows: result.rows,
        rowCount: result.rowCount,
        executionTimeMs: result.executionTimeMs,
        error: result.error,
        errorDetails: result.errorDetails,
      });
      if (result.error) return { ...result, statementResults };
    }
    return { ...finalResult, statementResults };
  }

  reset(): void {
    for (const db of this.databases.values()) db.close();
    this.databases.clear();
    this.routines.clear();
    this.lastRowCount = 0;
    this.preparedStatements.clear();
    this.sessionVariables.clear();
    this.sqlModule = null;
    this.activeDatabase = 'main';
    this.privileges.reset();
    resetSqlJsLoader();
  }

  exportCSV(result: QueryResult): string {
    if (result.columns.length === 0) return '';
    const header = result.columns.map((column) => `"${column.replace(/"/g, '""')}"`).join(',');
    const rows = result.rows.map((row) => result.columns.map((column) => {
      const value = row[column];
      if (value === null || value === undefined) return '';
      return `"${String(value).replace(/"/g, '""')}"`;
    }).join(','));
    return [header, ...rows].join('\n');
  }
}
