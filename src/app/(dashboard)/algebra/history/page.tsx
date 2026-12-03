'use client';

import { useRouter } from 'next/navigation';
import { useAlgebraStore, type AlgebraHistoryEntry } from '@/features/algebra/store';
import { ExpressionHistoryView } from '@/features/algebra/components/expression-history';
import { OP_META } from '@/features/algebra/components/expression-tree';
import { toast } from '@/shared/ui/toast/toast';

const OPERATORS: Array<{ symbol: string; label: string; op: keyof typeof OP_META }> = [
  { symbol: 'σ', label: 'Select', op: 'selection' },
  { symbol: 'π', label: 'Project', op: 'projection' },
  { symbol: 'ρ', label: 'Rename', op: 'rename' },
  { symbol: 'γ', label: 'Group', op: 'aggregation' },
  { symbol: 'τ', label: 'Sort', op: 'sort' },
  { symbol: '∪', label: 'Union', op: 'union' },
  { symbol: '∩', label: 'Intersect', op: 'intersection' },
  { symbol: '−', label: 'Difference', op: 'difference' },
  { symbol: '÷', label: 'Divide', op: 'division' },
  { symbol: '×', label: 'Product', op: 'cartesian' },
  { symbol: '⟕', label: 'Left join', op: 'left_outer_join' },
  { symbol: '⟖', label: 'Right join', op: 'right_outer_join' },
  { symbol: '⟗', label: 'Full join', op: 'full_outer_join' },
  { symbol: '⋉', label: 'Semi-join', op: 'semi_join' },
  { symbol: '▷', label: 'Anti-join', op: 'anti_join' },
  { symbol: '⋈', label: 'Join', op: 'natural_join' },
];

/** The first operator written is the root of most expressions, so it labels the row. */
function OperatorBadge({ expression }: { expression: string }) {
  let found: (typeof OPERATORS)[number] | undefined;
  let at = Infinity;
  for (const entry of OPERATORS) {
    const index = expression.indexOf(entry.symbol);
    if (index >= 0 && index < at) {
      at = index;
      found = entry;
    }
  }
  const color = found ? OP_META[found.op]?.color ?? 'var(--muted-foreground)' : 'var(--muted-foreground)';

  return (
    <span
      className="inline-flex h-5 w-[5.5rem] shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold tracking-wide"
      style={{
        color,
        borderColor: `color-mix(in oklab, ${color} 28%, transparent)`,
        background: `color-mix(in oklab, ${color} 10%, transparent)`,
      }}
    >
      <span className="font-mono text-[12px]">{found?.symbol ?? '▪'}</span>
      <span className="truncate uppercase">{found?.label ?? 'Relation'}</span>
    </span>
  );
}

export default function AlgebraHistoryPage() {
  const router = useRouter();
  const history = useAlgebraStore((s) => s.history);
  const setExpression = useAlgebraStore((s) => s.setExpression);
  const clearHistory = useAlgebraStore((s) => s.clearHistory);

  return (
    <ExpressionHistoryView<AlgebraHistoryEntry>
      items={history}
      backHref="/algebra"
      backLabel="Algebra"
      sourceLabel="algebra workspace"
      badge={(entry) => <OperatorBadge expression={entry.expression} />}
      meta={(entry) => (entry.success ? `${entry.stepCount} step${entry.stepCount === 1 ? '' : 's'}` : '—')}
      onOpen={(entry) => {
        setExpression(entry.expression);
        router.push('/algebra');
      }}
      onClear={() => {
        const previous = history;
        clearHistory();
        toast.success('History cleared', {
          description: `${previous.length} expression${previous.length === 1 ? '' : 's'} removed`,
          duration: 6000,
          action: { label: 'Undo', onClick: () => useAlgebraStore.setState({ history: previous }) },
        });
      }}
    />
  );
}
