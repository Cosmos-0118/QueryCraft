'use client';

import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSandboxStore } from '@/features/sandbox/store';
import type { HistoryEntry } from '@/features/sandbox/store';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import { ResultPanel } from '@/shared/ui/query-results/result-panel';
import { SqlHighlight, SqlKindBadge } from '@/shared/ui/sql/sql-display';
import { toast } from '@/shared/ui/toast/toast';
import { toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Database,
  History,
  OctagonX,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';

type StatementResult = NonNullable<HistoryEntry['result']['statementResults']>[number];
type Filter = 'all' | 'success' | 'error';

function toStatementResults(entry: HistoryEntry): StatementResult[] {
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

/** One-line preview without comments, so a leading `-- note` doesn't swallow the query. */
function previewOf(sql: string): string {
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return withoutComments || sql.replace(/\s+/g, ' ').trim();
}

function dayLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

const timeFormat = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

const formatMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(1)}ms`);

export default function HistoryPage() {
  const router = useRouter();
  const store = useSandboxStore();
  const history = store.queryHistory;

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const successCount = history.filter((e) => e.success).length;
  const errorCount = history.length - successCount;

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const result: Array<{ label: string; items: Array<{ key: string; entry: HistoryEntry }> }> = [];
    history.forEach((entry, i) => {
      if (filter === 'success' && !entry.success) return;
      if (filter === 'error' && entry.success) return;
      if (
        needle &&
        !entry.query.toLowerCase().includes(needle) &&
        !(entry.database || '').toLowerCase().includes(needle)
      ) {
        return;
      }
      const label = dayLabel(entry.timestamp);
      const item = { key: `${entry.timestamp}-${i}`, entry };
      const last = result[result.length - 1];
      if (last && last.label === label) last.items.push(item);
      else result.push({ label, items: [item] });
    });
    return result;
  }, [history, filter, search]);

  const handleCopy = (query: string, key: string) => {
    void navigator.clipboard?.writeText(query);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1400);
  };

  const handleOpen = (entry: HistoryEntry) => {
    store.setQuery(entry.query);
    store.setPendingDatabase(entry.database && entry.database.trim() ? entry.database : 'main');
    router.push('/sandbox');
  };

  const handleClear = () => {
    const previous = history;
    store.clearHistory();
    setExpandedKey(null);
    toast.success('History cleared', {
      description: `${previous.length} quer${previous.length === 1 ? 'y' : 'ies'} removed`,
      duration: 6000,
      action: { label: 'Undo', onClick: () => useSandboxStore.setState({ queryHistory: previous }) },
    });
  };

  const tabs: Array<{ key: Filter; label: string; count: number; dot?: string }> = [
    { key: 'all', label: 'All', count: history.length },
    { key: 'success', label: 'Succeeded', count: successCount, dot: 'bg-green-500' },
    { key: 'error', label: 'Failed', count: errorCount, dot: 'bg-red-500' },
  ];

  return (
    <div className="flex min-h-full flex-col">
      {/* Toolbar */}
      <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6 lg:px-10">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-2">
          <Link href="/sandbox" className={toolbarButtonClass()} title="Back to sandbox">
            <ArrowLeft size={14} className="shrink-0" />
            <span className="hidden sm:inline">Sandbox</span>
          </Link>

          <div className="relative min-w-[12rem] flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/70"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search queries or databases"
              aria-label="Search history"
              className="qc-field h-9 w-full rounded-lg py-1.5 pl-9 pr-8 text-[13px] outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div role="tablist" className="flex h-9 items-center gap-0.5 rounded-lg border border-border bg-card p-0.5">
            {tabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={cn(
                    'inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                    active ? 'bg-surface-active text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.dot && <span className={cn('h-1.5 w-1.5 rounded-full', tab.dot)} />}
                  {tab.label}
                  <span className="text-[11px] tabular-nums text-muted-foreground">{tab.count}</span>
                </button>
              );
            })}
          </div>

          {history.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-500/25 px-3 text-[13px] font-medium text-red-300 transition-colors hover:bg-red-500/10"
            >
              <Trash2 size={14} />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* List */}
      <div className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        {history.length === 0 ? (
          <EmptyState
            icon={<History size={22} className="text-violet-400" />}
            title="No queries yet"
            body={
              <>
                Queries you run in the{' '}
                <Link href="/sandbox" className="font-medium text-primary hover:underline">
                  sandbox
                </Link>{' '}
                show up here.
              </>
            }
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<Search size={22} className="text-muted-foreground" />}
            title="No matching queries"
            body="Try a different search or filter."
          />
        ) : (
          <div className="space-y-8">
            {groups.map((group) => (
              <section key={group.label}>
                <div className="mb-3 flex items-center gap-2 px-1">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">
                    {group.label}
                  </h2>
                  <span className="text-xs tabular-nums text-[color:var(--dim-foreground)]">{group.items.length}</span>
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                  {group.items.map(({ key, entry }) => (
                    <HistoryRow
                      key={key}
                      entry={entry}
                      expanded={expandedKey === key}
                      copied={copiedKey === key}
                      onToggle={() => setExpandedKey(expandedKey === key ? null : key)}
                      onCopy={() => handleCopy(entry.query, key)}
                      onOpen={() => handleOpen(entry)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ icon, title, body }: { icon: ReactNode; title: string; body: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-6 py-20 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-muted">{icon}</div>
      <p className="text-[15px] font-medium text-foreground">{title}</p>
      <p className="mt-1 text-[13px] text-muted-foreground">{body}</p>
    </div>
  );
}

function HistoryRow({
  entry,
  expanded,
  copied,
  onToggle,
  onCopy,
  onOpen,
}: {
  entry: HistoryEntry;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onOpen: () => void;
}) {
  const statements = toStatementResults(entry);
  const returnedRows = statements.some((s) => s.columns.length > 0);
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const outcome = !entry.success ? (
    <span className="truncate text-red-300" title={entry.result.errorDetails?.title ?? entry.result.error}>
      {entry.result.errorDetails?.title ?? 'Failed'}
    </span>
  ) : returnedRows ? (
    <span className="tabular-nums text-blue-300">
      {entry.result.rowCount} row{entry.result.rowCount === 1 ? '' : 's'}
    </span>
  ) : (
    <span className="text-green-300">{statements.length > 1 ? `${statements.length} statements` : 'OK'}</span>
  );

  return (
    <div className={cn('group relative transition-colors', expanded ? 'bg-surface-soft' : 'hover:bg-surface-hover/50')}>
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 left-0 w-[3px] transition-opacity',
          entry.success ? 'bg-green-500' : 'bg-red-500',
          expanded ? 'opacity-100' : 'opacity-0 group-hover:opacity-60',
        )}
      />

      {/* Summary: one line on md+, query over meta on small screens */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex cursor-pointer items-center gap-3 px-4 py-3.5 outline-none focus-visible:bg-surface-hover sm:px-5"
      >
        <ChevronRight
          size={15}
          className={cn('shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')}
        />
        {entry.success ? (
          <CheckCircle2 size={15} className="shrink-0 text-green-400" />
        ) : (
          <OctagonX size={15} className="shrink-0 text-red-400" />
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:items-center md:gap-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <SqlKindBadge sql={entry.query} />
            <SqlHighlight sql={previewOf(entry.query)} className="min-w-0 truncate text-[13px]" />
          </div>

          <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground md:gap-6">
            <span className="inline-flex min-w-0 items-center gap-1.5 md:w-32">
              <Database size={12} className="shrink-0 text-sky-400" />
              <span className="truncate font-mono">{entry.database || 'main'}</span>
            </span>
            <span className="min-w-0 md:w-32">{outcome}</span>
            <span className="font-mono tabular-nums md:w-16 md:text-right">
              {formatMs(entry.result.executionTimeMs)}
            </span>
            <span
              className="tabular-nums md:w-16 md:text-right"
              title={new Date(entry.timestamp).toLocaleString()}
            >
              {timeFormat(entry.timestamp)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={stop(onCopy)}
            title="Copy query"
            aria-label="Copy query"
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
          </button>
          <button
            type="button"
            onClick={stop(onOpen)}
            title="Open in editor"
            aria-label="Open in editor"
            className="rounded-md p-1.5 text-primary transition-colors hover:bg-primary/15"
          >
            <Play size={14} className="fill-current" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 px-4 pb-5 sm:pl-[4.25rem] sm:pr-5">
          <pre className="max-h-80 overflow-auto rounded-lg border border-border bg-[var(--sandbox-editor-bg)] px-4 py-3.5 text-[13px] leading-relaxed">
            <SqlHighlight sql={entry.query} className="whitespace-pre-wrap break-words" />
          </pre>
          <StatementResults statements={statements} />
        </div>
      )}
    </div>
  );
}

function StatementResults({ statements }: { statements: StatementResult[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = statements[Math.min(activeIndex, statements.length - 1)];
  if (!active) return null;

  return (
    <div className="space-y-2.5">
      {statements.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {statements.map((statement, idx) => (
            <button
              key={`${idx}-${statement.statement}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors',
                idx === activeIndex
                  ? 'border-primary/40 bg-primary/10 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', statement.error ? 'bg-red-500' : 'bg-green-500')} />
              <span className="font-mono tabular-nums">#{idx + 1}</span>
              <SqlKindBadge sql={statement.statement} className="h-4 px-1 text-[9px]" />
            </button>
          ))}
        </div>
      )}

      {active.error ? (
        <SqlErrorAlert error={active.error} details={active.errorDetails} compact />
      ) : active.columns.length > 0 ? (
        <ResultPanel
          columns={active.columns}
          rows={active.rows}
          rowCount={active.rowCount}
          executionTimeMs={active.executionTimeMs}
          compact
        />
      ) : (
        <div className="relative flex items-center gap-2.5 overflow-hidden rounded-lg border border-green-500/25 bg-green-500/[0.06] py-3 pl-4 pr-3 text-[13px]">
          <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-green-500" />
          <CheckCircle2 size={15} className="shrink-0 text-green-400" />
          <span className="text-muted-foreground">
            {active.rowCount > 0
              ? `${active.rowCount} row${active.rowCount === 1 ? '' : 's'} affected`
              : 'Executed successfully'}
          </span>
          <span className="ml-auto font-mono text-[11px] tabular-nums text-[color:var(--dim-foreground)]">
            {formatMs(active.executionTimeMs)}
          </span>
        </div>
      )}
    </div>
  );
}
