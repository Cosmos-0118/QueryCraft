'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useSqlEngine } from '@/features/sandbox/hooks/use-sql-engine';
import { useTrcStore } from '@/features/tuple-calculus/store';
import { useLoadingStore } from '@/shared/ui/loading/store';
import { tupleCalculusToSQL } from '@/features/tuple-calculus/lib/tuple-calculus';
import { TupleCalculusInput } from '@/features/tuple-calculus/components/tuple-calculus-input';
import { AlgebraToSql } from '@/features/algebra/components/algebra-to-sql';
import { ExpressionHighlight } from '@/features/algebra/components/expression-highlight';
import { StartPanel } from '@/features/algebra/components/start-panel';
import { TableBrowser } from '@/features/algebra/components/table-browser';
import { CreateTableModal } from '@/features/algebra/components/create-table-modal';
import { SchemaBrowser } from '@/features/sandbox/components/schema-browser';
import { ToolbarMenu, MenuItem, MenuLabel, MenuDivider, toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { DatabaseMenu, ImportSqlDialog, PanelToggle } from '@/features/sandbox/components/workspace-controls';
import { ResultPanel } from '@/shared/ui/query-results/result-panel';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import { toast } from '@/shared/ui/toast/toast';
import { cn } from '@/shared/lib/cn';
import type { QueryResult } from '@/types/database';
import {
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Ellipsis,
  Eraser,
  Eye,
  History,
  Play,
  Plus,
  RotateCcw,
  Table2,
} from 'lucide-react';

const EXAMPLES: Record<string, Array<{ label: string; expr: string }>> = {
  university: [
    { label: 'All students', expr: '{ t | students(t) }' },
    { label: 'High GPA names', expr: '{ <t.name, t.gpa> | students(t) ∧ t.gpa > 3.6 }' },
    { label: 'Students with enrollments', expr: '{ t | students(t) ∧ ∃e (enrollments(e) ∧ e.student_id = t.id) }' },
    {
      label: 'Students in all departments',
      expr: '{ t | students(t) ∧ ∀d (departments(d) ∨ d.id = t.department_id) }',
    },
  ],
  banking: [
    { label: 'All accounts', expr: '{ a | accounts(a) }' },
    { label: 'Large balances', expr: '{ <a.account_id, a.balance> | accounts(a) ∧ a.balance > 5000 }' },
    { label: 'Customers with account', expr: '{ c | customers(c) ∧ ∃a (accounts(a) ∧ a.customer_id = c.customer_id) }' },
  ],
  credentia: [
    { label: 'All users', expr: '{ u | users(u) }' },
    { label: 'Faculty users', expr: '{ <u.name, u.email> | users(u) ∧ u.role = "FACULTY" }' },
    { label: 'Students with classes', expr: '{ s | student_info(s) ∧ ∃e (class_enrollment(e) ∧ e.studentId = s.id) }' },
    {
      label: 'Students with achievements',
      expr: '{ s | student_info(s) ∧ ∃a (achievements(a) ∧ a.studentId = s.id) }',
    },
  ],
};

const subscribeNoop = () => () => {};
const detectMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

export default function TupleCalculusPage() {
  const {
    isReady,
    execute,
    loadSQL,
    reset,
    tables,
    refreshTables,
    databases,
    activeDatabase,
    switchDatabase,
    seedDatasets,
  } = useSqlEngine();
  const store = useTrcStore();
  const { start: startLoading, stop: stopLoading } = useLoadingStore();
  const isMac = useSyncExternalStore(subscribeNoop, detectMac, () => false);

  const [browserOpen, setBrowserOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // The generated SQL is a study aid: hidden until asked for, so results stay uncluttered.
  const [showSql, setShowSql] = useState(false);
  const [inputFocusRequestKey, setInputFocusRequestKey] = useState(0);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [inputFeedback, setInputFeedback] = useState<'idle' | 'success' | 'error'>('idle');
  const feedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const seedDatasetNames = useMemo(
    () => new Set(seedDatasets.map((dataset) => dataset.name.toLowerCase())),
    [seedDatasets],
  );
  const examples = EXAMPLES[activeDatabase.toLowerCase()] ?? EXAMPLES.university;

  const triggerInputFeedback = useCallback((feedback: 'success' | 'error') => {
    if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
    setInputFeedback(feedback);
    feedbackTimeoutRef.current = setTimeout(() => {
      setInputFeedback('idle');
      feedbackTimeoutRef.current = null;
    }, 700);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
    };
  }, []);

  // Restore the TRC's preferred database when the engine becomes ready.
  useEffect(() => {
    if (!isReady) return;
    const preferred = store.selectedDatabase;
    if (preferred && preferred !== activeDatabase) {
      const res = switchDatabase(preferred);
      if (res.error) store.setSelectedDatabase(activeDatabase);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  // Keep the store's selectedDatabase in sync whenever the engine's active database changes.
  useEffect(() => {
    if (isReady && activeDatabase) store.setSelectedDatabase(activeDatabase);
  }, [isReady, activeDatabase, store]);

  const focusInput = () => setInputFocusRequestKey((key) => key + 1);

  const handleSwitchDatabase = useCallback(
    (name: string) => {
      const res = switchDatabase(name);
      if (res.error) {
        toast.error("Couldn't switch database", { description: res.error });
        return;
      }
      toast.success(`Switched to ${name}`);
    },
    [switchDatabase],
  );

  const handleCreateDatabase = useCallback(
    (name: string) => {
      const created = execute(`CREATE DATABASE IF NOT EXISTS "${name}"`);
      if (created.error) return created.error;
      const switched = switchDatabase(name);
      if (switched.error) return switched.error;
      toast.success(`Created ${name}`, { description: 'Add tables with Create table or Import SQL.' });
      return null;
    },
    [execute, switchDatabase],
  );

  const runWithActionLoading = useCallback(
    async (message: string, action: () => void) => {
      startLoading(message);
      try {
        action();
        await new Promise((resolve) => setTimeout(resolve, 420));
      } finally {
        stopLoading();
      }
    },
    [startLoading, stopLoading],
  );

  const handleClear = useCallback(async () => {
    await runWithActionLoading('Clearing expression and output…', () => {
      store.clear();
      setResult(null);
    });
    toast.success('Expression and output cleared');
  }, [runWithActionLoading, store]);

  const handleReset = useCallback(async () => {
    await runWithActionLoading('Resetting tuple calculus workspace…', () => {
      reset();
      store.clear();
      store.clearHistory();
      setResult(null);
      setImportOpen(false);
    });
    toast.success('Workspace reset', { description: 'Databases and history are back to their initial state.' });
  }, [reset, runWithActionLoading, store]);

  const handleEvaluate = useCallback(() => {
    const expr = store.expression.trim();
    if (!expr) {
      focusInput();
      return;
    }

    store.setError(null);
    try {
      const sql = tupleCalculusToSQL(expr);
      store.setSqlEquivalent(sql);
      const res = execute(sql);
      setResult(res);

      if (res.error) {
        store.addToHistory({ expression: expr, success: false, sqlEquivalent: sql, error: res.error });
        triggerInputFeedback('error');
        return;
      }

      store.addToHistory({
        expression: expr,
        success: true,
        sqlEquivalent: sql,
        result: {
          columns: res.columns,
          rows: res.rows.slice(0, 50),
          rowCount: res.rowCount,
          executionTimeMs: res.executionTimeMs,
        },
      });
      triggerInputFeedback('success');
      store.setExpression('');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setResult(null);
      store.setSqlEquivalent('');
      store.setError(message);
      store.addToHistory({ expression: expr, success: false, sqlEquivalent: '', error: message });
      triggerInputFeedback('error');
    }
  }, [execute, store, triggerInputFeedback]);

  const handleImport = useCallback(
    (sql: string) => {
      const res = loadSQL(sql);
      if (res.error) return res;
      toast.success('SQL imported', { description: `Tables are ready in ${activeDatabase}.` });
    },
    [loadSQL, activeDatabase],
  );

  const historyCount = store.history.length;
  const lastExpression = store.history[0]?.expression ?? '';
  const failed = Boolean(store.error || result?.error);
  const hasOutput = Boolean(result) || Boolean(store.error);

  return (
    <>
      <div className="qc-sandbox-page flex min-h-full flex-col">
        {/* Toolbar */}
        <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <DatabaseMenu
              databases={databases}
              activeDatabase={activeDatabase}
              systemDatabases={seedDatasetNames}
              disabled={!isReady}
              onSwitch={handleSwitchDatabase}
              onCreate={handleCreateDatabase}
            />

            <div className="ml-auto flex items-center gap-2">
              {/* Tables */}
              <ToolbarMenu
                title="Tables"
                align="end"
                disabled={!isReady}
                panelClassName="flex max-h-[min(32rem,70vh)] w-80 flex-col"
                trigger={
                  <>
                    <Table2 size={14} className="shrink-0 text-cyan-400" />
                    <span className="hidden md:inline">Tables</span>
                    <span className="rounded-full bg-cyan-500/15 px-1.5 text-[11px] font-semibold tabular-nums text-cyan-300">
                      {tables.length}
                    </span>
                  </>
                }
              >
                {(close) => (
                  <>
                    <MenuLabel>Relations</MenuLabel>
                    <SchemaBrowser
                      tables={tables}
                      onQueryTable={(name) => {
                        store.setExpression(`{ t | ${name}(t) }`);
                        focusInput();
                        close();
                      }}
                      queryTitle={(name) => `{ t | ${name}(t) }`}
                      className="min-h-0 flex-1"
                    />
                  </>
                )}
              </ToolbarMenu>

              {/* Examples */}
              <ToolbarMenu
                title="Examples"
                align="end"
                disabled={!isReady}
                panelClassName="w-[22rem]"
                trigger={
                  <>
                    <BookOpen size={14} className="shrink-0 text-amber-400" />
                    <span className="hidden md:inline">Examples</span>
                  </>
                }
              >
                {(close) => (
                  <>
                    <MenuLabel>Try an expression</MenuLabel>
                    {examples.map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          store.setExpression(ex.expr);
                          focusInput();
                          close();
                        }}
                        className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
                      >
                        <span className="text-[13px] text-foreground/90">{ex.label}</span>
                        <ExpressionHighlight expr={ex.expr} className="w-full truncate text-xs" />
                      </button>
                    ))}
                  </>
                )}
              </ToolbarMenu>

              {/* History */}
              <Link href="/tuple-calculus/history" title="Expression history" className={toolbarButtonClass()}>
                <History size={14} className="shrink-0 text-violet-400" />
                <span className="hidden md:inline">History</span>
                {historyCount > 0 && (
                  <span className="rounded-full bg-violet-500/15 px-1.5 text-[11px] font-semibold tabular-nums text-violet-300">
                    {historyCount}
                  </span>
                )}
              </Link>

              {/* More actions */}
              <ToolbarMenu
                title="More actions"
                align="end"
                chevron={false}
                triggerClassName="w-9 justify-center px-0"
                trigger={<Ellipsis size={16} />}
              >
                {(close) => (
                  <>
                    <MenuItem
                      icon={<Plus size={14} />}
                      iconClassName="text-green-400"
                      label="Create table"
                      disabled={!isReady}
                      onClick={() => {
                        close();
                        setCreateOpen(true);
                      }}
                    />
                    <MenuItem
                      icon={<ClipboardPaste size={14} />}
                      iconClassName="text-blue-400"
                      label="Import SQL"
                      disabled={!isReady}
                      onClick={() => {
                        close();
                        setImportOpen(true);
                      }}
                    />
                    <MenuItem
                      icon={<Eye size={14} />}
                      iconClassName="text-cyan-400"
                      label="Browse table data"
                      disabled={tables.length === 0}
                      onClick={() => {
                        close();
                        setBrowserOpen(true);
                      }}
                    />
                    <MenuDivider />
                    <MenuItem
                      icon={<Eraser size={14} />}
                      label="Clear expression & output"
                      onClick={() => {
                        close();
                        void handleClear();
                      }}
                    />
                    <MenuItem
                      icon={<RotateCcw size={14} />}
                      label="Reset workspace"
                      danger
                      onClick={() => {
                        close();
                        void handleReset();
                      }}
                    />
                  </>
                )}
              </ToolbarMenu>

              <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

              <button
                type="button"
                onClick={handleEvaluate}
                disabled={!isReady}
                title={`Evaluate (${isMac ? '⌘' : 'Ctrl'}+Enter)`}
                className="qc-sandbox-run-btn inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-all duration-200"
              >
                <Play size={14} className={isReady ? 'fill-current' : 'animate-pulse'} />
                {isReady ? 'Evaluate' : 'Starting…'}
                <kbd className="hidden font-mono text-[11px] font-medium opacity-70 sm:inline">
                  {isMac ? '⌘' : 'Ctrl'} ↵
                </kbd>
              </button>
            </div>
          </div>
        </div>

        {/* Workspace */}
        <div className="flex flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
          <TupleCalculusInput
            value={store.expression}
            onChange={store.setExpression}
            onEvaluate={handleEvaluate}
            tables={tables}
            historyExpressions={store.history.map((entry) => entry.expression)}
            executionFeedback={inputFeedback}
            focusRequestKey={inputFocusRequestKey}
          />

          {hasOutput ? (
            <section className="flex flex-col gap-3">
              <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">
                    Result
                  </h2>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                      failed ? 'bg-red-500/12 text-red-300' : 'bg-green-500/12 text-green-300',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', failed ? 'bg-red-500' : 'bg-green-500')} />
                    {failed ? 'Failed' : 'Success'}
                  </span>
                  {lastExpression && (
                    <ExpressionHighlight expr={lastExpression} className="min-w-0 truncate text-xs" />
                  )}
                </div>
                {store.sqlEquivalent && (
                  <PanelToggle
                    active={showSql}
                    onClick={() => setShowSql((v) => !v)}
                    icon={<Code2 size={13} />}
                    label="SQL"
                  />
                )}
              </div>

              {store.error && <SqlErrorAlert error={store.error} title="Invalid expression" />}
              {result?.error && <SqlErrorAlert error={result.error} details={result.errorDetails} />}

              {showSql && store.sqlEquivalent && <AlgebraToSql sql={store.sqlEquivalent} />}

              {result && !result.error && result.columns.length > 0 && (
                <ResultPanel
                  columns={result.columns}
                  rows={result.rows}
                  rowCount={result.rowCount}
                  executionTimeMs={result.executionTimeMs}
                  scrollMode="page"
                />
              )}

              {result && !result.error && result.columns.length === 0 && (
                <div className="relative flex items-center gap-3 overflow-hidden rounded-lg border border-green-500/25 bg-green-500/[0.06] py-2.5 pl-4 pr-3 text-[13px]">
                  <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-green-500" />
                  <CheckCircle2 size={15} className="shrink-0 text-green-400" />
                  <span className="text-muted-foreground">No tuples satisfy the formula.</span>
                  <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--dim-foreground)]">
                    {result.executionTimeMs.toFixed(1)}ms
                  </span>
                </div>
              )}
            </section>
          ) : (
            isReady && (
              <StartPanel
                hasTables={tables.length > 0}
                database={activeDatabase}
                examples={examples}
                onPick={(expr) => {
                  store.setExpression(expr);
                  focusInput();
                }}
                onCreateTable={() => setCreateOpen(true)}
                onImport={() => setImportOpen(true)}
              />
            )
          )}
        </div>
      </div>

      <TableBrowser open={browserOpen} onClose={() => setBrowserOpen(false)} tables={tables} execute={execute} />
      <CreateTableModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        execute={execute}
        onCreated={() => {
          refreshTables();
          toast.success('Table created');
        }}
      />
      <ImportSqlDialog open={importOpen} onClose={() => setImportOpen(false)} onImport={handleImport} />
    </>
  );
}
