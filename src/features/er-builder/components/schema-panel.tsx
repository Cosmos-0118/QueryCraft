'use client';

import { useMemo, useState } from 'react';
import { Check, Code2, Copy, KeyRound, Link2 } from 'lucide-react';
import type { TableSchema } from '@/types/database';
import { schemasToSQL } from '@/features/er-builder/lib/er-to-relational';
import { PanelToggle } from '@/features/sandbox/components/workspace-controls';
import { SqlHighlight } from '@/shared/ui/sql/sql-display';

/** The relational schema the diagram maps to, kept in step with every edit. */
export function SchemaPanel({ tables }: { tables: TableSchema[] }) {
  const [showSql, setShowSql] = useState(false);
  const [copied, setCopied] = useState(false);
  const sql = useMemo(() => schemasToSQL(tables), [tables]);

  if (tables.length === 0) {
    return (
      <div className="p-4">
        <p className="text-sm font-medium text-foreground">No tables yet</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Add an entity and its attributes; the tables they map to appear here.
        </p>
      </div>
    );
  }

  const copy = () => {
    void navigator.clipboard.writeText(sql);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <span className="text-xs text-muted-foreground">
          {tables.length} table{tables.length === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-1.5">
          <PanelToggle active={showSql} onClick={() => setShowSql((v) => !v)} icon={<Code2 size={13} />} label="SQL" />
          <button
            type="button"
            onClick={copy}
            title="Copy CREATE TABLE statements"
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {showSql && (
          <pre
            className="overflow-x-auto rounded-lg border border-border p-3 text-[12px] leading-relaxed"
            style={{ background: 'var(--sandbox-editor-bg)' }}
          >
            <SqlHighlight sql={sql} />
          </pre>
        )}

        {tables.map((table) => (
          <section key={table.name} className="overflow-hidden rounded-lg border border-border bg-card">
            <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
              <h3 className="truncate font-mono text-[13px] font-semibold text-foreground">{table.name}</h3>
              <span className="shrink-0 text-[11px] text-muted-foreground">{table.columns.length} cols</span>
            </header>
            <ul className="py-1">
              {table.columns.map((column) => (
                <li key={column.name} className="flex items-center gap-2 px-3 py-1 text-[12px]">
                  <span className="flex w-3.5 shrink-0 justify-center">
                    {column.primaryKey ? (
                      <KeyRound size={12} className="text-amber-400" aria-label="Primary key" />
                    ) : column.foreignKey ? (
                      <Link2 size={12} className="text-sky-400" aria-label="Foreign key" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-foreground/90">
                    {column.name}
                    {column.foreignKey && (
                      <span className="text-muted-foreground">
                        {' '}
                        → {column.foreignKey.table}.{column.foreignKey.column}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {column.type}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
