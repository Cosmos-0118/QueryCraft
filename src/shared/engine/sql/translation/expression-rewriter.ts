import {
  consumeQuoted,
  isMySqlLineCommentStart,
  consumeLineComment,
  consumeBlockComment,
  splitTopLevelComma,
  transformSqlCodeSegments,
} from '../lexer/sql-primitives';
import { rewriteCasts } from './rewrite-cast';
import { castIntegerResults, rewriteConcatWsOperands } from './rewrite-integer-results';
import { rewriteIntervals } from './rewrite-intervals';
import { rewriteIsUnknown, rewriteSoundsLike, rewriteXor } from './rewrite-logical';
import { rewriteSqlStandardFunctions } from './rewrite-sql-standard';
import { readOperandBack, readOperandForward, rewriteFunctionCalls } from './rewrite-utils';
import { rewriteVariadicFunctions } from './rewrite-variadic';

function skipNonCode(sql: string, index: number): number {
  const ch = sql[index];
  if (ch === "'" || ch === '"') return consumeQuoted(sql, index, ch);
  if (isMySqlLineCommentStart(sql, index)) return consumeLineComment(sql, index + (ch === '#' ? 1 : 2));
  if (ch === '/' && sql[index + 1] === '*') return consumeBlockComment(sql, index);
  return index;
}

function applyConcat(sql: string): string {
  let rewritten = sql;
  while (true) {
    const next = rewriteFunctionCalls(rewritten, ['CONCAT'], (_fn, argument) => {
      const parts = splitTopLevelComma(argument)
        .map((part) => castIntegerResults(part.trim()))
        .filter((part) => part.length > 0);
      if (parts.length === 0) return "''";
      if (parts.length === 1) return `(${parts[0]})`;
      return `(${parts.map((part) => `(${part})`).join(' || ')})`;
    });
    if (next === rewritten) return next;
    rewritten = next;
  }
}

function clauseAtDepthZero(sql: string, keyword: RegExp): number {
  let depth = 0;
  for (let i = 0; i < sql.length; i += 1) {
    const skipped = skipNonCode(sql, i);
    if (skipped !== i) {
      i = skipped - 1;
      continue;
    }
    const ch = sql[i];
    if (ch === '`') {
      i = consumeQuoted(sql, i, '`') - 1;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && keyword.test(sql.slice(i))) return i;
  }
  return -1;
}

function rewriteGroupConcat(argument: string): string {
  let rest = argument.trim();
  let distinct = false;
  const distinctMatch = /^DISTINCT\b\s*/i.exec(rest);
  if (distinctMatch) {
    distinct = true;
    rest = rest.slice(distinctMatch[0].length);
  }
  const orderAt = clauseAtDepthZero(rest, /^ORDER\s+BY\b/i);
  const sepAt = clauseAtDepthZero(rest, /^SEPARATOR\b/i);
  const cuts = [orderAt, sepAt].filter((index) => index >= 0);
  const exprEnd = cuts.length > 0 ? Math.min(...cuts) : rest.length;
  const rawExpr = rest.slice(0, exprEnd).trim();
  let orderBy = '';
  if (orderAt >= 0) {
    const orderEnd = sepAt > orderAt ? sepAt : rest.length;
    orderBy = rest.slice(orderAt, orderEnd).trim();
  }
  let separator: string | null = null;
  if (sepAt >= 0) {
    const sepEnd = orderAt > sepAt ? orderAt : rest.length;
    separator = rest.slice(sepAt, sepEnd).replace(/^SEPARATOR\s+/i, '').trim() || null;
  }
  if (!rawExpr) return separator ? `group_concat('', ${separator})` : `group_concat('')`;
  const orderSuffix = orderBy ? ` ${orderBy}` : '';
  const expr = castIntegerResults(rawExpr);
  if (distinct) {
    const comma = separator === null || /^(['"])\s*,\s*\1$/.test(separator);
    if (comma) return `group_concat(DISTINCT ${expr}${orderSuffix})`;
    return `replace(group_concat(DISTINCT ${expr}${orderSuffix}), ',', ${separator})`;
  }
  if (separator) return `group_concat(${expr}, ${separator}${orderSuffix})`;
  return `group_concat(${expr}${orderSuffix})`;
}

function applyAggregates(sql: string): { sql: string; columnRenames: Record<string, string> } {
  const columnRenames: Record<string, string> = {};
  const rewritten = rewriteFunctionCalls(
    sql,
    ['VAR_POP', 'VARIANCE', 'VAR_SAMP', 'STDDEV', 'STD', 'STDDEV_POP', 'STDDEV_SAMP'],
    (fnName, argument) => {
      const arg = argument || 'NULL';
      const variancePop = `(AVG((${arg}) * (${arg})) - AVG(${arg}) * AVG(${arg}))`;
      const varianceSamp = `CASE WHEN COUNT(${arg}) > 1 THEN ${variancePop} * COUNT(${arg}) / (COUNT(${arg}) - 1) ELSE NULL END`;
      let expanded: string;
      switch (fnName) {
        case 'VAR_POP':
        case 'VARIANCE':
          expanded = variancePop;
          break;
        case 'VAR_SAMP':
          expanded = varianceSamp;
          break;
        case 'STD':
        case 'STDDEV':
        case 'STDDEV_POP':
          expanded = `SQRT(${variancePop})`;
          break;
        case 'STDDEV_SAMP':
          expanded = `SQRT(${varianceSamp})`;
          break;
        default:
          return `${fnName}(${arg})`;
      }
      columnRenames[expanded] = `${fnName}(${arg})`;
      return expanded;
    },
  );
  return { sql: rewritten, columnRenames };
}

function rewriteModDiv(segment: string): string {
  let out = '';
  let i = 0;
  while (i < segment.length) {
    const match = /\b(MOD|DIV)\b/i.exec(segment.slice(i));
    if (!match) {
      out += segment.slice(i);
      break;
    }
    const at = i + match.index;
    const prev = at > 0 ? segment[at - 1] : '';
    const after = at + match[1].length;
    const next = segment[after] ?? '';
    const left = /\s/.test(prev) ? readOperandBack(segment, at) : null;
    const right = /\s/.test(next) ? readOperandForward(segment, after) : null;
    if (!left || !right) {
      out += segment.slice(i, after);
      i = after;
      continue;
    }
    out += segment.slice(i, left.start);
    out += match[1].toUpperCase() === 'MOD'
      ? `${left.text} % ${right.text}`
      : `CAST((${left.text}) / (${right.text}) AS INTEGER)`;
    i = right.end;
  }
  return out;
}

function rewriteOperatorSegment(segment: string): string {
  let next = segment;
  next = next.replace(/<=>/g, ' IS ');
  next = next.replace(/&&/g, ' AND ');
  next = next.replace(/\|\|/g, ' OR ');
  next = next.replace(/\bLIMIT\s+(\d+)\s*,\s*(\d+)/gi, 'LIMIT $2 OFFSET $1');
  next = next.replace(/\bSTRAIGHT_JOIN\b/gi, 'JOIN');
  next = next.replace(/\bSQL_CALC_FOUND_ROWS\b/gi, '');
  next = next.replace(/\bSQL_NO_CACHE\b/gi, '');
  next = next.replace(/\bSQL_SMALL_RESULT\b/gi, '');
  next = next.replace(/\bSQL_BIG_RESULT\b/gi, '');
  next = next.replace(/\bSQL_BUFFER_RESULT\b/gi, '');
  next = next.replace(/\s+FOR\s+UPDATE\b/gi, '');
  next = next.replace(/\s+LOCK\s+IN\s+SHARE\s+MODE\b/gi, '');
  next = next.replace(/\bINSERT\s+(?:LOW_PRIORITY\s+|DELAYED\s+|HIGH_PRIORITY\s+)?IGNORE\b/gi, 'INSERT OR IGNORE');
  next = next.replace(/\bREPLACE\s+INTO\b/gi, 'INSERT OR REPLACE INTO');
  return rewriteModDiv(next);
}

const EXTRACT_UNITS = new Set(['YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'WEEK', 'QUARTER']);

/** SQLite treats `expr ISNULL` as a postfix operator, so `ISNULL(x)` must become `((x) IS NULL)`. */
function applyIsNull(sql: string): string {
  return rewriteFunctionCalls(sql, ['ISNULL'], (_fn, argument) => `((${argument || 'NULL'}) IS NULL)`);
}

/** MySQL `EXTRACT(unit FROM expr)` -> registered `unit(expr)` date function. */
function applyExtract(sql: string): string {
  return rewriteFunctionCalls(sql, ['EXTRACT'], (fnName, argument) => {
    const match = /^([A-Za-z_]+)\s+FROM\s+([\s\S]+)$/i.exec(argument);
    const unit = match?.[1].toUpperCase();
    if (!match || !unit || !EXTRACT_UNITS.has(unit)) return `${fnName}(${argument})`;
    return `${unit}(${match[2].trim()})`;
  });
}

export function rewriteExpressions(sql: string): { sql: string; columnRenames?: Record<string, string> } {
  let rewritten = transformSqlCodeSegments(sql, rewriteOperatorSegment, { opaqueBackticks: false });
  rewritten = rewriteIsUnknown(rewritten);
  rewritten = rewriteSoundsLike(rewritten);
  rewritten = rewriteXor(rewritten);
  rewritten = applyConcat(rewritten);
  rewritten = applyIsNull(rewritten);
  rewritten = applyExtract(rewritten);
  rewritten = rewriteFunctionCalls(rewritten, ['GROUP_CONCAT'], (_fn, argument) => rewriteGroupConcat(argument));
  rewritten = rewriteConcatWsOperands(rewritten);
  rewritten = rewriteSqlStandardFunctions(rewritten);
  rewritten = rewriteVariadicFunctions(rewritten);
  rewritten = rewriteIntervals(rewritten);
  const aggregates = applyAggregates(rewritten);
  const columnRenames = { ...aggregates.columnRenames };
  const sqlOut = rewriteCasts(aggregates.sql, columnRenames);
  return {
    sql: sqlOut,
    columnRenames: Object.keys(columnRenames).length > 0 ? columnRenames : undefined,
  };
}
