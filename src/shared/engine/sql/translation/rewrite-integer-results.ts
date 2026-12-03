import { splitTopLevelComma } from '../lexer/sql-primitives';
import { rewriteFunctionCalls } from './rewrite-utils';

/**
 * sql.js hands every JavaScript number back to SQLite as a REAL, so `CONCAT('Y', YEAR(d))` would
 * produce 'Y2024.0'. Functions that return whole numbers are wrapped in an integer CAST wherever
 * their value is turned into text.
 */
const INTEGER_FUNCTIONS = [
  'YEAR', 'MONTH', 'DAY', 'DAYOFMONTH', 'HOUR', 'MINUTE', 'SECOND', 'QUARTER', 'WEEK', 'DAYOFWEEK',
  'DAYOFYEAR', 'WEEKDAY', 'DATEDIFF', 'TIMESTAMPDIFF', 'TO_DAYS', 'TIME_TO_SEC', 'UNIX_TIMESTAMP',
  'CHAR_LENGTH', 'CHARACTER_LENGTH', 'BIT_LENGTH', 'LOCATE', 'FIND_IN_SET', 'STRCMP', 'ASCII', 'ORD',
  'CRC32', 'INET_ATON', 'ROW_COUNT', 'JSON_LENGTH', 'JSON_CONTAINS', 'JSON_CONTAINS_PATH',
];

export function castIntegerResults(expression: string): string {
  return rewriteFunctionCalls(expression, INTEGER_FUNCTIONS, (fnName, argument) => `CAST(${fnName}(${argument}) AS INTEGER)`);
}

/** `CONCAT_WS(sep, a, b)` keeps SQLite's native NULL skipping; only its operands are normalised. */
export function rewriteConcatWsOperands(sql: string): string {
  return rewriteFunctionCalls(sql, ['CONCAT_WS'], (fnName, argument) => {
    const parts = splitTopLevelComma(argument);
    return `${fnName}(${parts.map((part) => castIntegerResults(part)).join(', ')})`;
  });
}
