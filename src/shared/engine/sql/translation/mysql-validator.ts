import { extractLeadingSqlVerb } from '../lexer/sql-privilege-analyzer';
import { sqlForAnalysis } from '../lexer/sql-primitives';
import { stripComments } from '../utils';

interface MySqlPattern {
  pattern: RegExp;
  reason: string;
  /** Report `reason` as-is (a MySQL syntax error) instead of an 'unsupported feature' notice. */
  syntaxError?: boolean;
}

const UNSUPPORTED_MYSQL_PATTERNS: MySqlPattern[] = [
  {
    pattern: /\bCREATE\s+OR\s+REPLACE\s+TABLE\b/i,
    reason: 'CREATE OR REPLACE TABLE is not valid MySQL syntax and is not supported.',
  },
  {
    pattern: /^LOAD\s+(?:DATA|XML)\b/i,
    reason: 'Bulk file import commands require filesystem and server-side MySQL capabilities.',
  },
  {
    pattern: /^HANDLER\b/i,
    reason: 'HANDLER statements depend on MySQL storage-engine cursor internals.',
  },
  {
    pattern: /^XA\b/i,
    reason: 'XA distributed transaction commands are not available in this sandbox.',
  },
  {
    pattern: /^(?:START|STOP)\s+(?:SLAVE|REPLICA)\b/i,
    reason: 'Replication control commands require a real MySQL replication server.',
  },
  {
    pattern: /^CHANGE\s+(?:MASTER|REPLICATION\s+SOURCE)\b/i,
    reason: 'Replication source configuration commands require a real MySQL server.',
  },
  {
    pattern: /^RESET\b/i,
    reason: 'RESET MASTER, RESET SLAVE, and RESET REPLICA are server-level MySQL operations.',
  },
  {
    pattern: /^LOCK\s+INSTANCE\b/i,
    reason: 'Instance lock commands require server-level MySQL locking.',
  },
  {
    pattern: /^UNLOCK\s+(?:INSTANCE|TABLES)\b/i,
    reason: 'UNLOCK INSTANCE and UNLOCK TABLES are not supported in this sandbox.',
  },
  {
    pattern: /^FLUSH\s+TABLES\s+WITH\s+READ\s+LOCK\b/i,
    reason: 'FLUSH TABLES WITH READ LOCK requires server-level table locking.',
  },
  {
    pattern: /^BINLOG\b/i,
    reason: 'BINLOG commands require MySQL binary log infrastructure.',
  },
  {
    pattern: /^(?:INSTALL|UNINSTALL)\s+PLUGIN\b/i,
    reason: 'Plugin management requires a server process and plugin subsystem.',
  },
  {
    pattern: /^SHUTDOWN\b/i,
    reason: 'SHUTDOWN is a server control command and is not supported in this sandbox.',
  },
  {
    pattern: /^CLONE\b/i,
    reason: 'CLONE requires MySQL server-side clone plugin support.',
  },
  {
    pattern: /^(?:CREATE|ALTER)\s+TABLE\b[\s\S]*\bPARTITION\s+BY\b/i,
    reason: 'MySQL table partition clauses are not supported by this sandbox.',
  },
  {
    pattern: /^(?:CREATE|ALTER)\s+TABLE\b[\s\S]*\bTABLESPACE\b/i,
    reason: 'MySQL tablespace clauses require server-managed storage engines.',
  },
  {
    pattern: /\b(?:FULLTEXT|SPATIAL)\s+(?:INDEX|KEY)\b/i,
    reason: 'FULLTEXT and SPATIAL index features are not available in this sandbox.',
  },
  {
    pattern: /\bMATCH\s*\([^)]*\)\s*AGAINST\s*\(/i,
    reason: 'MySQL full-text MATCH ... AGAINST expressions are not supported in this sandbox.',
  },
  {
    pattern: /\bWITH\s+ROLLUP\b/i,
    reason: 'MySQL WITH ROLLUP aggregation is not supported.',
  },
  {
    pattern: /\bJSON_TABLE\s*\(/i,
    reason: 'JSON_TABLE is a MySQL-specific table function and is not available here.',
  },
  {
    pattern: /^CREATE\s+(?:TEMPORARY\s+)?TABLE\s+\S+\s+LIKE\s+\S+/i,
    reason:
      'CREATE TABLE ... LIKE is not emulated. Use SHOW CREATE TABLE on the source, then CREATE TABLE with the same definition.',
  },
  {
    pattern: /\bINTO\s+(?:OUTFILE|DUMPFILE)\b/i,
    reason: 'SELECT ... INTO OUTFILE/DUMPFILE requires server filesystem access and is not available in this sandbox.',
  },
  {
    pattern: /\bSELECT\b[\s\S]*\bINTO\s+@\w+/i,
    reason: 'SELECT ... INTO @variable assignments are not emulated. Use SET @variable = (SELECT ...) instead.',
  },
  {
    pattern: /\bPROCEDURE\s+ANALYSE\s*\(/i,
    reason: 'PROCEDURE ANALYSE() is a legacy MySQL extension with no equivalent here.',
  },
  {
    pattern: /\bREGEXP\b|\bRLIKE\b/i,
    reason: 'REGEXP and RLIKE operators are not available in this sandbox.',
  },
  {
    pattern: /\b(?:LIMIT|OFFSET)\s+-|\bLIMIT\s+\d+\s*,\s*-/i,
    reason: 'You have an error in your SQL syntax: LIMIT and OFFSET must be non-negative integers.',
    syntaxError: true,
  },
  {
    pattern: /\bUPDATE\b[\s\S]*\bLIMIT\s+\d+\s*;?\s*$/i,
    reason: 'UPDATE ... LIMIT is a MySQL extension that is not supported. Rewrite it with a WHERE clause.',
  },
  {
    pattern: /\bDELETE\b[\s\S]*\bLIMIT\s+\d+\s*;?\s*$/i,
    reason: 'DELETE ... LIMIT is a MySQL extension that is not supported. Rewrite it with a WHERE clause.',
  },
];

const SQLITE_EXECUTABLE_VERBS = new Set([
  'ALTER', 'ANALYZE', 'ATTACH', 'BEGIN', 'COMMIT', 'CREATE', 'DELETE', 'DETACH', 'DROP',
  'EXPLAIN', 'INSERT', 'PRAGMA', 'REINDEX', 'RELEASE', 'RENAME', 'REPLACE', 'ROLLBACK',
  'SAVEPOINT', 'SELECT', 'START', 'UPDATE', 'VACUUM', 'VALUES', 'WITH',
]);

function rejectReason(sql: string): string | null {
  const analyzed = sqlForAnalysis(sql);
  if (!analyzed) return null;
  for (const unsupported of UNSUPPORTED_MYSQL_PATTERNS) {
    if (unsupported.pattern.test(analyzed)) {
      return unsupported.syntaxError ? unsupported.reason : `${unsupported.reason} Unsupported in this MySQL sandbox.`;
    }
  }
  return null;
}

/** Run before translateMySQL, on code with comments stripped and string literals masked. */
export function validateMySqlBeforeTranslation(sql: string): string | null {
  return rejectReason(sql);
}

export function validateTranslatedMySql(originalSql: string, translatedSql: string): string | null {
  const pre = rejectReason(originalSql);
  if (pre) return pre;
  const cleaned = stripComments(originalSql);
  const leadingVerb = extractLeadingSqlVerb(cleaned);
  if (!leadingVerb) return null;
  const translatedLeadingVerb = extractLeadingSqlVerb(translatedSql);
  if (translatedLeadingVerb && SQLITE_EXECUTABLE_VERBS.has(translatedLeadingVerb)) return null;
  const normalized = sqlForAnalysis(originalSql);
  if (leadingVerb === 'SHOW' && /^\s*SHOW\b/i.test(translatedSql.trim())) {
    return `Unsupported SHOW command variant: '${normalized}'. This sandbox supports many SHOW commands, but not this variant yet.`;
  }
  if (leadingVerb === 'SHOW') return null;
  if (!SQLITE_EXECUTABLE_VERBS.has(leadingVerb)) {
    return `Unsupported MySQL command '${leadingVerb}'. This command requires MySQL server features that are unavailable in this sandbox.`;
  }
  return null;
}

export function mysqlCompatibilityFallback(
  originalSql: string,
  translatedSql: string,
  error: unknown,
): string | null {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();
  const looksLikeParserFailure =
    lower.includes('syntax error') ||
    lower.includes('incomplete input') ||
    lower.includes('unrecognized token') ||
    lower.includes('no such function') ||
    lower.includes('near "') ||
    lower.includes("near '");
  if (!looksLikeParserFailure) return null;
  return validateTranslatedMySql(originalSql, translatedSql);
}
