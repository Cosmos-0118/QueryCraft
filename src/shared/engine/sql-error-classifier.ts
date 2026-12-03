import type { SqlErrorCategory } from '@/types/sql-error';
import {
  classifyCheckFailure,
  classifyFunctionError,
  classifyIntegrityFailure,
  classifyOwnMessage,
} from './sql-error-constraints';

export interface Classification {
  code: string;
  category: SqlErrorCategory;
  title: string;
  message: string;
  hint?: string;
  recoverable: boolean;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function parsePosition(rawMessage: string, sql: string) {
  const positionMatch = rawMessage.match(/at position\s+(\d+)/i);
  if (positionMatch) {
    const index = Number(positionMatch[1]);
    if (Number.isFinite(index) && index >= 0) {
      let line = 1;
      let column = 1;
      for (let i = 0; i < sql.length && i < index; i += 1) {
        if (sql[i] === '\n') {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
      }
      return { line, column };
    }
  }

  const tokenMatch = rawMessage.match(/near\s+["']([^"']+)["']/i);
  if (tokenMatch) {
    const token = tokenMatch[1].trim();
    const tokenIndex = sql.toLowerCase().indexOf(token.toLowerCase());
    if (tokenIndex >= 0) {
      let line = 1;
      let column = 1;
      for (let i = 0; i < tokenIndex; i += 1) {
        if (sql[i] === '\n') {
          line += 1;
          column = 1;
        } else {
          column += 1;
        }
      }
      return { line, column };
    }
  }

  return undefined;
}

function contextual(rawMessage: string, generic: string): string {
  const trimmed = rawMessage.trim();
  if (!trimmed) return generic;
  if (/access denied|doesn't exist|does not exist|unknown |already exists|ambiguous column|not updatable|misuse of aggregate|columns but|no such |constraint failed|syntax error|near /i.test(trimmed)) {
    return trimmed;
  }
  return generic;
}

export function classifyError(rawMessage: string, sql = ''): Classification {
  const msg = normalizeWhitespace(rawMessage);
  const lower = msg.toLowerCase();
  const statement = sql.trim();

  if (lower.includes('not initialized') || lower.includes('engine not ready')) {
    return {
      code: 'QC_ENGINE_NOT_READY',
      category: 'engine',
      title: 'SQL engine is not ready',
      message: 'The SQL engine is still starting up. Try running the query again in a moment.',
      hint: 'Wait for initialization to complete, then retry.',
      recoverable: true,
    };
  }

  if (lower.includes('access denied')) {
    return {
      code: 'QC_PERMISSION_DENIED',
      category: 'permission',
      title: 'Permission denied',
      message: contextual(msg, 'Access denied for this operation.'),
      hint: 'Switch to a user with the required privileges or GRANT the missing permission.',
      recoverable: true,
    };
  }

  const specific = classifyOwnMessage(msg) ?? classifyCheckFailure(msg) ?? classifyIntegrityFailure(msg) ?? classifyFunctionError(msg);
  if (specific) return specific;

  if (lower.includes('cannot drop default admin user')) {
    return {
      code: 'QC_PROTECTED_ADMIN',
      category: 'permission',
      title: 'Protected admin user',
      message: 'Cannot drop default admin user.',
      hint: 'Create and use other accounts, but keep the default admin account intact.',
      recoverable: true,
    };
  }

  if (
    /\bunknown\s+(?:database|schema|procedure|user|trigger|function|event|cursor)\b/.test(lower)
    || /\b(?:database|schema|procedure|user|trigger|function|event|cursor)\s+'[^']*'\s+doesn't exist/.test(lower)
    || /\b(?:database|schema|procedure|trigger|function|event|cursor)\s+doesn't exist/.test(lower)
  ) {
    return {
      code: 'QC_OBJECT_NOT_FOUND',
      category: 'unknown',
      title: 'Object not found',
      message: contextual(msg, 'The named database object does not exist.'),
      hint: 'Check the object name and the selected database.',
      recoverable: true,
    };
  }

  if (lower.includes('no such table') || lower.includes('unknown table') || (lower.includes("doesn't exist") && /\btable\b/.test(lower))) {
    return {
      code: 'QC_TABLE_NOT_FOUND',
      category: 'table-not-found',
      title: 'Table not found',
      message: contextual(msg, 'The query references a table that does not exist in the current schema.'),
      hint: 'Check table names or run SHOW TABLES first.',
      recoverable: true,
    };
  }

  if (lower.includes('ambiguous column')) {
    return {
      code: 'QC_AMBIGUOUS_COLUMN',
      category: 'column-not-found',
      title: 'Ambiguous column',
      message: contextual(msg, 'A column name matches more than one table.'),
      hint: 'Qualify the column with its table name.',
      recoverable: true,
    };
  }

  if (lower.includes('no such column') || lower.includes('unknown column')) {
    return {
      code: 'QC_COLUMN_NOT_FOUND',
      category: 'column-not-found',
      title: 'Column not found',
      message: contextual(msg, 'A referenced column could not be resolved.'),
      hint: 'Verify column names and aliases in SELECT, WHERE, JOIN, and ORDER BY.',
      recoverable: true,
    };
  }

  if (/has \d+ columns but \d+ values/.test(lower)) {
    return {
      code: 'QC_COLUMN_COUNT',
      category: 'syntax',
      title: 'Column count mismatch',
      message: contextual(msg, 'The INSERT column count does not match the value count.'),
      hint: 'List the same number of columns and values.',
      recoverable: true,
    };
  }

  if (lower.includes('not updatable')) {
    return {
      code: 'QC_NOT_UPDATABLE',
      category: 'unsupported',
      title: 'View is not updatable',
      message: contextual(msg, 'The target view cannot be updated.'),
      hint: 'Update the underlying base table, or use a simple single-table view.',
      recoverable: true,
    };
  }

  if (lower.includes('misuse of aggregate')) {
    return {
      code: 'QC_MISUSE_OF_AGGREGATE',
      category: 'syntax',
      title: 'Misuse of aggregate',
      message: contextual(msg, 'An aggregate function is used in an invalid place.'),
      hint: 'Move the aggregate into a SELECT list or add the right GROUP BY columns.',
      recoverable: true,
    };
  }

  if (lower.includes('already exists')) {
    return {
      code: 'QC_OBJECT_EXISTS',
      category: 'constraint',
      title: 'Object already exists',
      message: contextual(msg, 'An object with that name already exists.'),
      hint: 'Choose a different name or drop the existing object first.',
      recoverable: true,
    };
  }

  if (lower.includes('no such function')) {
    if (
      lower.includes('var_pop') ||
      lower.includes('variance') ||
      lower.includes('var_samp') ||
      lower.includes('stddev') ||
      lower.includes('std(')
    ) {
      return {
        code: 'QC_UNSUPPORTED_AGGREGATE',
        category: 'unsupported',
        title: 'Aggregate function compatibility issue',
        message: 'This statistical aggregate is not directly available in the SQLite backend.',
        hint: 'Use VAR_POP/VAR_SAMP/STDDEV forms supported by QueryCraft compatibility rewrites.',
        recoverable: true,
      };
    }

    return {
      code: 'QC_FUNCTION_NOT_FOUND',
      category: 'unsupported',
      title: 'Function not available',
      message: 'The query references a SQL function that is not available in this engine.',
      hint: 'Use a function this MySQL sandbox supports, or simplify the expression.',
      recoverable: true,
    };
  }

  const alterStatement = /^\s*ALTER\s+TABLE\b/i.test(statement);
  if (
    alterStatement && (
      lower.includes('near "modify"') ||
      lower.includes("near 'modify'") ||
      lower.includes('alter table ... modify') ||
      (lower.includes('does not support alter table') && lower.includes('modify'))
    )
  ) {
    return {
      code: 'QC_UNSUPPORTED_ALTER_MODIFY',
      category: 'unsupported',
      title: 'ALTER TABLE MODIFY is not supported',
      message: 'SQLite does not support ALTER TABLE ... MODIFY.',
      hint: 'Recreate the table with the target column definition, copy data, then rename.',
      recoverable: true,
    };
  }

  if (
    lower.includes('syntax error') ||
    lower.includes('error in your sql syntax') ||
    lower.includes('parse error') ||
    lower.includes('incomplete input')
  ) {
    // Messages QueryCraft writes itself are already specific; SQLite's own parser text is not.
    const ownMessage = /^(?:You have an error in your SQL syntax|SQL syntax error)/i.test(msg);
    return {
      code: 'QC_SYNTAX_ERROR',
      category: 'syntax',
      title: 'SQL syntax error',
      message: ownMessage ? msg : 'The query has invalid SQL syntax for the current parser.',
      hint: 'Check commas, quotes, parentheses, and clause order.',
      recoverable: true,
    };
  }

  if (
    lower.includes('constraint failed') ||
    lower.includes('foreign key') ||
    lower.includes('unique constraint') ||
    lower.includes('not null')
  ) {
    return {
      code: 'QC_CONSTRAINT_ERROR',
      category: 'constraint',
      title: 'Constraint violation',
      message: 'The operation violates schema constraints.',
      hint: 'Review primary key, unique, foreign key, and not-null constraints.',
      recoverable: true,
    };
  }

  if (
    lower.includes('datatype mismatch') ||
    lower.includes('type mismatch') ||
    lower.includes('cannot cast')
  ) {
    return {
      code: 'QC_TYPE_ERROR',
      category: 'type',
      title: 'Type mismatch',
      message: 'One or more values are incompatible with the target column type.',
      hint: 'Cast values explicitly or adjust column types.',
      recoverable: true,
    };
  }

  if (
    lower.includes('cannot start a transaction') ||
    lower.includes('no transaction is active') ||
    lower.includes('database is locked') ||
    lower.includes('table is locked')
  ) {
    return {
      code: 'QC_TRANSACTION_ERROR',
      category: 'transaction',
      title: 'Transaction error',
      message: 'The transaction command is invalid for the current transaction state.',
      hint: 'Check BEGIN, COMMIT, and ROLLBACK order.',
      recoverable: true,
    };
  }

  if (lower.includes('not supported') || lower.includes('unsupported')) {
    return {
      code: 'QC_UNSUPPORTED_FEATURE',
      category: 'unsupported',
      title: 'Feature not supported',
      message: 'This SQL construct is not supported in the current execution engine.',
        hint: 'This MySQL construct is not available in the sandbox. Rewrite it with supported syntax.',
      recoverable: true,
    };
  }

  return {
    code: 'QC_SQL_EXECUTION_ERROR',
    category: 'unknown',
    title: 'SQL execution failed',
    message: 'The query could not be executed.',
    hint: 'Review query syntax and referenced schema objects.',
    recoverable: true,
  };
}
