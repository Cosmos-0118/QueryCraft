import { consumeQuoted, quoteSqlLiteral, quoteSqliteIdentifier, splitTopLevelComma } from '../lexer/sql-primitives';
import { MySqlTranslationError } from './translation-error';

export interface ColumnTypeInfo {
  /** Upper-cased base type (`VARCHAR`, `ENUM`, `DOUBLE PRECISION`, ...). */
  typeName: string;
  /** Raw text between the type's parentheses, or null when absent. */
  args: string | null;
  unsigned: boolean;
}

const LENGTH_TYPES = new Set(['VARCHAR', 'CHAR', 'NVARCHAR', 'NCHAR']);
const NUMERIC_TYPES = new Set([
  'TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'INTEGER', 'BIGINT',
  'DECIMAL', 'NUMERIC', 'FLOAT', 'DOUBLE', 'DOUBLE PRECISION', 'REAL',
]);
const MAX_VARCHAR = 65535;
const MAX_CHAR = 255;
const MAX_SET_MEMBERS = 64;

const BACKSLASH_ESCAPES: Record<string, string> = {
  n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', Z: '\x1a', '\\': '\\', "'": "'", '"': '"',
};

/** Decode a single- or double-quoted MySQL string literal (doubled quotes and backslash escapes). */
export function decodeMySqlString(raw: string): string | null {
  const text = raw.trim();
  const quote = text[0];
  if ((quote !== "'" && quote !== '"') || text.length < 2 || consumeQuoted(text, 0, quote) !== text.length) return null;
  let out = '';
  for (let i = 1; i < text.length - 1; i += 1) {
    const ch = text[i];
    if (ch === quote && text[i + 1] === quote) {
      out += quote;
      i += 1;
    } else if (ch === '\\' && i + 1 < text.length - 1) {
      const next = text[i + 1];
      out += BACKSLASH_ESCAPES[next] ?? `\\${next}`;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseLength(typeName: string, args: string | null): number | null {
  if (args === null) {
    if (typeName === 'CHAR' || typeName === 'NCHAR') return 1;
    throw new MySqlTranslationError(`SQL syntax error: ${typeName} requires a length, e.g. ${typeName}(255).`);
  }
  if (!/^\s*\d+\s*$/.test(args)) {
    throw new MySqlTranslationError(`Invalid length '${args.trim()}' for ${typeName}: use a non-negative integer.`);
  }
  const length = Number(args);
  const isChar = typeName === 'CHAR' || typeName === 'NCHAR';
  if (isChar && length > MAX_CHAR) throw new MySqlTranslationError(`Column length too big for ${typeName}(${length}); max is ${MAX_CHAR}.`);
  if (length > MAX_VARCHAR) throw new MySqlTranslationError(`Column length too big for ${typeName}(${length}); max is ${MAX_VARCHAR}.`);
  return length;
}

function parseMembers(typeName: string, args: string | null): string[] {
  const members = splitTopLevelComma(args ?? '').map((part) => decodeMySqlString(part));
  if (members.length === 0) throw new MySqlTranslationError(`${typeName} requires at least one quoted value.`);
  if (members.some((member) => member === null)) {
    throw new MySqlTranslationError(`${typeName} members must be quoted string literals.`);
  }
  const values = members as string[];
  if (typeName === 'SET' && values.length > MAX_SET_MEMBERS) {
    throw new MySqlTranslationError(`Too many strings for column SET (max ${MAX_SET_MEMBERS}).`);
  }
  if (typeName === 'SET' && values.some((member) => member.includes(','))) {
    throw new MySqlTranslationError("Illegal SET value: members cannot contain a comma.");
  }
  return values;
}

/**
 * SQLite names an unnamed CHECK after its source text, but dequotes the text when it starts with a quote
 * character ("col" IS NULL ... is reported as just `col`). The extra parentheses keep the full expression.
 */
function check(expression: string): string {
  return `CHECK ((${expression}))`;
}

/**
 * Inline `CHECK (...)` constraints that make SQLite enforce MySQL strict-mode
 * rules for VARCHAR/CHAR length, ENUM, SET and UNSIGNED columns.
 */
export function buildColumnChecks(info: ColumnTypeInfo, columnName: string): string[] {
  const col = quoteSqliteIdentifier(columnName);
  const checks: string[] = [];
  if (LENGTH_TYPES.has(info.typeName)) {
    const length = parseLength(info.typeName, info.args);
    checks.push(check(`${col} IS NULL OR length(CAST(${col} AS TEXT)) <= ${length}`));
  } else if (info.typeName === 'ENUM') {
    const list = parseMembers('ENUM', info.args).map(quoteSqlLiteral).join(', ');
    checks.push(check(`${col} IS NULL OR ${col} IN (${list})`));
  } else if (info.typeName === 'SET') {
    const allowed = quoteSqlLiteral(JSON.stringify(parseMembers('SET', info.args)));
    checks.push(check(`${col} IS NULL OR __qc_valid_set(${col}, ${allowed})`));
  }
  if (info.unsigned && NUMERIC_TYPES.has(info.typeName)) {
    checks.push(check(`${col} IS NULL OR ${col} >= 0`));
  }
  return checks;
}
