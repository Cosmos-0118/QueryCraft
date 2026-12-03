'use client';

import { useRouter } from 'next/navigation';
import { useTrcStore, type TrcHistoryEntry } from '@/features/tuple-calculus/store';
import { ExpressionHistoryView } from '@/features/algebra/components/expression-history';
import { toast } from '@/shared/ui/toast/toast';

const formatMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(1)}ms`);

export default function TrcHistoryPage() {
  const router = useRouter();
  const history = useTrcStore((s) => s.history);
  const setExpression = useTrcStore((s) => s.setExpression);
  const clearHistory = useTrcStore((s) => s.clearHistory);

  return (
    <ExpressionHistoryView<TrcHistoryEntry>
      items={history}
      backHref="/tuple-calculus"
      backLabel="Tuple Calculus"
      sourceLabel="tuple calculus workspace"
      meta={(entry) => (entry.result ? formatMs(entry.result.executionTimeMs) : '—')}
      onOpen={(entry) => {
        setExpression(entry.expression);
        router.push('/tuple-calculus');
      }}
      onClear={() => {
        const previous = history;
        clearHistory();
        toast.success('History cleared', {
          description: `${previous.length} expression${previous.length === 1 ? '' : 's'} removed`,
          duration: 6000,
          action: { label: 'Undo', onClick: () => useTrcStore.setState({ history: previous }) },
        });
      }}
    />
  );
}
