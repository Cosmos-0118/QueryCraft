import type { QueryResult, Row } from '@/types/database';
import { consumeQuoted } from '../lexer/sql-primitives';
import { buildSqlLikeMatcher } from '../utils';
import { maskCode } from '../translation/rewrite-utils';

export type ShowFilterResult = { ok: true; rows: Row[] } | { ok: false; error: string };

type Token = { kind: 'word' | 'string' | 'number' | 'symbol' | 'ident'; value: string };
type Predicate = (row: Row) => boolean;

const SUPPORTED_SHOW =
  /^SHOW\s+(?:(?:EXTENDED\s+)?(?:FULL\s+)?(?:COLUMNS|FIELDS|TABLES)|DATABASES|OPEN\s+TABLES|TABLE\s+STATUS|TRIGGERS|(?:CHARACTER\s+SET|CHARSET)|COLLATION|(?:GLOBAL\s+|SESSION\s+)?(?:VARIABLES|STATUS)|(?:INDEX|INDEXES|KEYS))\b/i;

/** Split `SHOW ... WHERE cond` into the command without the WHERE and the condition text. */
export function splitShowWhere(statement: string): { base: string; where?: string } {
  const text = statement.trim().replace(/;\s*$/, '');
  if (!SUPPORTED_SHOW.test(text)) return { base: statement };
  const hit = /\bWHERE\b/i.exec(maskCode(text));
  if (!hit) return { base: statement };
  return { base: text.slice(0, hit.index).trim(), where: text.slice(hit.index + hit[0].length).trim() };
}

function tokenize(source: string): Token[] | string {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i += 1;
    } else if (ch === "'" || ch === '"') {
      const end = consumeQuoted(source, i, ch);
      const body = source.slice(i + 1, end - 1);
      const unescaped = body.split(ch + ch).join(ch).replace(/\\(['"\\])/g, '$1');
      tokens.push({ kind: 'string', value: unescaped });
      i = end;
    } else if (ch === '`') {
      const end = consumeQuoted(source, i, '`');
      tokens.push({ kind: 'ident', value: source.slice(i + 1, end - 1).split('``').join('`') });
      i = end;
    } else if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const number = /^-?\d+(?:\.\d+)?/.exec(source.slice(i));
      tokens.push({ kind: 'number', value: number?.[0] ?? ch });
      i += number?.[0].length ?? 1;
    } else if (/[A-Za-z_]/.test(ch)) {
      const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(source.slice(i));
      tokens.push({ kind: 'word', value: word?.[0] ?? ch });
      i += word?.[0].length ?? 1;
    } else {
      const symbol = /^(?:<=|>=|<>|!=|=|<|>|\(|\)|,)/.exec(source.slice(i));
      if (!symbol) return `You have an error in your SQL syntax near '${source.slice(i, i + 20)}'`;
      tokens.push({ kind: 'symbol', value: symbol[0] });
      i += symbol[0].length;
    }
  }
  return tokens;
}

function compareValues(a: unknown, b: string | number): number | null {
  if (a === null || a === undefined) return null;
  const numeric = typeof b === 'number' || /^-?\d+(?:\.\d+)?$/.test(String(b));
  if (numeric && a !== '' && Number.isFinite(Number(a))) return Math.sign(Number(a) - Number(b));
  return Math.sign(String(a).localeCompare(String(b), undefined, { sensitivity: 'accent' }));
}

class ConditionParser {
  private position = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly columns: string[] | null,
  ) {}

  parse(): Predicate {
    const predicate = this.or();
    if (this.position < this.tokens.length) this.fail(this.tokens[this.position].value);
    return predicate;
  }

  private fail(near: string): never {
    throw new Error(`You have an error in your SQL syntax near '${near}' in the WHERE clause of SHOW`);
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private isWord(word: string): boolean {
    const token = this.peek();
    return token?.kind === 'word' && token.value.toUpperCase() === word;
  }

  private takeWord(word: string): boolean {
    if (!this.isWord(word)) return false;
    this.position += 1;
    return true;
  }

  private takeSymbol(symbol: string): boolean {
    const token = this.peek();
    if (token?.kind !== 'symbol' || token.value !== symbol) return false;
    this.position += 1;
    return true;
  }

  private or(): Predicate {
    let left = this.and();
    while (this.takeWord('OR')) {
      const [a, b] = [left, this.and()];
      left = (row) => a(row) || b(row);
    }
    return left;
  }

  private and(): Predicate {
    let left = this.unary();
    while (this.takeWord('AND')) {
      const [a, b] = [left, this.unary()];
      left = (row) => a(row) && b(row);
    }
    return left;
  }

  private unary(): Predicate {
    if (this.takeWord('NOT')) {
      const inner = this.unary();
      return (row) => !inner(row);
    }
    if (this.takeSymbol('(')) {
      const inner = this.or();
      if (!this.takeSymbol(')')) this.fail(this.peek()?.value ?? 'end of input');
      return inner;
    }
    return this.comparison();
  }

  private column(): string {
    const token = this.peek();
    if (!token || (token.kind !== 'word' && token.kind !== 'ident')) this.fail(token?.value ?? 'end of input');
    this.position += 1;
    const match = this.columns?.find((name) => name.toLowerCase() === token.value.toLowerCase());
    if (this.columns && !match) throw new Error(`Unknown column '${token.value}' in 'where clause'`);
    return match ?? token.value;
  }

  private literal(): string | number | null {
    const token = this.peek();
    if (!token) this.fail('end of input');
    this.position += 1;
    if (token.kind === 'string') return token.value;
    if (token.kind === 'number') return Number(token.value);
    if (token.kind === 'word' && token.value.toUpperCase() === 'NULL') return null;
    return this.fail(token.value);
  }

  private comparison(): Predicate {
    const name = this.column();
    const read = (row: Row): unknown => row[name];
    if (this.takeWord('IS')) {
      const negate = this.takeWord('NOT');
      if (!this.takeWord('NULL')) this.fail(this.peek()?.value ?? 'end of input');
      return (row) => (read(row) === null || read(row) === undefined) !== negate;
    }
    const negate = this.takeWord('NOT');
    if (this.takeWord('LIKE')) {
      const pattern = this.literal();
      const matcher = buildSqlLikeMatcher(String(pattern ?? ''));
      return (row) => read(row) !== null && read(row) !== undefined && matcher(String(read(row))) !== negate;
    }
    if (this.takeWord('IN')) {
      if (!this.takeSymbol('(')) this.fail(this.peek()?.value ?? 'end of input');
      const values: Array<string | number | null> = [this.literal()];
      while (this.takeSymbol(',')) values.push(this.literal());
      if (!this.takeSymbol(')')) this.fail(this.peek()?.value ?? 'end of input');
      return (row) => {
        if (read(row) === null || read(row) === undefined) return false;
        return values.some((value) => value !== null && compareValues(read(row), value) === 0) !== negate;
      };
    }
    if (negate) this.fail(this.peek()?.value ?? 'end of input');
    const operator = this.peek();
    if (operator?.kind !== 'symbol' || !['=', '!=', '<>', '<', '>', '<=', '>='].includes(operator.value)) {
      return this.fail(operator?.value ?? 'end of input');
    }
    this.position += 1;
    const value = this.literal();
    return (row) => {
      if (value === null) return false;
      const order = compareValues(read(row), value);
      if (order === null) return false;
      switch (operator.value) {
        case '=': return order === 0;
        case '!=':
        case '<>': return order !== 0;
        case '<': return order < 0;
        case '>': return order > 0;
        case '<=': return order <= 0;
        default: return order >= 0;
      }
    };
  }
}

/**
 * Filter SHOW result rows with a MySQL `WHERE` condition: `=`, `!=`/`<>`, `<`, `>`, `<=`, `>=`,
 * `[NOT] LIKE`, `[NOT] IN (...)`, `IS [NOT] NULL`, `NOT`, `AND`, `OR` and parentheses.
 */
export function applyShowWhereFilter(rows: Row[], whereClause: string, columns?: string[]): ShowFilterResult {
  const tokens = tokenize(whereClause);
  if (typeof tokens === 'string') return { ok: false, error: tokens };
  if (tokens.length === 0) return { ok: false, error: "You have an error in your SQL syntax near '' in the WHERE clause of SHOW" };
  const known = columns ?? (rows[0] ? Object.keys(rows[0]) : null);
  try {
    const predicate = new ConditionParser(tokens, known).parse();
    return { ok: true, rows: rows.filter(predicate) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Apply a SHOW `WHERE` to a finished result, keeping its column order. */
export function filterShowResult(
  result: QueryResult,
  where: string,
  fail: (message: string) => QueryResult,
): QueryResult {
  if (result.error) return result;
  const filtered = applyShowWhereFilter(result.rows, where, result.columns);
  if (!filtered.ok) return fail(filtered.error);
  return { ...result, rows: filtered.rows, rowCount: filtered.rows.length };
}
