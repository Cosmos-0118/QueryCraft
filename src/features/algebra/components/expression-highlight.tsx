import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/*
 * Syntax colouring for relational algebra and tuple relational calculus
 * expressions. Colours come from the theme's --syntax-* tokens so they match
 * the SQL editor in every palette.
 */

const UNARY = 'σπργτδ';
const BINARY = '∪∩−÷×⋈⟕⟖⟗⋉⋊▷';
const QUANTIFIERS = '∃∀';
const LOGIC = '∧∨¬→⇒';

const WORDS = new Set(
  'AND OR NOT AS ASC DESC COUNT SUM AVG MIN MAX IN LIKE IS NULL TRUE FALSE'.split(' '),
);

const TOKEN_RE = new RegExp(
  [
    '("(?:[^"\\\\]|\\\\.)*"?|\'(?:[^\'\\\\]|\\\\.)*\'?)', // 1 string
    '(\\b\\d+(?:\\.\\d+)?\\b)', // 2 number
    `([${UNARY}])`, // 3 unary operator
    `([${BINARY}])`, // 4 binary operator
    `([${QUANTIFIERS}])`, // 5 quantifier
    `([${LOGIC}]|<=|>=|<>|!=|[=<>≠≤≥|])`, // 6 logic / comparison
    '([A-Za-z_][A-Za-z0-9_]*)', // 7 identifier
    '([\\[\\]{}])', // 8 brackets
  ].join('|'),
  'gu',
);

export function ExpressionHighlight({ expr, className }: { expr: string; className?: string }) {
  const nodes: ReactNode[] = [];
  const re = new RegExp(TOKEN_RE.source, 'gu');
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(expr)) !== null) {
    if (match.index > last) nodes.push(expr.slice(last, match.index));
    const [token, str, num, unary, binary, quant, logic, word, bracket] = match;
    let style: CSSProperties | undefined;

    if (str) style = { color: 'var(--syntax-string)' };
    else if (num) style = { color: 'var(--syntax-number)' };
    else if (unary || quant) style = { color: 'var(--syntax-keyword)', fontWeight: 700 };
    else if (binary) style = { color: 'var(--syntax-type)', fontWeight: 700 };
    else if (logic) style = { color: 'var(--syntax-operator)' };
    else if (bracket) style = { color: 'var(--muted-foreground)' };
    else if (word) {
      const prev = expr[match.index - 1];
      const next = expr.slice(re.lastIndex).match(/^\s*\(/);
      if (prev === '.') style = { color: 'var(--syntax-property)' };
      else if (WORDS.has(word.toUpperCase())) style = { color: 'var(--syntax-keyword)' };
      else if (next) style = { color: 'var(--syntax-func)' };
    }

    nodes.push(
      style ? (
        <span key={match.index} style={style}>
          {token}
        </span>
      ) : (
        <Fragment key={match.index}>{token}</Fragment>
      ),
    );
    last = re.lastIndex;
  }
  if (last < expr.length) nodes.push(expr.slice(last));

  return (
    <code className={cn('font-mono', className)} style={{ color: 'var(--syntax-variable)' }}>
      {nodes}
    </code>
  );
}
