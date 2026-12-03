import { transformSqlCodeSegments } from '../lexer/sql-primitives';
import type { SqlJsDatabase } from '../types';
import { maskCode, readOperandBack, readOperandForward } from './rewrite-utils';

/** `IS [NOT] UNKNOWN` is the boolean spelling of `IS [NOT] NULL`. */
export function rewriteIsUnknown(sql: string): string {
  return transformSqlCodeSegments(sql, (segment) => segment
    .replace(/\bIS\s+NOT\s+UNKNOWN\b/gi, 'IS NOT NULL')
    .replace(/\bIS\s+UNKNOWN\b/gi, 'IS NULL'));
}

/** Start of the boolean operand that ends right before `end` (depth-0 boundary scan, so AND stays inside). */
function booleanStart(masked: string, end: number): number {
  let depth = 0;
  for (let i = end - 1; i >= 0; i -= 1) {
    const ch = masked[i];
    if (ch === ')') depth += 1;
    else if (ch === '(') {
      if (depth === 0) return i + 1;
      depth -= 1;
    } else if (depth === 0) {
      const head = masked.slice(Math.max(0, i - 8), i + 1);
      const word = /(?:^|[^A-Za-z0-9_$])(OR|XOR|WHERE|ON|HAVING|SELECT|DISTINCT|WHEN|THEN|ELSE|CASE|BY)$/i.exec(head);
      if (word && !/[A-Za-z0-9_$]/.test(masked[i + 1] ?? ' ')) return i + 1;
      if (ch === ',') return i + 1;
    }
  }
  return 0;
}

function booleanEnd(masked: string, start: number): number {
  let depth = 0;
  for (let i = start; i < masked.length; i += 1) {
    const ch = masked[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      if (depth === 0) return i;
      depth -= 1;
    } else if (depth === 0) {
      if (ch === ',' || ch === ';') return i;
      const prev = i === 0 ? ' ' : masked[i - 1];
      if (!/[A-Za-z0-9_$]/.test(prev)) {
        const word = /^(OR|XOR|AS|FROM|WHERE|JOIN|INNER|LEFT|RIGHT|CROSS|NATURAL|ASC|DESC|GROUP|ORDER|LIMIT|HAVING|UNION|EXCEPT|INTERSECT|THEN|WHEN|ELSE|END|WINDOW|FOR|LOCK)\b/i.exec(masked.slice(i));
        if (word) return i;
      }
    }
  }
  return masked.length;
}

/** `a XOR b` -> NULL when either side is NULL, otherwise "exactly one side is true". */
export function rewriteXor(sql: string): string {
  let rewritten = sql;
  for (let guard = 0; guard < 50; guard += 1) {
    const masked = maskCode(rewritten);
    const hit = /\bXOR\b/i.exec(masked);
    if (!hit) break;
    const start = booleanStart(masked, hit.index);
    const end = booleanEnd(masked, hit.index + hit[0].length);
    const left = rewritten.slice(start, hit.index).trim();
    const right = rewritten.slice(hit.index + hit[0].length, end).trim();
    if (!left || !right) break;
    const replacement = `(CASE WHEN (${left}) IS NULL OR (${right}) IS NULL THEN NULL ELSE (((${left}) + 0) != 0) <> (((${right}) + 0) != 0) END)`;
    rewritten = `${rewritten.slice(0, start)} ${replacement} ${rewritten.slice(end)}`;
  }
  return rewritten;
}

/** `a SOUNDS LIKE b` -> `(SOUNDEX(a) = SOUNDEX(b))`. */
export function rewriteSoundsLike(sql: string): string {
  let rewritten = sql;
  for (let guard = 0; guard < 50; guard += 1) {
    const masked = maskCode(rewritten);
    const hit = /\bSOUNDS\s+LIKE\b/i.exec(masked);
    if (!hit) break;
    const left = readOperandBack(rewritten, hit.index);
    const right = readOperandForward(rewritten, hit.index + hit[0].length);
    if (!left || !right) break;
    rewritten = `${rewritten.slice(0, left.start)}(SOUNDEX(${left.text}) = SOUNDEX(${right.text}))${rewritten.slice(right.end)}`;
  }
  return rewritten;
}

const VIRTUAL_ALIAS_STOP = /^(?:WHERE|GROUP|ORDER|LIMIT|HAVING|UNION|EXCEPT|INTERSECT|WINDOW|FOR|LOCK|JOIN|INNER|LEFT|RIGHT|CROSS|NATURAL|STRAIGHT_JOIN|ON|USING|PARTITION)$/i;

function hasRealRelation(db: SqlJsDatabase, name: string): boolean {
  const rows = db.exec(
    `SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND lower(name) = '${name}' LIMIT 1`,
  );
  return (rows[0]?.values.length ?? 0) > 0;
}

/** `FROM DUAL` -> a one-row derived table, unless the user created a real table/view named `dual`. */
export function rewriteFromDual(sql: string, db: SqlJsDatabase): string {
  if (!/\bDUAL\b/i.test(sql) || hasRealRelation(db, 'dual')) return sql;
  const masked = maskCode(sql);
  const pattern = /\bFROM\s+DUAL\b(\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_$]*))?/gi;
  let out = '';
  let cursor = 0;
  let hit: RegExpExecArray | null;
  while ((hit = pattern.exec(masked)) !== null) {
    const aliasWord = hit[2];
    const hasAlias = Boolean(aliasWord) && !VIRTUAL_ALIAS_STOP.test(aliasWord);
    const alias = hasAlias ? sql.slice(hit.index + hit[0].length - aliasWord.length, hit.index + hit[0].length) : '__qc_dual';
    const consumed = hasAlias ? hit[0].length : hit[0].length - (hit[1]?.length ?? 0);
    out += `${sql.slice(cursor, hit.index)}FROM (SELECT 1) AS ${alias}`;
    cursor = hit.index + consumed;
    pattern.lastIndex = cursor;
  }
  return out + sql.slice(cursor);
}
