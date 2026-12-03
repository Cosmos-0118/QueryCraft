import { splitTopLevelComma } from '../lexer/sql-primitives';
import { findTopLevel, maskCode, readOperandBack, readOperandForward, rewriteFunctionCalls } from './rewrite-utils';

const UNIT_WORDS = [
  'MICROSECOND', 'SECOND', 'MINUTE', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR',
  'YEAR_MONTH', 'DAY_HOUR', 'DAY_MINUTE', 'DAY_SECOND', 'HOUR_MINUTE', 'HOUR_SECOND', 'MINUTE_SECOND',
].join('|');
const UNIT_PATTERN = new RegExp(`\\b(?:${UNIT_WORDS})\\b`, 'i');
const INTERVAL_TAIL = new RegExp(`^INTERVAL\\s+([\\s\\S]+?)\\s+(${UNIT_WORDS})$`, 'i');

function dateCall(sign: '+' | '-', base: string, amount: string, unit: string): string {
  const fn = sign === '+' ? '__qc_date_add' : '__qc_date_sub';
  return `${fn}(${base}, (${amount}), '${unit.toUpperCase()}')`;
}

function intervalFunction(fnName: string, argument: string): string {
  const parts = splitTopLevelComma(argument);
  const original = `${fnName}(${argument})`;
  if (fnName === 'TIMESTAMPADD') {
    if (parts.length !== 3 || !/^[A-Za-z_]+$/.test(parts[0])) return original;
    return dateCall('+', parts[2], parts[1], parts[0]);
  }
  if (fnName === 'TIMESTAMPDIFF') {
    if (parts.length !== 3 || !/^[A-Za-z_]+$/.test(parts[0])) return original;
    return `__qc_timestampdiff('${parts[0].toUpperCase()}', ${parts[1]}, ${parts[2]})`;
  }
  if (parts.length < 2) return original;
  const sign = fnName === 'DATE_ADD' || fnName === 'ADDDATE' ? '+' : '-';
  const interval = parts.slice(1).join(', ').trim();
  const match = INTERVAL_TAIL.exec(interval);
  if (match) return dateCall(sign, parts[0], match[1], match[2]);
  // ADDDATE(date, days) / SUBDATE(date, days)
  if ((fnName === 'ADDDATE' || fnName === 'SUBDATE') && parts.length === 2) return dateCall(sign, parts[0], parts[1], 'DAY');
  return original;
}

/** `<expr> +/- INTERVAL <amount> <unit>` outside function-call form. */
function rewriteOneStandaloneInterval(sql: string): string | null {
  const masked = maskCode(sql);
  const pattern = /\bINTERVAL\b/gi;
  let hit: RegExpExecArray | null;
  while ((hit = pattern.exec(masked)) !== null) {
    const before = masked.slice(0, hit.index).trimEnd();
    const sign = before.slice(-1);
    if (sign !== '+' && sign !== '-') continue;
    const left = readOperandBack(sql, before.length - 1);
    const amountStart = hit.index + hit[0].length;
    const first = readOperandForward(sql, amountStart);
    if (!left || !first) continue;
    const unitAt = findTopLevel(masked.slice(first.end), UNIT_PATTERN, 0);
    if (!unitAt) continue;
    const unitStart = first.end + unitAt.index;
    const amount = sql.slice(amountStart, unitStart).trim();
    const unit = sql.slice(unitStart, unitStart + unitAt.length);
    const replacement = dateCall(sign, left.text, amount, unit);
    return sql.slice(0, left.start) + replacement + sql.slice(unitStart + unitAt.length);
  }
  return null;
}

export function rewriteIntervals(sql: string): string {
  let rewritten = rewriteFunctionCalls(
    sql,
    ['DATE_ADD', 'DATE_SUB', 'ADDDATE', 'SUBDATE', 'TIMESTAMPADD', 'TIMESTAMPDIFF'],
    intervalFunction,
  );
  for (let guard = 0; guard < 100; guard += 1) {
    const next = rewriteOneStandaloneInterval(rewritten);
    if (next === null) break;
    rewritten = next;
  }
  return rewritten;
}
