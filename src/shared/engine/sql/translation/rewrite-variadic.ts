import { splitTopLevelComma } from '../lexer/sql-primitives';
import { rewriteFunctionCalls } from './rewrite-utils';

/**
 * `GREATEST`/`LEAST` -> SQLite's multi-argument `max`/`min` (both already return NULL when any
 * argument is NULL, like MySQL). `FIELD` and `ELT` become CASE expressions.
 */
export function rewriteVariadicFunctions(sql: string): string {
  return rewriteFunctionCalls(sql, ['GREATEST', 'LEAST', 'FIELD', 'ELT'], (fnName, argument) => {
    const args = splitTopLevelComma(argument);
    const original = `${fnName}(${argument})`;
    if (args.length < 2) return original;
    if (fnName === 'GREATEST') return `max(${args.join(', ')})`;
    if (fnName === 'LEAST') return `min(${args.join(', ')})`;
    const [head, ...rest] = args;
    if (fnName === 'FIELD') {
      const branches = rest.map((candidate, i) => `WHEN (${head}) = (${candidate}) THEN ${i + 1}`).join(' ');
      return `(CASE WHEN (${head}) IS NULL THEN 0 ${branches} ELSE 0 END)`;
    }
    const branches = rest.map((candidate, i) => `WHEN ${i + 1} THEN (${candidate})`).join(' ');
    return `(CASE CAST((${head}) AS INTEGER) ${branches} ELSE NULL END)`;
  });
}
