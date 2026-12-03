'use client';

import type { StepResult } from '@/features/algebra/lib/evaluator';
import { TableViewer } from '@/shared/ui/query-results/table-viewer';
import { cn } from '@/shared/lib/cn';
import { Layers } from 'lucide-react';
import { OP_META } from './expression-tree';

interface IntermediateResultProps {
  steps: StepResult[];
  activeIndex: number;
  onSelect: (index: number) => void;
  className?: string;
}

function truncate(label: string, max = 22) {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

export function IntermediateResult({ steps, activeIndex, onSelect, className }: IntermediateResultProps) {
  if (steps.length === 0) return null;

  const active = steps[activeIndex] ?? steps[steps.length - 1];
  const rowCount = active.result.rows.length;
  const colCount = active.result.columns.length;

  return (
    <div className={cn('qc-sandbox-surface-soft overflow-hidden rounded-xl', className)}>
      <div
        className="flex items-center justify-between gap-3 border-b px-4 py-2.5"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        <div className="flex items-center gap-2">
          <Layers className="h-3.5 w-3.5 text-blue-400" />
          <span className="text-[13px] font-medium text-foreground/90">Step results</span>
          <span className="text-xs text-muted-foreground">
            &middot; step {activeIndex + 1} of {steps.length}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">
          <span className="tabular-nums text-blue-300">{rowCount}</span> row{rowCount !== 1 ? 's' : ''} &middot;{' '}
          {colCount} column{colCount !== 1 ? 's' : ''}
        </span>
      </div>

      <div
        role="tablist"
        aria-label="Evaluation steps"
        className="flex gap-1 overflow-x-auto border-b px-3 py-2"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        {steps.map((step, i) => {
          const meta = OP_META[step.node.operation] ?? OP_META.relation;
          const isActive = i === activeIndex;
          // Labels repeat the operator symbol ("σ[gpa > 3]"); the coloured symbol already shows it.
          const detail = step.node.label.replace(/^[^\w\s[]+/u, '');
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(i)}
              title={step.node.label}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors',
                isActive
                  ? 'border-border bg-card text-foreground shadow-sm'
                  : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span className="font-mono text-[10px] tabular-nums text-[color:var(--dim-foreground)]">{i + 1}</span>
              <span className="font-bold" style={{ color: meta.color }}>
                {meta.symbol}
              </span>
              {detail && <span className="font-mono">{truncate(detail)}</span>}
            </button>
          );
        })}
      </div>

      <TableViewer columns={active.result.columns} rows={active.result.rows} />
    </div>
  );
}
