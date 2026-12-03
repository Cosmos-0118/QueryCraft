import {
  consumeBlockComment,
  consumeLineComment,
  consumeQuoted,
  findMatchingParen,
  isInsideStringOrComment,
  isMySqlLineCommentStart,
  splitTopLevelComma,
} from '../lexer/sql-primitives';

type Quantifier = 'ANY' | 'ALL';

interface AggregateStrategy {
  kind: 'aggregate';
  fn: string;
  op: string;
}

interface InStrategy {
  kind: 'in';
  negated: boolean;
}

interface TwoSidedStrategy {
  kind: 'two-sided';
  op: string;
  joiner: 'AND' | 'OR';
}

type Strategy = AggregateStrategy | InStrategy | TwoSidedStrategy;

function resolveStrategy(op: string, quantifier: Quantifier): Strategy {
  if (quantifier === 'ANY') {
    switch (op) {
      case '>': return { kind: 'aggregate', fn: 'MIN', op: '>' };
      case '>=': return { kind: 'aggregate', fn: 'MIN', op: '>=' };
      case '<': return { kind: 'aggregate', fn: 'MAX', op: '<' };
      case '<=': return { kind: 'aggregate', fn: 'MAX', op: '<=' };
      case '=': return { kind: 'in', negated: false };
      case '!=':
      case '<>': return { kind: 'two-sided', op: '<>', joiner: 'OR' };
      default: return { kind: 'aggregate', fn: 'MIN', op };
    }
  }
  switch (op) {
    case '>': return { kind: 'aggregate', fn: 'MAX', op: '>' };
    case '>=': return { kind: 'aggregate', fn: 'MAX', op: '>=' };
    case '<': return { kind: 'aggregate', fn: 'MIN', op: '<' };
    case '<=': return { kind: 'aggregate', fn: 'MIN', op: '<=' };
    case '=': return { kind: 'two-sided', op: '=', joiner: 'AND' };
    case '!=':
    case '<>': return { kind: 'in', negated: true };
    default: return { kind: 'aggregate', fn: 'MAX', op };
  }
}

function splitSelectList(subquery: string): { expr: string; fromRest: string } | null {
  const header = /^\s*SELECT\s+/i.exec(subquery);
  if (!header) return null;
  let depth = 0;
  for (let i = header[0].length; i < subquery.length; i += 1) {
    const ch = subquery[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = consumeQuoted(subquery, i, ch) - 1;
      continue;
    }
    if (isMySqlLineCommentStart(subquery, i)) {
      i = consumeLineComment(subquery, i + (ch === '#' ? 1 : 2)) - 1;
      continue;
    }
    if (ch === '/' && subquery[i + 1] === '*') {
      i = consumeBlockComment(subquery, i) - 1;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && /^FROM\b/i.test(subquery.slice(i))) {
      const selectList = subquery.slice(header[0].length, i).trim().replace(/^(?:DISTINCT|ALL)\s+/i, '');
      const expr = splitTopLevelComma(selectList)[0]?.trim();
      if (!expr || expr === '*') return null;
      return { expr, fromRest: subquery.slice(i).trim() };
    }
  }
  return null;
}

function readPrimaryBack(sql: string, end: number): number | null {
  let i = end - 1;
  while (i >= 0 && /\s/.test(sql[i])) i -= 1;
  if (i < 0) return null;
  const ch = sql[i];
  if (ch === ')') {
    let depth = 1;
    i -= 1;
    while (i >= 0 && depth > 0) {
      const skipped = sql[i];
      if (skipped === "'" || skipped === '"' || skipped === '`') {
        i -= 1;
        continue;
      }
      if (skipped === ')') depth += 1;
      else if (skipped === '(') depth -= 1;
      i -= 1;
    }
    if (depth !== 0) return null;
    let start = i + 1;
    const prefix = /[A-Za-z_][A-Za-z0-9_$.]*\s*$/.exec(sql.slice(0, start));
    if (prefix) start -= prefix[0].length;
    return start;
  }
  if (ch === "'" || ch === '"' || ch === '`') {
    i -= 1;
    while (i >= 0 && sql[i] !== ch) i -= 1;
    return i >= 0 ? i : null;
  }
  const matched = /([A-Za-z_][A-Za-z0-9_$.]*|\d+(?:\.\d+)?)$/.exec(sql.slice(0, i + 1));
  return matched ? i + 1 - matched[1].length : null;
}

function captureLeftOperand(sql: string, opIndex: number): string | null {
  let start = readPrimaryBack(sql, opIndex);
  if (start === null) return null;
  while (start > 0) {
    let j = start - 1;
    while (j >= 0 && /\s/.test(sql[j])) j -= 1;
    if (j < 0 || !/[+\-*/%]/.test(sql[j])) break;
    if (sql[j] === '-' && j > 0 && /[A-Za-z0-9_)]/.test(sql[j - 1]) === false && sql[j - 1] !== ' ') {
      break;
    }
    const next = readPrimaryBack(sql, j);
    if (next === null) break;
    start = next;
  }
  const text = sql.slice(start, opIndex).trim();
  return text || null;
}

function existsProbe(fromRest: string, negated: boolean): string {
  return `${negated ? 'NOT EXISTS' : 'EXISTS'} (SELECT 1 ${fromRest})`;
}

function aggregateCall(fn: string, expr: string, fromRest: string): string {
  return `SELECT ${fn}(${expr}) ${fromRest}`;
}

export function rewriteSubqueryOperators(sql: string): string {
  const pattern = /(>=|<=|<>|!=|=|>|<)\s*(ANY|SOME|ALL)\s*\(/gi;
  let output = '';
  let cursor = 0;
  while (true) {
    const match = pattern.exec(sql);
    if (!match) break;
    if (isInsideStringOrComment(sql, match.index)) continue;
    const op = match[1];
    const quantifier: Quantifier = match[2].toUpperCase() === 'ALL' ? 'ALL' : 'ANY';
    const parenStart = match.index + match[0].length - 1;
    const parenEnd = findMatchingParen(sql, parenStart);
    if (parenEnd < 0) continue;
    const subquery = sql.slice(parenStart + 1, parenEnd).trim();
    const strategy = resolveStrategy(op, quantifier);
    const split = splitSelectList(subquery);
    const left = captureLeftOperand(sql, match.index);

    const emit = (expression: string, replaceLeft: boolean) => {
      if (replaceLeft && left) {
        const window = sql.slice(cursor, match.index);
        const trimmed = window.replace(/\s+$/, '');
        if (trimmed.endsWith(left)) {
          output += trimmed.slice(0, trimmed.length - left.length);
          output += expression;
          cursor = parenEnd + 1;
          pattern.lastIndex = cursor;
          return true;
        }
      }
      output += sql.slice(cursor, match.index);
      output += expression;
      cursor = parenEnd + 1;
      pattern.lastIndex = cursor;
      return true;
    };

    if (strategy.kind === 'in') {
      emit(`${strategy.negated ? 'NOT IN' : 'IN'} (${subquery})`, false);
      continue;
    }

    if (!split || !left) {
      const fallback = split ? `${op} (${aggregateCall(strategy.kind === 'aggregate' ? strategy.fn : 'MIN', split.expr, split.fromRest)})` : `${op} (${subquery})`;
      emit(fallback, false);
      continue;
    }

    if (strategy.kind === 'two-sided') {
      const minSub = aggregateCall('MIN', split.expr, split.fromRest);
      const maxSub = aggregateCall('MAX', split.expr, split.fromRest);
      const compare = `(${left} ${strategy.op} (${minSub}) ${strategy.joiner} ${left} ${strategy.op} (${maxSub}))`;
      const guarded = strategy.joiner === 'AND'
        ? `(${existsProbe(split.fromRest, true)} OR ${compare})`
        : `(${existsProbe(split.fromRest, false)} AND ${compare})`;
      emit(guarded, true);
      continue;
    }

    let comparison = `${left} ${strategy.op} (${aggregateCall(strategy.fn, split.expr, split.fromRest)})`;
    // ALL is not satisfied when the subquery yields any NULL (MIN/MAX would silently skip it).
    if (quantifier === 'ALL') {
      comparison = `(${comparison} AND (SELECT COUNT(*) - COUNT(${split.expr}) ${split.fromRest}) = 0)`;
    }
    const guard = quantifier === 'ALL'
      ? `(${existsProbe(split.fromRest, true)} OR ${comparison})`
      : `(${existsProbe(split.fromRest, false)} AND ${comparison})`;
    emit(guard, true);
  }
  return output + sql.slice(cursor);
}
