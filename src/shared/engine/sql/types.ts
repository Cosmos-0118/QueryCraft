import type { QueryResult } from '@/types/database';

export type SqlJsFunction = (...args: unknown[]) => unknown;

export type SqlJsDatabase = {
  run: (sql: string) => void;
  exec: (sql: string) => { columns: string[]; values: unknown[][] }[];
  getRowsModified: () => number;
  create_function: (name: string, fn: SqlJsFunction) => void;
  close: () => void;
};

export type SqlJs = {
  Database: new () => SqlJsDatabase;
};

export interface TranslatedQuery {
  sql: string | null;
  result?: QueryResult;
  /** Maps rewritten SQLite expression → original MySQL function call for column renaming */
  columnRenames?: Record<string, string>;
  /** Statements that must run after `sql` in the same savepoint (inline CREATE INDEX, sequence resets). */
  postSql?: string[];
}

export type SupportedPrivilege =
  | 'ALL PRIVILEGES'
  | 'SELECT'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'CREATE'
  | 'ALTER'
  | 'DROP'
  | 'INDEX'
  | 'REFERENCES'
  | 'EXECUTE';

export interface DbUser {
  username: string;
  host: string;
  password?: string;
}

export interface GrantEntry {
  database: string;
  table: string;
  privileges: Set<SupportedPrivilege>;
  withGrantOption: boolean;
}

export interface ProcedureParam {
  name: string;
  mode: 'IN' | 'OUT' | 'INOUT';
}

export interface StoredProcedure {
  database: string;
  name: string;
  params: ProcedureParam[];
  body: string;
  definition: string;
}

export interface StoredFunction {
  database: string;
  name: string;
  params: ProcedureParam[];
  body: string;
  definition: string;
}

export interface StoredTrigger {
  database: string;
  name: string;
  table: string;
  definition: string;
  sqliteDefinition: string;
}

export interface StoredCursor {
  database: string;
  procedureName: string;
  name: string;
  query: string;
  definition: string;
}

export interface TableColumnMeta {
  name: string;
  definition: string;
}

export interface RebuildColumnSpec {
  name: string;
  definition: string;
  sourceName?: string;
}

export interface ParsedCreateTableMeta {
  columns: TableColumnMeta[];
  tableConstraints: string[];
  trailingClause: string;
}

export interface SchemaObjectSnapshot {
  type: 'index' | 'trigger';
  name: string;
  sql: string;
}

export const SUPPORTED_PRIVILEGES: Set<SupportedPrivilege> = new Set([
  'ALL PRIVILEGES',
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'ALTER',
  'DROP',
  'INDEX',
  'REFERENCES',
  'EXECUTE',
]);
