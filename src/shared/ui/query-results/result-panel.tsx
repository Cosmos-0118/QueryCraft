'use client';

import { TableViewer } from './table-viewer';
import { cn } from '@/shared/lib/cn';
import { Table2 } from 'lucide-react';

interface ResultPanelProps {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount?: number;
  executionTimeMs?: number;
  className?: string;
  compact?: boolean;
  scrollMode?: 'container' | 'page';
}

export function ResultPanel({
  columns,
  rows,
  rowCount,
  executionTimeMs,
  className,
  compact = false,
  scrollMode = 'container',
}: ResultPanelProps) {
  const count = rowCount ?? rows.length;

  return (
    <div className={cn('qc-sandbox-surface-soft rounded-xl', className)}>
      <div
        className={cn('flex items-center justify-between border-b', compact ? 'px-3 py-2' : 'px-4 py-2.5')}
        style={{
          borderColor: 'var(--sandbox-border-soft)',
          background: 'color-mix(in oklab, var(--sandbox-surface-soft) 86%, transparent)',
        }}
      >
        <div className="flex items-center gap-2">
          <Table2 className="h-3.5 w-3.5 text-blue-400" />
          <span className={cn('font-medium text-foreground/90', compact ? 'text-xs' : 'text-[13px]')}>
            <span className="tabular-nums text-blue-300">{count}</span> row{count !== 1 ? 's' : ''}
          </span>
          <span className={cn('text-muted-foreground', compact ? 'text-[11px]' : 'text-xs')}>
            &middot; {columns.length} column{columns.length !== 1 ? 's' : ''}
          </span>
        </div>
        {executionTimeMs !== undefined && (
          <span className="font-mono text-[11px] tabular-nums text-[color:var(--dim-foreground)]">
            {executionTimeMs.toFixed(1)}ms
          </span>
        )}
      </div>
      <TableViewer
        columns={columns}
        rows={rows}
        density={compact ? 'compact' : 'comfortable'}
        scrollMode={scrollMode}
      />
    </div>
  );
}
