'use client';

import { useState } from 'react';
import { useSandboxStore } from '@/features/sandbox/store';
import { useResolvedAppearance } from '@/shared/ui/theme/store';
import type { HistoryEntry } from '@/features/sandbox/store';
import Link from 'next/link';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import {
  ArrowLeft,
  Clock,
  Check,
  XCircle,
  Copy,
  Trash2,
  CornerDownLeft,
  CheckCircle2,
  Table2,
  ChevronDown,
  ChevronRight,
  Search,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';

interface HistoryStatementResult {
  statement: string;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  executionTimeMs: number;
  error?: string;
  errorDetails?: HistoryEntry['result']['errorDetails'];
}

function toStatementResults(entry: HistoryEntry): HistoryStatementResult[] {
  if (entry.result.statementResults && entry.result.statementResults.length > 0) {
    return entry.result.statementResults;
  }

  return [
    {
      statement: entry.query,
      columns: entry.result.columns,
      rows: entry.result.rows,
      rowCount: entry.result.rowCount,
      executionTimeMs: entry.result.executionTimeMs,
      error: entry.result.error,
      errorDetails: entry.result.errorDetails,
    },
  ];
}

export default function HistoryPage() {
  const store = useSandboxStore();
  const history = store.queryHistory;
  const isLightTheme = useResolvedAppearance() === 'light';
  const cardClass = isLightTheme
    ? 'rounded-xl border border-border bg-card shadow-sm'
    : 'rounded-xl border border-border/50 bg-muted/60';

  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'success' | 'error'>('all');
  const [search, setSearch] = useState('');

  const handleCopy = (query: string, idx: number) => {
    navigator.clipboard.writeText(query);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  const handleLoadInEditor = (query: string, database?: string) => {
    store.setQuery(query);
    store.setPendingDatabase(database && database.trim() ? database : 'main');
  };

  const filtered = history.filter((entry) => {
    if (filter === 'success' && !entry.success) return false;
    if (filter === 'error' && entry.success) return false;
    if (search && !entry.query.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const successCount = history.filter((e) => e.success).length;
  const errorCount = history.filter((e) => !e.success).length;

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6 p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <Link
            href="/sandbox"
            className={cn(
              'mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
              isLightTheme
                ? 'border-border bg-card text-muted-foreground hover:border-border/80 hover:bg-muted hover:text-foreground/90'
                : 'border-border/50 bg-muted/50 text-muted-foreground hover:border-zinc-600 hover:bg-muted hover:text-foreground/90',
            )}
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">Query History</h1>
            <p className={cn('mt-0.5 text-[11px]', 'text-muted-foreground/80')}>
              {history.length} quer{history.length === 1 ? 'y' : 'ies'} recorded
              {history.length > 0 && (
                <span>
                  {' · '}{successCount} succeeded{' · '}{errorCount} failed
                </span>
              )}
            </p>
          </div>
        </div>

        {history.length > 0 && (
          <button
            onClick={store.clearHistory}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-colors',
              isLightTheme
                ? 'border-red-500/25 text-red-600 hover:border-red-500/40 hover:bg-red-500/10'
                : 'border-red-500/20 text-red-400/80 hover:border-red-500/40 hover:bg-red-500/10',
            )}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        )}
      </div>

      {/* Filters + Search */}
      {history.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Filter tabs */}
          <div
            className={cn(
              'flex items-center gap-0.5 rounded-xl border p-1',
              'border-border/60 bg-muted/60',
            )}
          >
            {([
              { key: 'all', label: 'All', count: history.length },
              { key: 'success', label: 'Success', count: successCount },
              { key: 'error', label: 'Errors', count: errorCount },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                onClick={() => setFilter(tab.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-medium transition-all',
                  isLightTheme
                    ? filter === tab.key
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground/90'
                    : filter === tab.key
                      ? 'bg-muted/80 text-foreground/90'
                      : 'text-muted-foreground/80 hover:bg-muted/40 hover:text-foreground/80',
                )}
              >
                {tab.label}
                <span className={cn(
                  'rounded-md px-1.5 py-0.5 text-[10px] font-bold',
                  isLightTheme
                    ? filter === tab.key
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-muted/60 text-muted-foreground'
                    : filter === tab.key
                      ? 'bg-violet-500/15 text-violet-400'
                      : 'bg-muted/40 text-muted-foreground/60',
                )}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1">
            <Search
              className={cn(
                'absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2',
                'text-muted-foreground/60',
              )}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queries…"
              className={cn(
                'w-full rounded-lg border py-2 pl-9 pr-3 text-xs outline-none transition-colors',
                isLightTheme
                  ? 'border-border bg-card text-foreground/90 placeholder:text-muted-foreground/60 focus:border-primary/50 focus:ring-1 focus:ring-primary/20'
                  : 'border-border/60 bg-muted/60 text-foreground/90 placeholder-zinc-600 focus:border-violet-500/40 focus:ring-1 focus:ring-violet-500/20',
              )}
            />
          </div>
        </div>
      )}

      {/* Empty state */}
      {history.length === 0 && (
        <div className={cn(cardClass, 'py-16 text-center')}>
          <div
            className={cn(
              'mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl',
              'bg-muted/60',
            )}
          >
            <Clock className={cn('h-6 w-6', 'text-muted-foreground/60')} />
          </div>
          <p className={cn('text-sm font-medium', 'text-muted-foreground')}>No queries yet</p>
          <p className={cn('mt-1 text-xs', 'text-muted-foreground/60')}>
            Run some SQL in the{' '}
            <Link
              href="/sandbox"
              className={cn('text-emerald-400 hover:underline')}
            >
              sandbox
            </Link>
            {' '}to see your history here.
          </p>
        </div>
      )}

      {/* No filter results */}
      {history.length > 0 && filtered.length === 0 && (
        <div className={cn(cardClass, 'py-10 text-center')}>
          <p className={cn('text-sm', 'text-muted-foreground')}>No queries match your filters.</p>
        </div>
      )}

      {/* History entries */}
      {filtered.length > 0 && (
        <div className={cn(
          'divide-y rounded-xl border',
          isLightTheme
            ? 'divide-slate-200 border-border bg-card shadow-sm'
            : 'divide-zinc-800/50 border-border/50 bg-muted/60',
        )}>
          {filtered.map((entry, i) => (
            <HistoryEntryCard
              key={`${entry.timestamp}-${i}`}
              entry={entry}
              isExpanded={expandedIndex === i}
              isCopied={copiedIndex === i}
              isLightTheme={isLightTheme}
              onToggle={() => setExpandedIndex(expandedIndex === i ? null : i)}
              onCopy={() => handleCopy(entry.query, i)}
              onLoad={() => handleLoadInEditor(entry.query, entry.database)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HistoryEntryCard({
  entry,
  isExpanded,
  isCopied,
  isLightTheme,
  onToggle,
  onCopy,
  onLoad,
}: {
  entry: HistoryEntry;
  isExpanded: boolean;
  isCopied: boolean;
  isLightTheme: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onLoad: () => void;
}) {
  const database = entry.database || 'main';
  const statementResults = toStatementResults(entry);
  const hasResult = statementResults.some((statement) => statement.columns.length > 0);

  return (
    <div className={cn('transition-colors', isExpanded && ('bg-muted/10'))}>
      {/* Header row */}
      <div className="flex items-start gap-3 px-4 py-3">
        <button
          onClick={onToggle}
          className={cn(
            'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors',
            isLightTheme
              ? 'text-muted-foreground/60 hover:bg-muted/80 hover:text-foreground/80'
              : 'text-muted-foreground/60 hover:bg-muted/60 hover:text-muted-foreground',
          )}
        >
          {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        <div className="min-w-0 flex-1">
          {/* Query preview */}
          <div className="flex items-center gap-2">
            {entry.success ? (
              <CheckCircle2 className={cn('h-3.5 w-3.5 shrink-0', 'text-emerald-400')} />
            ) : (
              <XCircle className={cn('h-3.5 w-3.5 shrink-0', 'text-red-400')} />
            )}
            <button onClick={onLoad} className="min-w-0 flex-1 text-left" aria-label="Load query in editor">
              <code className={cn(
                'block font-mono text-[12px] leading-relaxed',
                'text-foreground/80',
                !isExpanded && 'line-clamp-2',
              )}>
                {entry.query}
              </code>
            </button>
          </div>

          {/* Meta row */}
          <div className="mt-1.5 flex items-center gap-3 pl-5">
            <span className={cn('flex items-center gap-1 text-[10px]', 'text-muted-foreground/60')}>
              <Clock className="h-2.5 w-2.5" />
              {new Date(entry.timestamp).toLocaleString()}
            </span>
            <span className={cn(
              'rounded px-1.5 py-0.5 text-[10px]',
              'bg-muted/70 text-muted-foreground/80',
            )}>
              {database}
            </span>
            {entry.result && (
              <>
                <span className={cn('text-[10px]', 'text-muted-foreground/80')}>·</span>
                <span className={cn('text-[10px]', 'text-muted-foreground/60')}>
                  {entry.result.executionTimeMs.toFixed(1)}ms
                </span>
              </>
            )}
            {hasResult && (
              <>
                <span className={cn('text-[10px]', 'text-muted-foreground/80')}>·</span>
                <span className={cn('text-[10px]', 'text-muted-foreground/60')}>
                  {entry.result.rowCount} row{entry.result.rowCount !== 1 ? 's' : ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={onCopy}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-md transition-colors',
              isLightTheme
                ? 'text-muted-foreground hover:bg-muted/80 hover:text-foreground/90'
                : 'text-muted-foreground/60 hover:bg-muted/60 hover:text-foreground/80',
            )}
            aria-label="Copy query"
          >
            {isCopied ? <Check className={cn('h-3.5 w-3.5', 'text-emerald-400')} /> : <Copy className="h-3.5 w-3.5" />}
          </button>
          <Link
            href="/sandbox"
            onClick={onLoad}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-md transition-colors',
              isLightTheme
                ? 'text-muted-foreground hover:bg-muted/80 hover:text-foreground/90'
                : 'text-muted-foreground/60 hover:bg-muted/60 hover:text-foreground/80',
            )}
            aria-label="Load query in editor"
          >
            <CornerDownLeft className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Expanded content */}
      {isExpanded && (
        <div className="px-4 pb-4 pl-[3.25rem]">
          <div className="space-y-3">
            {/* Full query */}
            <div className={cn(
              'rounded-lg border p-4',
              'border-border/60 bg-card/50',
            )}>
              <div className="mb-2 flex items-center gap-1.5">
                <CornerDownLeft className={cn('h-3 w-3', 'text-violet-400')} />
                <span className={cn('text-[10px] font-semibold uppercase tracking-wider', 'text-muted-foreground/60')}>
                  Full Query
                </span>
              </div>
              <pre className={cn('overflow-x-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed', 'text-foreground/80')}>
                {entry.query}
              </pre>
            </div>

            <StatementTabs statementResults={statementResults} isLightTheme={isLightTheme} />
          </div>
        </div>
      )}
    </div>
  );
}

function StatementTabs({ statementResults, isLightTheme }: { statementResults: HistoryStatementResult[]; isLightTheme: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = statementResults[Math.min(activeIndex, statementResults.length - 1)] ?? null;

  if (!active) return null;

  return (
    <div className={cn(
      'overflow-hidden rounded-lg border',
      'border-border/60',
    )}>
      {statementResults.length > 1 && (
        <div className={cn(
          'flex items-center gap-1 overflow-x-auto border-b px-2 py-1.5',
          'border-border/50 bg-muted/60',
        )}>
          {statementResults.map((statement, idx) => (
            <button
              key={`${idx}-${statement.statement}`}
              onClick={() => setActiveIndex(idx)}
              className={cn(
                'shrink-0 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors',
                isLightTheme
                  ? idx === activeIndex
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:border-border hover:text-foreground/80'
                  : idx === activeIndex
                    ? 'border-violet-500/40 bg-violet-500/15 text-violet-300'
                    : 'border-border/60 bg-muted/50 text-muted-foreground/80 hover:text-foreground/80',
              )}
            >
              S{idx + 1}
            </button>
          ))}
        </div>
      )}

      <div className={cn(
        'border-b px-3 py-2',
        'border-border/50 bg-muted/20',
      )}>
        <div className="flex items-center gap-1.5">
          <Table2 className={cn('h-3 w-3', 'text-emerald-400')} />
          <span className={cn('text-[10px] font-semibold uppercase tracking-wider', 'text-muted-foreground/60')}>
            {statementResults.length > 1 ? `Statement ${activeIndex + 1}` : 'Result'}
          </span>
          <span className={cn('ml-auto text-[10px]', 'text-muted-foreground/60')}>
            {active.executionTimeMs.toFixed(1)}ms
          </span>
        </div>
      </div>

      {active.error ? (
        <div className="p-2">
          <SqlErrorAlert
            error={active.error}
            details={active.errorDetails}
            compact
          />
        </div>
      ) : active.columns.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className={cn(
                'border-b',
                'border-border/50 bg-muted/50',
              )}>
                {active.columns.map((col) => (
                  <th
                    key={col}
                    className={cn(
                      'whitespace-nowrap px-3 py-2 text-left font-mono text-[10px] font-semibold uppercase tracking-wider',
                      'text-muted-foreground/80',
                    )}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.rows.map((row, ri) => (
                <tr
                  key={ri}
                  className={cn(
                    'border-b last:border-0 transition-colors',
                    'border-border/30 hover:bg-muted/20',
                  )}
                >
                  {active.columns.map((col) => (
                    <td
                      key={col}
                      className={cn(
                        'whitespace-nowrap px-3 py-1.5 font-mono',
                        'text-foreground/80',
                      )}
                    >
                      {row[col] === null || row[col] === undefined ? (
                        <span className={cn('italic', 'text-muted-foreground/80')}>NULL</span>
                      ) : (
                        String(row[col])
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={cn(
          'flex items-center gap-2 rounded-b-lg border-t px-4 py-3',
          'border-border/60 bg-emerald-500/5',
        )}>
          <CheckCircle2 className={cn('h-3.5 w-3.5 shrink-0', 'text-emerald-400')} />
          <span className={cn('text-[11px]', 'text-emerald-400')}>
            {active.rowCount > 0 ? `${active.rowCount} row(s) affected` : 'Query executed successfully'}
          </span>
        </div>
      )}
    </div>
  );
}
