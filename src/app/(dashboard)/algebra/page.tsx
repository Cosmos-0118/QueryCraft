'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useAlgebraStore } from '@/features/algebra/store';
import { useLoadingStore } from '@/shared/ui/loading/store';
import { useSqlEngine } from '@/features/sandbox/hooks/use-sql-engine';
import { parse, algebraToSQL } from '@/features/algebra/lib/parser';
import { evaluateAlgebra, buildContext } from '@/features/algebra/lib/evaluator';
import type { StepResult } from '@/features/algebra/lib/evaluator';
import { AlgebraInput } from '@/features/algebra/components/algebra-input';
import { ExpressionTree } from '@/features/algebra/components/expression-tree';
import { IntermediateResult } from '@/features/algebra/components/intermediate-result';
import { AlgebraToSql } from '@/features/algebra/components/algebra-to-sql';
import { ExpressionHighlight } from '@/features/algebra/components/expression-highlight';
import { StartPanel } from '@/features/algebra/components/start-panel';
import { TableBrowser } from '@/features/algebra/components/table-browser';
import { CreateTableModal } from '@/features/algebra/components/create-table-modal';
import { SchemaBrowser } from '@/features/sandbox/components/schema-browser';
import { ToolbarMenu, MenuItem, MenuLabel, MenuDivider, toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { DatabaseMenu, ImportSqlDialog, PanelToggle } from '@/features/sandbox/components/workspace-controls';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import { toast } from '@/shared/ui/toast/toast';
import { cn } from '@/shared/lib/cn';
import type { QueryResult } from '@/types/database';
import {
  BookOpen,
  ClipboardPaste,
  Code2,
  Ellipsis,
  Eraser,
  Eye,
  GitBranch,
  History,
  Play,
  Plus,
  RotateCcw,
  Table2,
} from 'lucide-react';

const EXAMPLES: Record<string, Array<{ label: string; expr: string }>> = {
  university: [
    { label: 'Select high GPA', expr: 'σ[gpa > 3.5](students)' },
    { label: 'Filter + project', expr: 'π[name](σ[gpa > 3.5](students))' },
    { label: 'Natural join', expr: 'students ⋈ enrollments' },
    { label: 'Left join', expr: 'students ⟕ enrollments' },
    { label: 'Intersection', expr: 'π[dept](students) ∩ π[name](departments)' },
    { label: 'Sort by GPA', expr: 'τ[gpa DESC](students)' },
    { label: 'Count by dept', expr: 'γ[department_id; COUNT(*) AS total](students)' },
  ],
  banking: [
    { label: 'High balance', expr: 'σ[balance > 5000](accounts)' },
    { label: 'Customer contacts', expr: 'π[name, email](customers)' },
    { label: 'Customers ⋈ Accounts', expr: 'customers ⋈ accounts' },
    { label: 'Anti-join', expr: 'customers ▷ accounts' },
    { label: 'Sum balances', expr: 'γ[customer_id; SUM(balance) AS total](accounts)' },
  ],
  credentia: [
    { label: 'All students', expr: 'σ[role = "STUDENT"](users)' },
    { label: 'Student contacts', expr: 'π[name, email](users)' },
    { label: 'Student ↔ info join', expr: 'users ⋈ student_info' },
    { label: 'Class enrollments', expr: 'classes ⋈ class_enrollment' },
    { label: 'Achievements per student', expr: 'γ[studentId; COUNT(*) AS total](achievements)' },
  ],
};

const subscribeNoop = () => () => {};
const detectMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

export default function AlgebraPage() {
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
  const store = useAlgebraStore();
  const { start: startLoading, stop: stopLoading } = useLoadingStore();
  const isMac = useSyncExternalStore(subscribeNoop, detectMac, () => false);

  const [browserOpen, setBrowserOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // The tree and SQL are study aids: hidden until asked for, so results stay uncluttered.
  const [showTree, setShowTree] = useState(false);
  const [showSql, setShowSql] = useState(false);
  const [inputFocusRequestKey, setInputFocusRequestKey] = useState(0);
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

  // Restore algebra's preferred database when the engine becomes ready.
  useEffect(() => {
    if (!isReady) return;
    const preferred = store.selectedDatabase;
    if (preferred && preferred !== activeDatabase) {
      const result = switchDatabase(preferred);
      if (result.error) store.setSelectedDatabase(activeDatabase);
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
    await runWithActionLoading('Clearing expression and output…', () => store.clear());
    toast.success('Expression and output cleared');
  }, [runWithActionLoading, store]);

  const handleReset = useCallback(async () => {
    await runWithActionLoading('Resetting algebra workspace…', () => {
      reset();
      store.clear();
      store.clearHistory();
      setImportOpen(false);
    });
    toast.success('Workspace reset', { description: 'Databases and history are back to their initial state.' });
  }, [reset, runWithActionLoading, store]);

  const handleEvaluate = useCallback(() => {
    const expression = store.expression;
    if (!expression.trim()) {
      focusInput();
      return;
    }

    store.setError(null);
    try {
      const tree = parse(expression);
      const sql = algebraToSQL(tree);

      const tableData: Record<string, QueryResult> = {};
      for (const t of tables) {
        tableData[t.name] = execute(`SELECT * FROM "${t.name}"`);
      }
      const steps: StepResult[] = [];
      evaluateAlgebra(tree, buildContext(tableData), steps);

      store.setParsedTree(tree);
      store.setSqlEquivalent(sql);
      store.setSteps(steps);
      store.setActiveStepIndex(steps.length - 1);

      const finalResult = steps[steps.length - 1]?.result;
      store.addToHistory({
        expression,
        success: true,
        sqlEquivalent: sql,
        stepCount: steps.length,
        result: finalResult
          ? { columns: finalResult.columns, rows: finalResult.rows.slice(0, 50), rowCount: finalResult.rows.length }
          : undefined,
      });
      triggerInputFeedback('success');
      store.setExpression('');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Drop the previous output so the error is not read against stale results.
      store.setParsedTree(null);
      store.setSteps([]);
      store.setSqlEquivalent('');
      store.setError(message);
      store.addToHistory({ expression, success: false, sqlEquivalent: '', stepCount: 0, error: message });
      triggerInputFeedback('error');
    }
  }, [store, tables, execute, triggerInputFeedback]);

  const insertIntoExpression = useCallback(
    (text: string) => {
      const current = store.expression;
      const spacer = current && !/[\s(]$/.test(current) ? ' ' : '';
      store.setExpression(current + spacer + text);
      focusInput();
    },
    [store],
  );

  const handleImport = useCallback(
    (sql: string) => {
      const res = loadSQL(sql);
      if (res.error) return res;
      toast.success('SQL imported', { description: `Tables are ready in ${activeDatabase}.` });
    },
    [loadSQL, activeDatabase],
  );

  const steps = store.steps;
  const finalStep = steps[steps.length - 1];
  const hasOutput = Boolean(store.parsedTree) || Boolean(store.error);
  const lastExpression = store.history[0]?.expression ?? '';
  const historyCount = store.history.length;
  const finalRows = finalStep?.result.rows.length ?? 0;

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
                        insertIntoExpression(name);
                        close();
                      }}
                      queryTitle={(name) => `Insert ${name} into the expression`}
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
                panelClassName="w-80"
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
              <Link href="/algebra/history" title="Expression history" className={toolbarButtonClass()}>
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
          <AlgebraInput
            value={store.expression}
            onChange={store.setExpression}
            onEvaluate={handleEvaluate}
            tables={tables}
            tableNames={tables.map((t) => t.name)}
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
                      store.error ? 'bg-red-500/12 text-red-300' : 'bg-green-500/12 text-green-300',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', store.error ? 'bg-red-500' : 'bg-green-500')} />
                    {store.error ? 'Failed' : 'Success'}
                  </span>
                  {lastExpression && (
                    <ExpressionHighlight expr={lastExpression} className="min-w-0 truncate text-xs" />
                  )}
                </div>
                {!store.error && (
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {steps.length} step{steps.length === 1 ? '' : 's'} &middot;{' '}
                      <span className="text-blue-300">{finalRows}</span> row{finalRows === 1 ? '' : 's'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <PanelToggle
                        active={showTree}
                        onClick={() => setShowTree((v) => !v)}
                        icon={<GitBranch size={13} />}
                        label="Tree"
                      />
                      <PanelToggle
                        active={showSql}
                        onClick={() => setShowSql((v) => !v)}
                        icon={<Code2 size={13} />}
                        label="SQL"
                      />
                    </div>
                  </div>
                )}
              </div>

              {store.error && <SqlErrorAlert error={store.error} title="Invalid expression" />}

              {store.parsedTree && (showTree || showSql) && (
                <div
                  className={cn(
                    'grid grid-cols-1 gap-4',
                    showTree && showSql && 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
                  )}
                >
                  {showTree && (
                    <ExpressionTree
                      tree={store.parsedTree}
                      activeNodeId={steps[store.activeStepIndex]?.node.id}
                      onNodeClick={(id) => {
                        const idx = steps.findIndex((s) => s.node.id === id);
                        if (idx >= 0) store.setActiveStepIndex(idx);
                      }}
                    />
                  )}
                  {showSql && <AlgebraToSql sql={store.sqlEquivalent} />}
                </div>
              )}

              {steps.length > 0 && (
                <IntermediateResult
                  steps={steps}
                  activeIndex={store.activeStepIndex}
                  onSelect={store.setActiveStepIndex}
                />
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
