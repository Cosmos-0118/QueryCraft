import { isEscapedByBackslash, isMySqlLineCommentStart } from './sql-lexer';

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

function readWord(input: string, start: number, delimiter: string): { word: string; end: number } {
  let i = start;
  while (i < input.length && isWordChar(input[i]) && !input.startsWith(delimiter, i)) i += 1;
  return { word: input.slice(start, i), end: i };
}

function peekNextWord(input: string, start: number, delimiter: string): string | null {
  let i = start;
  while (i < input.length && /\s/.test(input[i])) i += 1;
  if (i >= input.length || !isWordChar(input[i])) return null;
  const word = readWord(input, i, delimiter).word;
  return word ? word.toUpperCase() : null;
}

function nextSignificant(input: string, start: number): string {
  let i = start;
  while (i < input.length && /\s/.test(input[i])) i += 1;
  return input[i] ?? '';
}

/** True when DECLARE ... ; BEGIN belongs to one PL/SQL block rather than separate statements. */
function declareSectionReachesBegin(source: string, from: number, delimiter: string): boolean {
  let i = from;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1] ?? '';
    if (inSingle) {
      if (ch === "'" && next === "'") { i += 2; continue; }
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') { i += 2; continue; }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (inBacktick) {
      if (ch === '`' && next === '`') { i += 2; continue; }
      if (ch === '`') inBacktick = false;
      i += 1;
      continue;
    }
    if (ch === "'") { inSingle = true; i += 1; continue; }
    if (ch === '"') { inDouble = true; i += 1; continue; }
    if (ch === '`') { inBacktick = true; i += 1; continue; }
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && isWordChar(ch)) {
      const word = readWord(source, i, delimiter);
      const upper = word.word.toUpperCase();
      if (upper === 'BEGIN') return true;
      i = word.end;
      continue;
    }
    if (depth === 0 && ch === ';') {
      const upcoming = peekNextWord(source, i + 1, delimiter);
      if (upcoming !== 'DECLARE' && upcoming !== 'BEGIN') return false;
    }
    i += 1;
  }
  return false;
}

const TRANSACTION_FOLLOWERS = new Set(['WORK', 'TRANSACTION', 'DEFERRED', 'IMMEDIATE', 'EXCLUSIVE']);
const SUB_BLOCK_END = new Set(['IF', 'LOOP', 'WHILE', 'REPEAT']);

export function splitSqlStatements(sql: string): string[] {
  const source = sql.trim();
  if (!source) return [];

  const statements: string[] = [];
  let buffer = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  let currentDelimiter = ';';
  let lineHasOnlyWhitespace = true;
  let firstWords: string[] = [];
  let blockDepth = 0;
  let caseDepth = 0;
  let suppressNextCase = false;
  let isTriggerBlock = false;
  let isRoutineBlock = false;
  let isPlSqlBlock = false;
  let seenPlSqlMainBegin = false;

  const resetStatementState = () => {
    firstWords = [];
    blockDepth = 0;
    caseDepth = 0;
    suppressNextCase = false;
    isTriggerBlock = false;
    isRoutineBlock = false;
    isPlSqlBlock = false;
    seenPlSqlMainBegin = false;
  };

  const captureWord = (word: string, wordEnd: number) => {
    const upper = word.toUpperCase();
    if (firstWords.length < 3) {
      firstWords.push(upper);
      const mysqlCursorBatch = firstWords[0] === 'DECLARE' && firstWords[2] === 'CURSOR';
      // A MySQL-style `DECLARE c CURSOR FOR ...` batch shares one runtime session, so it stays one chunk.
      if (firstWords[0] === 'DECLARE' && (mysqlCursorBatch || declareSectionReachesBegin(source, wordEnd, currentDelimiter))) {
        isPlSqlBlock = true;
        blockDepth = 1;
        if (mysqlCursorBatch) seenPlSqlMainBegin = true;
      }
      if (firstWords[0] === 'BEGIN') {
        const follower = peekNextWord(source, wordEnd, currentDelimiter);
        const significant = nextSignificant(source, wordEnd);
        const transaction = significant === ';' || (follower !== null && TRANSACTION_FOLLOWERS.has(follower));
        if (!transaction) {
          isPlSqlBlock = true;
          blockDepth = 1;
          seenPlSqlMainBegin = true;
        }
      }
      if (firstWords[0] === 'CREATE' && firstWords[1] === 'TRIGGER') isTriggerBlock = true;
      if (firstWords[0] === 'CREATE' && (firstWords[1] === 'PROCEDURE' || firstWords[1] === 'FUNCTION')) {
        isRoutineBlock = true;
      }
    }

    if (isPlSqlBlock || isTriggerBlock || isRoutineBlock) {
      if (upper === 'CASE') {
        if (suppressNextCase) suppressNextCase = false;
        else caseDepth += 1;
      }
      if (upper === 'BEGIN') {
        if (isPlSqlBlock && firstWords[0] === 'DECLARE' && !seenPlSqlMainBegin) seenPlSqlMainBegin = true;
        else blockDepth += 1;
      } else if (upper === 'END' && (blockDepth > 0 || caseDepth > 0)) {
        const nextWord = peekNextWord(source, wordEnd, currentDelimiter);
        if (nextWord && SUB_BLOCK_END.has(nextWord)) return;
        if (nextWord === 'CASE' || caseDepth > 0) {
          if (caseDepth > 0) caseDepth -= 1;
          if (nextWord === 'CASE') suppressNextCase = true;
          return;
        }
        if (blockDepth > 0) blockDepth -= 1;
      }
    }
  };

  while (i < source.length) {
    const ch = source[i];
    const next = i + 1 < source.length ? source[i + 1] : '';

    if (!inSingle && !inDouble && !inBacktick && !inLineComment && !inBlockComment && lineHasOnlyWhitespace) {
      const delimiterMatch = /^DELIMITER\s+(\S+)/i.exec(source.slice(i));
      if (delimiterMatch) {
        currentDelimiter = delimiterMatch[1];
        while (i < source.length && source[i] !== '\n') i += 1;
        lineHasOnlyWhitespace = true;
        continue;
      }
    }

    if (inLineComment) {
      buffer += ch;
      if (ch === '\n') {
        inLineComment = false;
        lineHasOnlyWhitespace = true;
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      buffer += ch;
      if (ch === '*' && next === '/') {
        buffer += '/';
        inBlockComment = false;
        i += 2;
      } else {
        if (ch === '\n') lineHasOnlyWhitespace = true;
        i += 1;
      }
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
      if (isMySqlLineCommentStart(source, i)) {
        buffer += ch === '#' ? '#' : '--';
        i += ch === '#' ? 1 : 2;
        inLineComment = true;
        continue;
      }
      if (ch === '/' && next === '*') {
        buffer += '/*';
        inBlockComment = true;
        i += 2;
        continue;
      }
    }

    if (!inDouble && !inBacktick && ch === "'") {
      if (inSingle) {
        if (next === "'" || isEscapedByBackslash(source, i)) {
          buffer += ch + (next === "'" ? next : '');
          i += next === "'" ? 2 : 1;
          lineHasOnlyWhitespace = false;
          continue;
        }
        inSingle = false;
      } else inSingle = true;
      buffer += ch;
      i += 1;
      lineHasOnlyWhitespace = false;
      continue;
    }
    if (!inSingle && !inBacktick && ch === '"') {
      if (inDouble) {
        if (next === '"' || isEscapedByBackslash(source, i)) {
          buffer += ch + (next === '"' ? next : '');
          i += next === '"' ? 2 : 1;
          lineHasOnlyWhitespace = false;
          continue;
        }
        inDouble = false;
      } else inDouble = true;
      buffer += ch;
      i += 1;
      lineHasOnlyWhitespace = false;
      continue;
    }
    if (!inSingle && !inDouble && ch === '`') {
      if (inBacktick && next === '`') {
        buffer += '``';
        i += 2;
        lineHasOnlyWhitespace = false;
        continue;
      }
      inBacktick = !inBacktick;
      buffer += ch;
      i += 1;
      lineHasOnlyWhitespace = false;
      continue;
    }

    if (
      !inSingle &&
      !inDouble &&
      !inBacktick &&
      blockDepth === 0 &&
      caseDepth === 0 &&
      source.startsWith(currentDelimiter, i)
    ) {
      const stmt = buffer.trim();
      if (stmt) statements.push(`${stmt};`);
      buffer = '';
      resetStatementState();
      i += currentDelimiter.length;
      lineHasOnlyWhitespace = false;
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick && isWordChar(ch)) {
      const { word, end } = readWord(source, i, currentDelimiter);
      captureWord(word, end);
      buffer += source.slice(i, end);
      lineHasOnlyWhitespace = false;
      i = end;
      continue;
    }

    buffer += ch;
    if (ch === '\n') lineHasOnlyWhitespace = true;
    else if (!/\s/.test(ch)) lineHasOnlyWhitespace = false;
    i += 1;
  }

  const tail = buffer.trim();
  if (tail) statements.push(tail.endsWith(';') ? tail : `${tail};`);
  return statements;
}
