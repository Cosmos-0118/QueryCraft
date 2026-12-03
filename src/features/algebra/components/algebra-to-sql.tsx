'use client';

import { useState, useMemo } from 'react';
import { cn } from '@/shared/lib/cn';
import { Code2, Copy, Check } from 'lucide-react';
import { SqlHighlight } from '@/shared/ui/sql/sql-display';

// ── Compact SQL formatter ──────────────────────────────────
function formatSQL(raw: string): string {
  const sql = raw.replace(/\s+/g, ' ').trim();

  // If short enough, just return as-is
  if (sql.length <= 60) return sql;

  // Only break before top-level clause keywords (not inside parentheses)
  const CLAUSE_KW = /\b(SELECT|FROM|WHERE|ORDER BY|GROUP BY|HAVING|LIMIT|UNION|INTERSECT|EXCEPT)\b/gi;

  let depth = 0;
  let result = '';
  let i = 0;

  while (i < sql.length) {
    if (sql[i] === '(') {
      depth++;
      result += '(';
      i++;
    } else if (sql[i] === ')') {
      depth--;
      result += ')';
      i++;
    } else if (depth === 0) {
      // Check for clause keyword at current position
      const rest = sql.slice(i);
      const match = rest.match(CLAUSE_KW);
      if (match && rest.indexOf(match[0]) === 0 && i > 0) {
        result += '\n' + match[0];
        i += match[0].length;
      } else {
        result += sql[i];
        i++;
      }
    } else {
      result += sql[i];
      i++;
    }
  }

  return result.trim();
}

interface AlgebraToSqlProps {
  sql: string;
  className?: string;
}

export function AlgebraToSql({ sql, className }: AlgebraToSqlProps) {
  const [copied, setCopied] = useState(false);
  const formatted = useMemo(() => (sql ? formatSQL(sql) : ''), [sql]);

  const handleCopy = () => {
    navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!sql) return null;

  return (
    <div className={cn('qc-sandbox-surface-soft flex flex-col overflow-hidden rounded-xl', className)}>
      <div
        className="flex items-center justify-between border-b px-4 py-2"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        <div className="flex items-center gap-2">
          <Code2 className="h-3.5 w-3.5 text-violet-400" />
          <span className="text-[13px] font-medium text-foreground/90">Equivalent SQL</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {copied ? <Check className="h-3 w-3 text-green-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre
        className="flex-1 overflow-auto whitespace-pre-wrap break-words p-4 text-[13px] leading-relaxed"
        style={{ background: 'var(--sandbox-editor-bg)' }}
      >
        <SqlHighlight sql={formatted} />
      </pre>
    </div>
  );
}
