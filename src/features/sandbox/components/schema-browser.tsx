'use client';

import { useState } from 'react';
import type { TableSchema } from '@/types/database';
import { cn } from '@/shared/lib/cn';
import { columnTypeColor } from '@/shared/ui/sql/sql-display';
import { ChevronRight, KeyRound, Play, Search, Table2 } from 'lucide-react';

interface SchemaBrowserProps {
  tables: TableSchema[];
  onQueryTable?: (tableName: string) => void;
  /** Tooltip for the per-table action. Defaults to the SELECT it runs. */
  queryTitle?: (tableName: string) => string;
  className?: string;
}

export function SchemaBrowser({ tables, onQueryTable, queryTitle, className }: SchemaBrowserProps) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? tables.filter(
      (t) =>
        t.name.toLowerCase().includes(needle) ||
        t.columns.some((c) => c.name.toLowerCase().includes(needle)),
    )
    : tables;

  if (tables.length === 0) {
    return (
      <p className={cn('px-3 py-6 text-center text-xs text-muted-foreground', className)}>
        No tables yet. Create a table or import SQL.
      </p>
    );
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      {tables.length > 5 && (
        <div className="relative mb-1.5 shrink-0">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/70"
          />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter tables or columns"
            aria-label="Filter tables"
            className="qc-field h-8 w-full rounded-lg py-1 pl-8 pr-2 text-xs outline-none"
          />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <p className="px-3 py-4 text-center text-xs text-muted-foreground">No matches.</p>
        )}
        {visible.map((table) => {
          const isOpen = expanded === table.name || (needle !== '' && !table.name.toLowerCase().includes(needle));
          return (
            <div key={table.name}>
              <div className="group flex items-center rounded-lg transition-colors hover:bg-muted">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : table.name)}
                  aria-expanded={isOpen}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[13px]"
                >
                  <ChevronRight
                    size={13}
                    className={cn('shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')}
                  />
                  <Table2 size={13} className="shrink-0 text-cyan-400" />
                  <span className="truncate font-mono text-foreground/90">{table.name}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{table.columns.length}</span>
                </button>
                {onQueryTable && (
                  <button
                    type="button"
                    onClick={() => onQueryTable(table.name)}
                    title={queryTitle ? queryTitle(table.name) : `SELECT * FROM ${table.name}`}
                    aria-label={`Query ${table.name}`}
                    className="mr-1 shrink-0 rounded-md p-1 text-muted-foreground opacity-0 transition hover:bg-primary/15 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <Play size={12} />
                  </button>
                )}
              </div>

              {isOpen && (
                <ul className="mb-1 ml-[1.15rem] border-l border-border pl-2">
                  {table.columns.map((col) => (
                    <li key={col.name} className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
                      {col.primaryKey ? (
                        <KeyRound size={11} className="shrink-0 text-amber-400" />
                      ) : col.foreignKey ? (
                        <KeyRound size={11} className="shrink-0 text-blue-400" />
                      ) : (
                        <span className="inline-block w-[11px] shrink-0" />
                      )}
                      <span className="truncate text-foreground/85">
                        {col.name}
                        {col.foreignKey && (
                          <span className="ml-1.5 text-muted-foreground">
                            → {col.foreignKey.table}.{col.foreignKey.column}
                          </span>
                        )}
                      </span>
                      <span
                        className="ml-auto shrink-0 font-mono text-[10px] uppercase"
                        style={{ color: columnTypeColor(col.type) }}
                      >
                        {col.type}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
