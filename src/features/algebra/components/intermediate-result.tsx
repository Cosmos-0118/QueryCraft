'use client';

import type { StepResult } from '@/features/algebra/lib/evaluator';
import { TableViewer } from '@/shared/ui/query-results/table-viewer';
import { cn } from '@/shared/lib/cn';
import { Table2 } from 'lucide-react';
import { OP_META } from './expression-tree';

interface IntermediateResultProps {
  steps: StepResult[];
  activeIndex: number;
  onSelect: (index: number) => void;
  className?: string;
}

function truncate(label: string, max = 24) {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** What a step tab shows after its symbol: the bracketed argument, or the relation's name. */
function stepDetail(step: StepResult) {
  const { operation, label } = step.node;
  if (operation === 'relation') return label;
  // Labels repeat the operator symbol ("σ[gpa > 3]"); the coloured symbol already shows it.
  const bracket = label.indexOf('[');
  return bracket >= 0 ? label.slice(bracket) : (OP_META[operation]?.name ?? '');
}

export function IntermediateResult({ steps, activeIndex, onSelect, className }: IntermediateResultProps) {
  if (steps.length === 0) return null;

  const active = steps[activeIndex] ?? steps[steps.length - 1];
  const rowCount = active.result.rows.length;
  const colCount = active.result.columns.length;

  return (
    <div className={cn('qc-sandbox-surface-soft overflow-hidden rounded-xl', className)}>
      <div
        className="flex items-center gap-3 border-b px-2 py-1.5"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        <div role="tablist" aria-label="Evaluation steps" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {steps.map((step, i) => {
            const meta = OP_META[step.node.operation] ?? OP_META.relation;
            const isRelation = step.node.operation === 'relation';
            const isActive = i === activeIndex;
            const detail = stepDetail(step);
            return (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelect(i)}
                title={step.node.label}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-2 rounded-md border px-2 font-mono text-xs leading-none transition-colors',
                  isActive
                    ? 'border-border bg-card text-foreground'
                    : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span className="w-3 text-right text-[11px] tabular-nums text-[color:var(--dim-foreground)]">{i + 1}</span>
                <span className="flex items-center gap-1">
                  <span className="flex h-4 min-w-4 items-center justify-center" style={{ color: meta.color }}>
                    {isRelation ? <Table2 size={12} /> : <span className="text-[13px] font-bold">{meta.symbol}</span>}
                  </span>
                  {detail && <span>{truncate(detail)}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <span className="shrink-0 pr-2 text-xs tabular-nums text-muted-foreground">
          <span className="text-blue-300">{rowCount}</span> row{rowCount !== 1 ? 's' : ''} &middot; {colCount} column
          {colCount !== 1 ? 's' : ''}
        </span>
      </div>

      <TableViewer columns={active.result.columns} rows={active.result.rows} />
    </div>
  );
}
