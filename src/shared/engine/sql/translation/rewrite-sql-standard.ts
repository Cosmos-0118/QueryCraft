import { findTopLevel, maskCode, rewriteFunctionCalls } from './rewrite-utils';

/** `POSITION(sub IN str)` -> `LOCATE(sub, str)`. */
function rewritePosition(sql: string): string {
  return rewriteFunctionCalls(sql, ['POSITION'], (fnName, argument) => {
    const split = findTopLevel(maskCode(argument), /\bIN\b/i);
    if (!split) return `${fnName}(${argument})`;
    const sub = argument.slice(0, split.index).trim();
    const str = argument.slice(split.index + split.length).trim();
    return sub && str ? `LOCATE(${sub}, ${str})` : `${fnName}(${argument})`;
  });
}

/** `SUBSTRING(str FROM pos [FOR len])` -> `substr(str, pos[, len])`. */
function rewriteSubstring(sql: string): string {
  return rewriteFunctionCalls(sql, ['SUBSTRING', 'SUBSTR'], (fnName, argument) => {
    const masked = maskCode(argument);
    const from = findTopLevel(masked, /\bFROM\b/i);
    if (!from) return `${fnName}(${argument})`;
    const str = argument.slice(0, from.index).trim();
    const rest = argument.slice(from.index + from.length);
    const forAt = findTopLevel(masked.slice(from.index + from.length), /\bFOR\b/i);
    const pos = (forAt ? rest.slice(0, forAt.index) : rest).trim();
    const len = forAt ? rest.slice(forAt.index + forAt.length).trim() : '';
    if (!str || !pos) return `${fnName}(${argument})`;
    return len ? `substr(${str}, ${pos}, ${len})` : `substr(${str}, ${pos})`;
  });
}

/** `TRIM([BOTH|LEADING|TRAILING] [remstr] FROM str)`; multi-character remstr needs MySQL's whole-string semantics. */
function rewriteTrim(sql: string): string {
  return rewriteFunctionCalls(sql, ['TRIM'], (fnName, argument) => {
    const masked = maskCode(argument);
    const from = findTopLevel(masked, /\bFROM\b/i);
    const direction = /^(BOTH|LEADING|TRAILING)\b\s*/i.exec(argument);
    if (!from) return direction ? `${fnName}(${argument})` : `trim(${argument})`;
    const mode = (direction?.[1] ?? 'BOTH').toUpperCase();
    const remstr = argument.slice(direction?.[0].length ?? 0, from.index).trim();
    const str = argument.slice(from.index + from.length).trim();
    if (!str) return `${fnName}(${argument})`;
    const native = mode === 'LEADING' ? 'ltrim' : mode === 'TRAILING' ? 'rtrim' : 'trim';
    if (!remstr) return `${native}(${str})`;
    if (/^'(?:[^'\\]|'')'$/.test(remstr) || /^"[^"\\]"$/.test(remstr)) return `${native}(${str}, ${remstr})`;
    return `__qc_trim('${mode}', ${str}, ${remstr})`;
  });
}

/** SQLite only knows the bare keywords; `CURRENT_TIMESTAMP()` / `CURRENT_TIMESTAMP(6)` are MySQL spellings. */
function rewriteCurrentKeywords(sql: string): string {
  return rewriteFunctionCalls(sql, ['CURRENT_TIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIME'], (fnName) => fnName);
}

export function rewriteSqlStandardFunctions(sql: string): string {
  return rewriteCurrentKeywords(rewriteTrim(rewriteSubstring(rewritePosition(sql))));
}
