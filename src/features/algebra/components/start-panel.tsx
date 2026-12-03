'use client';

import { BookOpen, ClipboardPaste, Plus, Table2 } from 'lucide-react';
import { toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { ExpressionHighlight } from './expression-highlight';

interface StartPanelProps {
  hasTables: boolean;
  database: string;
  examples: Array<{ label: string; expr: string }>;
  onPick: (expr: string) => void;
  onCreateTable: () => void;
  onImport: () => void;
}

/** Shown under the expression input before the first evaluation. */
export function StartPanel({ hasTables, database, examples, onPick, onCreateTable, onImport }: StartPanelProps) {
  if (!hasTables) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-14 text-center">
        <Table2 size={22} className="text-cyan-400" />
        <div>
          <p className="text-sm font-medium text-foreground">{database} has no tables yet</p>
          <p className="mt-1 text-xs text-muted-foreground">Create a table or import SQL to start writing expressions.</p>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <button type="button" onClick={onCreateTable} className={toolbarButtonClass()}>
            <Plus size={14} className="text-green-400" />
            Create table
          </button>
          <button type="button" onClick={onImport} className={toolbarButtonClass()}>
            <ClipboardPaste size={14} className="text-blue-400" />
            Import SQL
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">
        <BookOpen size={13} className="text-amber-400" />
        Try an example
      </h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {examples.map((ex) => (
          <button
            key={ex.label}
            type="button"
            onClick={() => onPick(ex.expr)}
            className="group flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:border-primary/35 hover:bg-surface-hover"
          >
            <span className="text-[13px] font-medium text-foreground/90 group-hover:text-foreground">{ex.label}</span>
            <ExpressionHighlight expr={ex.expr} className="truncate text-xs" />
          </button>
        ))}
      </div>
    </section>
  );
}
