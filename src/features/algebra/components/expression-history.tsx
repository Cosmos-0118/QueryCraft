'use client';

import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Code2,
  Copy,
  History,
  OctagonX,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ResultPanel } from '@/shared/ui/query-results/result-panel';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import { toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { PanelToggle } from '@/features/sandbox/components/workspace-controls';
import { cn } from '@/shared/lib/cn';
import { ExpressionHighlight } from './expression-highlight';
import { AlgebraToSql } from './algebra-to-sql';

/*
 * History list shared by the relational algebra and tuple calculus pages. It
 * mirrors the SQL sandbox history: one aligned row per evaluation, grouped by
 * day, expanding to the full expression and its stored result.
 */

export interface ExpressionHistoryItem {
  expression: string;
  timestamp: number;
  success: boolean;
  sqlEquivalent: string;
  error?: string;
  result?: {
    columns: string[];
    rows: Record<string, unknown>[];
    rowCount: number;
    executionTimeMs?: number;
  };
}

type Filter = 'all' | 'success' | 'error';

interface ExpressionHistoryViewProps<T extends ExpressionHistoryItem> {
  items: T[];
  backHref: string;
  backLabel: string;
  /** Where evaluations come from, for the empty state ("Algebra workspace"). */
  sourceLabel: string;
  /** Short note in the meta column, e.g. "3 steps". */
  meta?: (item: T) => ReactNode;
  /** Optional chip before the expression, e.g. the root operator. */
  badge?: (item: T) => ReactNode;
  onOpen: (item: T) => void;
  onClear: () => void;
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

export function ExpressionHistoryView<T extends ExpressionHistoryItem>({
  items,
  backHref,
  backLabel,
  sourceLabel,
  meta,
  badge,
  onOpen,
  onClear,
}: ExpressionHistoryViewProps<T>) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');

  const successCount = items.filter((e) => e.success).length;
  const errorCount = items.length - successCount;

  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const result: Array<{ label: string; rows: Array<{ key: string; item: T }> }> = [];
    items.forEach((item, i) => {
      if (filter === 'success' && !item.success) return;
      if (filter === 'error' && item.success) return;
      if (needle && !item.expression.toLowerCase().includes(needle) && !item.sqlEquivalent.toLowerCase().includes(needle)) {
        return;
      }
      const label = dayLabel(item.timestamp);
      const row = { key: `${item.timestamp}-${i}`, item };
      const last = result[result.length - 1];
      if (last && last.label === label) last.rows.push(row);
      else result.push({ label, rows: [row] });
    });
    return result;
  }, [items, filter, search]);

  const handleCopy = (text: string, key: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1400);
  };

  const tabs: Array<{ key: Filter; label: string; count: number; dot?: string }> = [
    { key: 'all', label: 'All', count: items.length },
    { key: 'success', label: 'Succeeded', count: successCount, dot: 'bg-green-500' },
    { key: 'error', label: 'Failed', count: errorCount, dot: 'bg-red-500' },
  ];

  return (
    <div className="flex min-h-full flex-col">
      {/* Toolbar */}
      <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6 lg:px-10">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center gap-2">
          <Link href={backHref} className={toolbarButtonClass()} title={`Back to ${backLabel}`}>
            <ArrowLeft size={14} className="shrink-0" />
            <span className="hidden sm:inline">{backLabel}</span>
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
              placeholder="Search expressions or SQL"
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

          {items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setExpandedKey(null);
                onClear();
              }}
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
        {items.length === 0 ? (
          <EmptyState
            icon={<History size={22} className="text-violet-400" />}
            title="No expressions yet"
            body={
              <>
                Expressions you evaluate in the{' '}
                <Link href={backHref} className="font-medium text-primary hover:underline">
                  {sourceLabel}
                </Link>{' '}
                show up here.
              </>
            }
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<Search size={22} className="text-muted-foreground" />}
            title="No matching expressions"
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
                  <span className="text-xs tabular-nums text-[color:var(--dim-foreground)]">{group.rows.length}</span>
                </div>
                <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                  {group.rows.map(({ key, item }) => (
                    <HistoryRow
                      key={key}
                      item={item}
                      badge={badge?.(item)}
                      meta={meta?.(item)}
                      expanded={expandedKey === key}
                      copied={copiedKey === key}
                      onToggle={() => setExpandedKey(expandedKey === key ? null : key)}
                      onCopy={() => handleCopy(item.expression, key)}
                      onOpen={() => onOpen(item)}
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
  item,
  badge,
  meta,
  expanded,
  copied,
  onToggle,
  onCopy,
  onOpen,
}: {
  item: ExpressionHistoryItem;
  badge?: ReactNode;
  meta?: ReactNode;
  expanded: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
  onOpen: () => void;
}) {
  const [showSql, setShowSql] = useState(false);
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  const rowCount = item.result?.rowCount ?? 0;
  const outcome = !item.success ? (
    <span className="truncate text-red-300" title={item.error}>
      Failed
    </span>
  ) : item.result ? (
    <span className="tabular-nums text-blue-300">
      {rowCount} row{rowCount === 1 ? '' : 's'}
    </span>
  ) : (
    <span className="text-green-300">OK</span>
  );

  return (
    <div className={cn('group relative transition-colors', expanded ? 'bg-surface-soft' : 'hover:bg-surface-hover/50')}>
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 left-0 w-[3px] transition-opacity',
          item.success ? 'bg-green-500' : 'bg-red-500',
          expanded ? 'opacity-100' : 'opacity-0 group-hover:opacity-60',
        )}
      />

      {/* Summary: one line on md+, expression over meta on small screens */}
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
        {item.success ? (
          <CheckCircle2 size={15} className="shrink-0 text-green-400" />
        ) : (
          <OctagonX size={15} className="shrink-0 text-red-400" />
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:items-center md:gap-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {badge}
            <ExpressionHighlight expr={item.expression.replace(/\s+/g, ' ').trim()} className="min-w-0 truncate text-[13px]" />
          </div>

          <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground md:gap-6">
            <span className="min-w-0 md:w-24">{outcome}</span>
            <span className="font-mono tabular-nums md:w-20 md:text-right">{meta}</span>
            <span className="tabular-nums md:w-16 md:text-right" title={new Date(item.timestamp).toLocaleString()}>
              {timeFormat(item.timestamp)}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={stop(onCopy)}
            title="Copy expression"
            aria-label="Copy expression"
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
          <div className="flex items-start gap-3">
            <pre className="min-w-0 flex-1 overflow-auto rounded-lg border border-border bg-[var(--sandbox-editor-bg)] px-4 py-3.5 text-[13px] leading-relaxed">
              <ExpressionHighlight expr={item.expression} className="whitespace-pre-wrap break-words" />
            </pre>
            {item.sqlEquivalent && (
              <PanelToggle
                active={showSql}
                onClick={() => setShowSql((v) => !v)}
                icon={<Code2 size={13} />}
                label="SQL"
              />
            )}
          </div>

          {showSql && item.sqlEquivalent && <AlgebraToSql sql={item.sqlEquivalent} />}

          {item.error ? (
            <SqlErrorAlert error={item.error} title="Evaluation failed" compact />
          ) : item.result && item.result.columns.length > 0 ? (
            <>
              <ResultPanel
                columns={item.result.columns}
                rows={item.result.rows}
                rowCount={item.result.rowCount}
                executionTimeMs={item.result.executionTimeMs}
                compact
              />
              {item.result.rowCount > item.result.rows.length && (
                <p className="px-1 text-[11px] text-muted-foreground">
                  Showing the first {item.result.rows.length} of {item.result.rowCount} rows.
                </p>
              )}
            </>
          ) : (
            <div className="relative flex items-center gap-2.5 overflow-hidden rounded-lg border border-green-500/25 bg-green-500/[0.06] py-3 pl-4 pr-3 text-[13px]">
              <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-green-500" />
              <CheckCircle2 size={15} className="shrink-0 text-green-400" />
              <span className="text-muted-foreground">Evaluated successfully, no rows returned.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
