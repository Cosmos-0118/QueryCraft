import type { SqlErrorCategory } from '@/types/sql-error';

export interface ConstraintClassification {
  code: string;
  category: SqlErrorCategory;
  title: string;
  message: string;
  hint?: string;
  recoverable: boolean;
}

const IDENT = '"?([A-Za-z_][\\w$ ]*?)"?';

function constraint(code: string, title: string, message: string, hint: string): ConstraintClassification {
  return { code, category: 'constraint', title, message, hint, recoverable: true };
}

function parseSetMembers(raw: string): string {
  try {
    return (JSON.parse(raw.replace(/''/g, "'")) as string[]).join(', ');
  } catch {
    return raw;
  }
}

/**
 * Friendly messages for CHECK constraints that QueryCraft generates to enforce MySQL column
 * rules (VARCHAR/CHAR length, ENUM, SET, UNSIGNED). The internal helper names stay hidden.
 */
function classifyGeneratedCheck(expression: string): ConstraintClassification | null {
  const length = new RegExp(`length\\(CAST\\(${IDENT} AS TEXT\\)\\) <= (\\d+)`, 'i').exec(expression);
  if (length) {
    return constraint(
      'QC_DATA_TOO_LONG',
      'Data too long',
      `Data too long for column '${length[1]}': the value is longer than the declared length of ${length[2]} characters.`,
      'Shorten the value or widen the column with ALTER TABLE ... MODIFY.',
    );
  }
  const set = new RegExp(`__qc_valid_set\\(${IDENT}, '((?:[^']|'')*)'\\)`, 'i').exec(expression);
  if (set) {
    return constraint(
      'QC_INVALID_SET_VALUE',
      'Invalid SET value',
      `Data truncated for column '${set[1]}': the value is not a valid combination of the SET members (${parseSetMembers(set[2])}).`,
      'Use a comma-separated list of the declared SET members, or an empty string.',
    );
  }
  const members = new RegExp(`${IDENT} IS NULL OR ${IDENT} IN \\((.*)\\)\\s*$`, 'i').exec(expression);
  if (members) {
    return constraint(
      'QC_INVALID_ENUM_VALUE',
      'Invalid ENUM value',
      `Data truncated for column '${members[1]}': the value is not one of the ENUM members (${members[3]}).`,
      'Insert one of the declared ENUM values.',
    );
  }
  const unsigned = new RegExp(`${IDENT} IS NULL OR ${IDENT} >= 0$`, 'i').exec(expression);
  if (unsigned) {
    return constraint(
      'QC_OUT_OF_RANGE',
      'Value out of range',
      `Out of range value for column '${unsigned[1]}': UNSIGNED columns cannot store negative values.`,
      'Use a non-negative value or declare the column without UNSIGNED.',
    );
  }
  return null;
}

/** Remove one pair of parentheses that wraps the whole text, e.g. `(a > 0)` -> `a > 0`. */
function unwrapParens(text: string): string {
  if (!text.startsWith('(') || !text.endsWith(')')) return text;
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')') depth -= 1;
    if (depth === 0 && i < text.length - 1) return text;
  }
  return text.slice(1, -1);
}

/** Classify SQLite's `CHECK constraint failed: ...` messages; null when `message` is something else. */
export function classifyCheckFailure(message: string): ConstraintClassification | null {
  const match = /CHECK constraint failed:\s*([\s\S]+)$/i.exec(message);
  if (!match) return null;
  const raw = match[1].trim();
  const expression = unwrapParens(raw);
  const generated = classifyGeneratedCheck(expression);
  if (generated) return generated;
  if (/^[A-Za-z_][\w$]*$/.test(expression)) {
    return constraint(
      'QC_CHECK_VIOLATION',
      'Check constraint violated',
      `Check constraint '${expression}' is violated.`,
      'Insert a value that satisfies the CHECK condition.',
    );
  }
  return constraint(
    'QC_CHECK_VIOLATION',
    'Check constraint violated',
    `Check constraint is violated: ${expression}`,
    'Insert a value that satisfies the CHECK condition.',
  );
}

/** SQLite's UNIQUE / NOT NULL / FOREIGN KEY failures, phrased the way MySQL reports them. */
export function classifyIntegrityFailure(message: string): ConstraintClassification | null {
  const unique = /UNIQUE constraint failed:\s*(.+)$/i.exec(message);
  if (unique) {
    return constraint(
      'QC_DUPLICATE_ENTRY',
      'Duplicate entry',
      `Duplicate entry for key '${unique[1].trim()}': the value violates a UNIQUE or PRIMARY KEY constraint.`,
      'Use a different value, or update the existing row instead.',
    );
  }
  const notNull = /NOT NULL constraint failed:\s*(?:[\w$]+\.)?([\w$]+)/i.exec(message);
  if (notNull) {
    return constraint(
      'QC_COLUMN_NOT_NULL',
      'Column cannot be null',
      `Column '${notNull[1]}' cannot be null.`,
      'Provide a value for the column or give it a DEFAULT.',
    );
  }
  if (/FOREIGN KEY constraint failed/i.test(message)) {
    return constraint(
      'QC_FOREIGN_KEY',
      'Foreign key constraint fails',
      'Cannot add, update or delete a row: a foreign key constraint fails.',
      'Make sure the referenced parent row exists, and remove or update child rows before deleting a parent.',
    );
  }
  return null;
}

const CONSTRAINT_PREFIXES =
  /^(?:Data too long for column|Data truncated for column|Out of range value for column|Check constraint (?:'[^']*' )?is violated|Multiple primary key defined|Duplicate key name|Duplicate entry|Column '[^']*' cannot be null|Cannot add, update or delete a row)/i;
const DEFINITION_PATTERNS =
  /^(?:Invalid length|Column length too big|Too many strings|Illegal SET value)|requires (?:a length|at least one quoted value)|members must be quoted/i;
const KEY_PATTERNS = /^(?:Can't (?:DROP|rename)|Key '[^']*' doesn't exist|Key column '[^']*' doesn't exist|Cannot drop all columns)/i;

/**
 * Messages QueryCraft raises itself (ALTER TABLE / DDL rewriting) are already worded like MySQL.
 * They are re-classified when a failed step is reported again, so they must stay recognisable.
 */
export function classifyOwnMessage(message: string): ConstraintClassification | null {
  if (CONSTRAINT_PREFIXES.test(message)) {
    return constraint('QC_CONSTRAINT_ERROR', 'Constraint violation', message, 'Review the column definitions and constraints involved.');
  }
  if (DEFINITION_PATTERNS.test(message)) {
    return {
      code: 'QC_INVALID_COLUMN_DEFINITION',
      category: 'syntax',
      title: 'Invalid column definition',
      message,
      hint: 'Check the column type arguments, for example VARCHAR(255) or ENUM(\'a\', \'b\').',
      recoverable: true,
    };
  }
  if (KEY_PATTERNS.test(message)) {
    return {
      code: 'QC_INVALID_KEY_OPERATION',
      category: 'unknown',
      title: 'Invalid key or constraint operation',
      message,
      hint: 'Use SHOW CREATE TABLE or SHOW INDEX to see the existing keys and constraints.',
      recoverable: true,
    };
  }
  return null;
}

/** Errors raised by QueryCraft's own SQL functions carry readable messages worth showing as-is. */
export function classifyFunctionError(message: string): ConstraintClassification | null {
  if (/^(?:DATE_FORMAT|STR_TO_DATE|TIMESTAMPDIFF) (?:does not support|requires)/i.test(message)
    || /^Interval unit .* is not supported/i.test(message)) {
    return {
      code: 'QC_UNSUPPORTED_FUNCTION_ARGUMENT',
      category: 'unsupported',
      title: 'Unsupported function argument',
      message,
      hint: 'Use a specifier or unit this MySQL sandbox supports.',
      recoverable: true,
    };
  }
  if (/^(?:Invalid JSON|The oneOrAll argument)/i.test(message)) {
    return {
      code: 'QC_INVALID_JSON',
      category: 'type',
      title: 'Invalid JSON argument',
      message,
      hint: 'Pass valid JSON text and a path such as $.key or $[0].',
      recoverable: true,
    };
  }
  return null;
}
