import { Fragment, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/*
 * Colour helpers for SQL content. Every colour resolves through the active
 * theme (Tailwind hue families and --syntax-* tokens are theme-mapped), so the
 * same hierarchy works in every palette, light or dark.
 */

export type Tone = 'blue' | 'green' | 'yellow' | 'red' | 'purple' | 'orange' | 'cyan' | 'pink' | 'neutral';

/** Tinted chip: subtle background, matching border, readable text. */
export const TONE_CHIP: Record<Tone, string> = {
  blue: 'border-blue-500/25 bg-blue-500/10 text-blue-300',
  green: 'border-green-500/25 bg-green-500/10 text-green-300',
  yellow: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
  red: 'border-red-500/25 bg-red-500/10 text-red-300',
  purple: 'border-violet-500/25 bg-violet-500/10 text-violet-300',
  orange: 'border-orange-500/25 bg-orange-500/10 text-orange-300',
  cyan: 'border-cyan-500/25 bg-cyan-500/10 text-cyan-300',
  pink: 'border-pink-500/25 bg-pink-500/10 text-pink-300',
  neutral: 'border-border bg-muted text-muted-foreground',
};

/** Plain foreground colour for icons. */
export const TONE_TEXT: Record<Tone, string> = {
  blue: 'text-blue-400',
  green: 'text-green-400',
  yellow: 'text-amber-400',
  red: 'text-red-400',
  purple: 'text-violet-400',
  orange: 'text-orange-400',
  cyan: 'text-cyan-400',
  pink: 'text-pink-400',
  neutral: 'text-muted-foreground',
};

/** Solid accent bar / dot colour. */
export const TONE_SOLID: Record<Tone, string> = {
  blue: 'bg-blue-500',
  green: 'bg-green-500',
  yellow: 'bg-amber-500',
  red: 'bg-red-500',
  purple: 'bg-violet-500',
  orange: 'bg-orange-500',
  cyan: 'bg-cyan-500',
  pink: 'bg-pink-500',
  neutral: 'bg-muted-foreground',
};

/* ───────────── Statement kind ───────────── */

const KIND_TONES: Array<[RegExp, Tone]> = [
  [/^(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN)$/, 'blue'],
  [/^(INSERT|REPLACE)$/, 'green'],
  [/^(UPDATE)$/, 'yellow'],
  [/^(DELETE|DROP|TRUNCATE)$/, 'red'],
  [/^(CREATE|ALTER|RENAME)$/, 'purple'],
  [/^(GRANT|REVOKE)$/, 'orange'],
  [/^(USE|SET|BEGIN|START|COMMIT|ROLLBACK|SAVEPOINT|CALL|DECLARE)$/, 'cyan'],
];

export function getSqlKind(sql: string): { label: string; tone: Tone } {
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .trim();
  const word = (stripped.match(/^[A-Za-z]+/)?.[0] ?? '').toUpperCase();
  if (!word) return { label: 'SQL', tone: 'neutral' };
  const tone = KIND_TONES.find(([re]) => re.test(word))?.[1] ?? 'neutral';
  return { label: word === 'DESC' ? 'DESCRIBE' : word, tone };
}

export function SqlKindBadge({ sql, className }: { sql: string; className?: string }) {
  const { label, tone } = getSqlKind(sql);
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-md border px-1.5 font-mono text-[10px] font-semibold tracking-wide',
        TONE_CHIP[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

/* ───────────── Syntax highlighting ───────────── */

const KEYWORDS = new Set(
  `SELECT FROM WHERE AND OR NOT IN IS NULL AS ON JOIN LEFT RIGHT INNER OUTER FULL CROSS NATURAL USING
  GROUP BY ORDER HAVING LIMIT OFFSET DISTINCT ALL ANY EXISTS BETWEEN LIKE ASC DESC UNION INTERSECT EXCEPT
  INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE DATABASE SCHEMA VIEW INDEX UNIQUE PRIMARY KEY FOREIGN
  REFERENCES CONSTRAINT DEFAULT CHECK DROP ALTER ADD COLUMN RENAME TO TRUNCATE IF REPLACE WITH RECURSIVE
  CASE WHEN THEN ELSE END BEGIN COMMIT ROLLBACK TRANSACTION SAVEPOINT GRANT REVOKE PRIVILEGES USER IDENTIFIED
  FOR EACH ROW TRIGGER BEFORE AFTER PROCEDURE FUNCTION RETURNS RETURN CALL DECLARE CURSOR OPEN FETCH CLOSE
  SHOW USE DESCRIBE EXPLAIN AUTO_INCREMENT CASCADE TRUE FALSE OVER PARTITION WINDOW ROWS RANGE DELIMITER`
    .split(/\s+/)
    .filter(Boolean),
);

const TYPES = new Set(
  `INT INTEGER SMALLINT TINYINT MEDIUMINT BIGINT DECIMAL NUMERIC FLOAT DOUBLE REAL BIT BOOLEAN BOOL
  CHAR VARCHAR TEXT TINYTEXT MEDIUMTEXT LONGTEXT BLOB DATE TIME DATETIME TIMESTAMP YEAR JSON ENUM`
    .split(/\s+/)
    .filter(Boolean),
);

const TOKEN_RE =
  /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^'\\]|\\.|'')*'?|"(?:[^"\\]|\\.)*"?|`[^`]*`?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([^\sA-Za-z0-9_'"`-]+|-)/g;

export function SqlHighlight({ sql, className }: { sql: string; className?: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(TOKEN_RE.source, 'g');

  while ((match = re.exec(sql)) !== null) {
    if (match.index > last) nodes.push(sql.slice(last, match.index));
    const [token, comment, str, num, word, op] = match;
    let color: string | undefined;
    let italic = false;

    if (comment) {
      color = 'var(--syntax-comment)';
      italic = true;
    } else if (str) {
      color = str.startsWith('`') || str.startsWith('"') ? 'var(--syntax-property)' : 'var(--syntax-string)';
    } else if (num) {
      color = 'var(--syntax-number)';
    } else if (word) {
      const upper = word.toUpperCase();
      if (KEYWORDS.has(upper)) color = 'var(--syntax-keyword)';
      else if (TYPES.has(upper)) color = 'var(--syntax-type)';
      else if (sql[re.lastIndex] === '(') color = 'var(--syntax-func)';
    } else if (op) {
      color = 'var(--syntax-operator)';
    }

    nodes.push(
      color ? (
        <span key={match.index} style={{ color, fontStyle: italic ? 'italic' : undefined }}>
          {token}
        </span>
      ) : (
        <Fragment key={match.index}>{token}</Fragment>
      ),
    );
    last = re.lastIndex;
  }
  if (last < sql.length) nodes.push(sql.slice(last));

  return <code className={cn('font-mono', className)} style={{ color: 'var(--syntax-variable)' }}>{nodes}</code>;
}

/* ───────────── Values & column types ───────────── */

/** Colour a result-grid value by its runtime type, like a database IDE. */
export function CellValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="italic text-[color:var(--dim-foreground)]">NULL</span>;
  }
  if (value === '') return <span className="text-[color:var(--dim-foreground)]">—</span>;
  if (typeof value === 'boolean') {
    return <span style={{ color: 'var(--syntax-keyword)' }}>{value ? 'TRUE' : 'FALSE'}</span>;
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return <span className="tabular-nums" style={{ color: 'var(--syntax-number)' }}>{String(value)}</span>;
  }
  return <>{String(value)}</>;
}

/** Colour for a declared column type (INT, VARCHAR, DATE…). */
export function columnTypeColor(type: string | undefined): string {
  const t = (type ?? '').toUpperCase();
  if (/INT|DEC|NUM|FLOAT|DOUBLE|REAL|BIT|SERIAL/.test(t)) return 'var(--syntax-number)';
  if (/CHAR|TEXT|STRING|ENUM|JSON|BLOB|UUID/.test(t)) return 'var(--syntax-string)';
  if (/DATE|TIME|YEAR/.test(t)) return 'var(--syntax-type)';
  if (/BOOL/.test(t)) return 'var(--syntax-keyword)';
  return 'var(--muted-foreground)';
}
