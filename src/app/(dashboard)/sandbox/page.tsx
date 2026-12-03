'use client';

import { useState, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useSqlEngine } from '@/features/sandbox/hooks/use-sql-engine';
import { useSandboxStore } from '@/features/sandbox/store';
import { useSessionPersistence } from '@/shared/hooks/use-session-persistence';
import { useLoadingStore } from '@/shared/ui/loading/store';
import { SqlEditor } from '@/features/sandbox/components/sql-editor';
import { SchemaBrowser } from '@/features/sandbox/components/schema-browser';
import {
  ToolbarMenu,
  MenuItem,
  MenuLabel,
  MenuDivider,
  toolbarButtonClass,
} from '@/features/sandbox/components/toolbar-menu';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toast/toast';
import { SqlKindBadge } from '@/shared/ui/sql/sql-display';

import { CreateTableModal } from '@/features/algebra/components/create-table-modal';
import { ResultPanel } from '@/shared/ui/query-results/result-panel';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import type { QueryResult, StatementQueryResult } from '@/types/database';
import {
  Database,
  UserRound,
  Shield,
  ScrollText,
  Play,
  Download,
  Plus,
  ClipboardPaste,
  RotateCcw,
  CheckCircle2,
  Table2,
  History,
  Zap,
  Repeat,
  Layers,
  Ellipsis,
  Eraser,
  Check,
  X,
} from 'lucide-react';
import Link from 'next/link';

const subscribeNoop = () => () => {};
const detectMac = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform);

export default function SandboxPage() {
  const {
    isReady,
    execute,
    loadSQL,
    reset,
    exportCSV,
    tables,
    refreshTables,
    databases,
    activeDatabase,
    switchDatabase,
    users,
    activeUser,
    switchUser,
    seedDatasets,
  } = useSqlEngine();
  const store = useSandboxStore();
  const { start: startLoading, stop: stopLoading } = useLoadingStore();
  const [result, setResult] = useState<QueryResult | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [importSql, setImportSql] = useState('');
  const [importErrorResult, setImportErrorResult] = useState<QueryResult | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [editorFocusRequestKey, setEditorFocusRequestKey] = useState(0);
  const [editorFeedback, setEditorFeedback] = useState<'idle' | 'success' | 'error'>('idle');
  const [showTriggersPanel, setShowTriggersPanel] = useState(false);
  const [triggerRows, setTriggerRows] = useState<Array<{ Trigger: string; Table: string; Statement: string }>>([]);
  const [triggerQueryError, setTriggerQueryError] = useState<string | null>(null);
  const [triggerQueryMs, setTriggerQueryMs] = useState<number | null>(null);
  const [showProceduresPanel, setShowProceduresPanel] = useState(false);
  const [procedureRows, setProcedureRows] = useState<Array<{ Db: string; Name: string; Type: string }>>([]);
  const [procedureQueryError, setProcedureQueryError] = useState<string | null>(null);
  const [procedureQueryMs, setProcedureQueryMs] = useState<number | null>(null);
  const [selectedProcedureName, setSelectedProcedureName] = useState<string | null>(null);
  const [selectedProcedureSql, setSelectedProcedureSql] = useState<string | null>(null);
  const [showCursorsPanel, setShowCursorsPanel] = useState(false);
  const [cursorRows, setCursorRows] = useState<
    Array<{ Db: string; Procedure: string; Cursor: string; Query: string }>
  >([]);
  const [cursorQueryError, setCursorQueryError] = useState<string | null>(null);
  const [cursorQueryMs, setCursorQueryMs] = useState<number | null>(null);
  const [selectedCursorName, setSelectedCursorName] = useState<string | null>(null);
  const [selectedCursorSql, setSelectedCursorSql] = useState<string | null>(null);
  const [showSecurityPanel, setShowSecurityPanel] = useState(false);

  const [selectedSecurityUser, setSelectedSecurityUser] = useState<string>('');
  const [grantsRows, setGrantsRows] = useState<string[]>([]);
  const [grantsQueryError, setGrantsQueryError] = useState<string | null>(null);
  const [grantsQueryMs, setGrantsQueryMs] = useState<number | null>(null);
  const feedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const seedDatasetNames = useMemo(
    () => new Set(seedDatasets.map((dataset) => dataset.name.toLowerCase())),
    [seedDatasets],
  );

  const triggerEditorFeedback = useCallback((feedback: 'success' | 'error') => {
    if (feedbackTimeoutRef.current) {
      clearTimeout(feedbackTimeoutRef.current);
    }
    setEditorFeedback(feedback);
    feedbackTimeoutRef.current = setTimeout(() => {
      setEditorFeedback('idle');
      feedbackTimeoutRef.current = null;
    }, 700);
  }, []);
  const isMac = useSyncExternalStore(subscribeNoop, detectMac, () => false);
  // Auto-save session
  const { save } = useSessionPersistence();
  useEffect(() => {
    save({ lastPage: 'sandbox' });
  }, [save]);

  useEffect(() => {
    return () => {
      if (feedbackTimeoutRef.current) {
        clearTimeout(feedbackTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!showTriggersPanel && !showProceduresPanel && !showCursorsPanel && !showSecurityPanel && !showImport) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowTriggersPanel(false);
        setShowProceduresPanel(false);
        setShowCursorsPanel(false);
        setShowSecurityPanel(false);
        setShowImport(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCursorsPanel, showProceduresPanel, showSecurityPanel, showTriggersPanel, showImport]);

  useEffect(() => {
    const pendingDatabase = store.pendingDatabase;
    if (!pendingDatabase || !isReady) return;

    const switched = switchDatabase(pendingDatabase);
    if (!switched.error) {
      store.setPendingDatabase(null);
      return;
    }

    const fallback = switchDatabase('main');
    if (!fallback.error) {
      store.setPendingDatabase(null);
    }
  }, [isReady, store, switchDatabase]);

  // Restore the sandbox's preferred database when the engine becomes ready.
  // The engine is now cached (shared singleton) so it may currently be set to
  // whatever database another feature last used.
  useEffect(() => {
    if (!isReady) return;
    // pendingDatabase takes priority (set by history "Load in Editor")
    if (store.pendingDatabase) return;
    const preferred = store.lastDatabase;
    if (preferred && preferred !== activeDatabase) {
      const result = switchDatabase(preferred);
      if (result.error) {
        // Fall back silently — the database may have been dropped
        store.setLastDatabase(activeDatabase);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  // Keep the store's lastDatabase in sync whenever the engine's active database changes
  useEffect(() => {
    if (isReady && activeDatabase) {
      store.setLastDatabase(activeDatabase);
    }
  }, [isReady, activeDatabase, store]);

  const loadTriggers = useCallback(() => {
    const triggerResult = execute('SHOW TRIGGERS;');
    if (triggerResult.error) {
      setTriggerRows([]);
      setTriggerQueryMs(null);
      setTriggerQueryError(triggerResult.error);
      return;
    }

    const rows = triggerResult.rows.map((row) => ({
      Trigger: String(row.Trigger ?? ''),
      Table: String(row.Table ?? ''),
      Statement: String(row.Statement ?? ''),
    }));

    setTriggerRows(rows);
    setTriggerQueryMs(triggerResult.executionTimeMs);
    setTriggerQueryError(null);
  }, [execute]);

  const loadProcedures = useCallback(() => {
    const procedureResult = execute('SHOW PROCEDURE STATUS;');
    if (procedureResult.error) {
      setProcedureRows([]);
      setProcedureQueryMs(null);
      setProcedureQueryError(procedureResult.error);
      return;
    }

    const rows = procedureResult.rows.map((row) => ({
      Db: String(row.Db ?? ''),
      Name: String(row.Name ?? ''),
      Type: String(row.Type ?? 'PROCEDURE'),
    }));

    setProcedureRows(rows);
    setProcedureQueryMs(procedureResult.executionTimeMs);
    setProcedureQueryError(null);
  }, [execute]);

  const loadCursors = useCallback(() => {
    const cursorResult = execute('SHOW CURSORS;');
    if (cursorResult.error) {
      setCursorRows([]);
      setCursorQueryMs(null);
      setCursorQueryError(cursorResult.error);
      return;
    }

    const rows = cursorResult.rows.map((row) => ({
      Db: String(row.Db ?? ''),
      Procedure: String(row.Procedure ?? ''),
      Cursor: String(row.Cursor ?? ''),
      Query: String(row.Query ?? ''),
    }));

    setCursorRows(rows);
    setCursorQueryMs(cursorResult.executionTimeMs);
    setCursorQueryError(null);
  }, [execute]);

  const handleExecute = useCallback(() => {
    const q = store.query.trim();
    if (!q) return;
    const res = loadSQL(q);
    setResult(res);
    store.setResults(res);

    // For large scripts (>4 statements), create separate history entries per statement
    const stmts = res.statementResults;
    if (stmts && stmts.length > 4) {
      for (const entry of stmts) {
        store.addToHistory(
          entry.statement,
          !entry.error,
          {
            columns: entry.columns,
            rows: entry.rows,
            rowCount: entry.rowCount,
            executionTimeMs: entry.executionTimeMs,
            error: entry.error,
            errorDetails: entry.errorDetails,
          },
          activeDatabase,
        );
      }
    } else {
      store.addToHistory(q, !res.error, res, activeDatabase);
    }

    triggerEditorFeedback(res.error ? 'error' : 'success');
    if (!res.error) {
      store.setQuery('');
    }

    // Auto-refresh side panels so newly created objects appear immediately
    loadTriggers();
    loadProcedures();
    loadCursors();
  }, [activeDatabase, loadSQL, store, triggerEditorFeedback, loadTriggers, loadProcedures, loadCursors]);

  const handleImportSQL = useCallback(() => {
    setImportErrorResult(null);
    const sql = importSql.trim();
    if (!sql) return;
    const res = loadSQL(sql);
    setResult(res);
    if (res.error) {
      setImportErrorResult(res);
      return;
    }
    setShowImport(false);
    setImportSql('');
    const importedCount = res.statementResults?.length ?? 1;
    toast.success('Import complete', {
      description: `${importedCount} statement${importedCount === 1 ? '' : 's'} executed`,
    });
    const tableMatch = sql.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/i);
    if (tableMatch) {
      store.setQuery(`SELECT * FROM "${tableMatch[1]}" LIMIT 20;`);
    }
    loadTriggers();
    loadProcedures();
    loadCursors();
  }, [importSql, loadSQL, store, loadTriggers, loadProcedures, loadCursors]);

  const handleExportCSV = useCallback(() => {
    if (!result || result.columns.length === 0) return;
    const csv = exportCSV(result);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'query-results.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Exported CSV', {
      description: `${result.rowCount} row${result.rowCount === 1 ? '' : 's'} saved to query-results.csv`,
    });
  }, [result, exportCSV]);

  const loadProcedureDefinition = useCallback(
    (proc: { Db: string; Name: string }) => {
      const qualifiedName = proc.Db ? `${proc.Db}.${proc.Name}` : proc.Name;
      const definitionResult = execute(`SHOW CREATE PROCEDURE ${qualifiedName};`);
      if (definitionResult.error) {
        setSelectedProcedureName(qualifiedName);
        setSelectedProcedureSql(`Error: ${definitionResult.error}`);
        return;
      }

      const row = definitionResult.rows[0] ?? {};
      const definition =
        (row['Create Procedure'] as string | undefined) ??
        (Object.entries(row).find(([key]) => key.toLowerCase().includes('create'))?.[1] as
          | string
          | undefined) ??
        '';

      setSelectedProcedureName(qualifiedName);
      setSelectedProcedureSql(String(definition));
    },
    [execute],
  );

  const loadCursorDefinition = useCallback(
    (cursor: { Procedure: string; Cursor: string }) => {
      const qualifiedName = `${cursor.Procedure}.${cursor.Cursor}`;
      const definitionResult = execute(`SHOW CREATE CURSOR ${qualifiedName};`);
      if (definitionResult.error) {
        setSelectedCursorName(qualifiedName);
        setSelectedCursorSql(`Error: ${definitionResult.error}`);
        return;
      }

      const row = definitionResult.rows[0] ?? {};
      const definition =
        (row['Create Cursor'] as string | undefined) ??
        (Object.entries(row).find(([key]) => key.toLowerCase().includes('create'))?.[1] as
          | string
          | undefined) ??
        '';

      setSelectedCursorName(qualifiedName);
      setSelectedCursorSql(String(definition));
    },
    [execute],
  );

  const toSqlUserSpec = useCallback((userDisplay: string): string => {
    const escapeSqlLiteral = (value: string): string => value.replace(/'/g, "''");

    const trimmed = userDisplay.trim();
    if (!trimmed) return "'admin'@'localhost'";

    const atIndex = trimmed.lastIndexOf('@');
    if (atIndex > -1) {
      const username = trimmed.slice(0, atIndex).trim() || 'admin';
      const host = trimmed.slice(atIndex + 1).trim() || 'localhost';
      return `'${escapeSqlLiteral(username)}'@'${escapeSqlLiteral(host)}'`;
    }

    return `'${escapeSqlLiteral(trimmed)}'@'localhost'`;
  }, []);

  const loadGrantsForUser = useCallback(
    (userDisplay: string) => {
      const grantsResult = execute(`SHOW GRANTS FOR ${toSqlUserSpec(userDisplay)};`);
      if (grantsResult.error) {
        setGrantsRows([]);
        setGrantsQueryMs(null);
        setGrantsQueryError(grantsResult.error);
        return;
      }

      const rows = grantsResult.rows.map((row) => String(Object.values(row)[0] ?? ''));
      setGrantsRows(rows);
      setGrantsQueryMs(grantsResult.executionTimeMs);
      setGrantsQueryError(null);
    },
    [execute, toSqlUserSpec],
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

  const handleClearInputOutput = useCallback(async () => {
    await runWithActionLoading('Clearing editor and output…', () => {
      store.setQuery('');
      store.setResults(null);
      setResult(null);
    });
    toast.success('Editor and output cleared');
  }, [runWithActionLoading, store]);

  const handleResetWorkspace = useCallback(async () => {
    await runWithActionLoading('Resetting sandbox workspace…', () => {
      reset();
      store.setQuery('');
      store.setResults(null);
      store.clearHistory();
      setResult(null);
      setShowImport(false);
      setImportSql('');
      setImportErrorResult(null);
      setShowTriggersPanel(false);
      setShowProceduresPanel(false);
      setShowCursorsPanel(false);
      setShowSecurityPanel(false);
      setTriggerRows([]);
      setTriggerQueryError(null);
      setTriggerQueryMs(null);
      setProcedureRows([]);
      setProcedureQueryError(null);
      setProcedureQueryMs(null);
      setSelectedProcedureName(null);
      setSelectedProcedureSql(null);
      setCursorRows([]);
      setCursorQueryError(null);
      setCursorQueryMs(null);
      setSelectedCursorName(null);
      setSelectedCursorSql(null);
      setSelectedSecurityUser('');
      setGrantsRows([]);
      setGrantsQueryError(null);
      setGrantsQueryMs(null);
    });
    toast.success('Workspace reset', { description: 'The sandbox is back to its initial state.' });
  }, [reset, runWithActionLoading, store]);

  const tableCount = tables.length;
  const historyCount = store.queryHistory.length;
  const statementResults: StatementQueryResult[] = result
    ? result.statementResults && result.statementResults.length > 0
      ? result.statementResults
      : [
        {
          statement: store.query,
          columns: result.columns,
          rows: result.rows,
          rowCount: result.rowCount,
          executionTimeMs: result.executionTimeMs,
          error: result.error,
          errorDetails: result.errorDetails,
        },
      ]
    : [];
  const hasOutputSection = Boolean(result?.error || statementResults.length > 0);

  const canExport = Boolean(result && !result.error && result.columns.length > 0);
  const showStatementLabels = statementResults.length > 1;
  const totalExecutionMs = statementResults.reduce((sum, entry) => sum + (entry.executionTimeMs || 0), 0);

  const queryTable = (tableName: string) => {
    store.setQuery(`SELECT * FROM "${tableName}" LIMIT 20;`);
    setEditorFocusRequestKey((key) => key + 1);
  };

  const openTriggers = () => {
    loadTriggers();
    setShowTriggersPanel(true);
  };

  const openProcedures = () => {
    loadProcedures();
    setShowProceduresPanel(true);
  };

  const openCursors = () => {
    loadCursors();
    setShowCursorsPanel(true);
  };

  const openSecurity = () => {
    const seedUser = activeUser || users[0] || 'admin@localhost';
    setSelectedSecurityUser(seedUser);
    loadGrantsForUser(seedUser);
    setShowSecurityPanel(true);
  };

  const cancelImport = () => {
    setShowImport(false);
    setImportSql('');
    setImportErrorResult(null);
  };

  const countBadge = (count: number, tone: string) => (
    <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', tone)}>{count}</span>
  );

  return (
    <>
      <div className="qc-sandbox-page flex min-h-full flex-col">
        {/* Toolbar */}
        <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {/* Database switcher */}
            <ToolbarMenu
              title="Switch database"
              disabled={!isReady}
              triggerClassName="max-w-[15rem]"
              trigger={
                <>
                  <Database size={14} className="shrink-0 text-sky-400" />
                  <span className="truncate text-foreground">{activeDatabase}</span>
                </>
              }
            >
              {(close) => (
                <>
                  <MenuLabel>Databases</MenuLabel>
                  <div className="max-h-72 overflow-y-auto">
                    {databases.map((dbName) => {
                      const normalized = dbName.toLowerCase();
                      const isSystemDb = normalized === 'main' || seedDatasetNames.has(normalized);
                      const isActive = activeDatabase === dbName;
                      return (
                        <MenuItem
                          key={dbName}
                          icon={isActive ? <Check size={14} /> : <Database size={14} />}
                          label={dbName}
                          hint={isSystemDb ? 'system' : 'user'}
                          active={isActive}
                          onClick={() => {
                            if (isActive) return close();
                            const res = switchDatabase(dbName);
                            if (res.error) {
                              toast.error("Couldn't switch database", { description: res.error });
                              return;
                            }
                            close();
                            toast.success(`Switched to ${dbName}`);
                          }}
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </ToolbarMenu>

            {/* User switcher */}
            <ToolbarMenu
              title="Switch user"
              disabled={!isReady}
              triggerClassName="max-w-[15rem]"
              trigger={
                <>
                  <UserRound size={14} className="shrink-0 text-amber-400" />
                  <span className="truncate">{activeUser}</span>
                </>
              }
            >
              {(close) => (
                <>
                  <MenuLabel>Users</MenuLabel>
                  <div className="max-h-72 overflow-y-auto">
                    {users.map((userName) => {
                      const normalized = userName.toLowerCase();
                      const isAdmin = normalized === 'admin' || normalized === 'admin@localhost';
                      const isActive = activeUser.toLowerCase() === normalized;
                      return (
                        <MenuItem
                          key={userName}
                          icon={isActive ? <Check size={14} /> : <UserRound size={14} />}
                          label={userName}
                          hint={isAdmin ? 'admin' : 'user'}
                          active={isActive}
                          onClick={() => {
                            if (isActive) return close();
                            const res = switchUser(userName);
                            if (res.error) {
                              toast.error("Couldn't switch user", { description: res.error });
                              return;
                            }
                            close();
                            toast.success(`Now running as ${userName}`);
                          }}
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </ToolbarMenu>

            <div className="ml-auto flex items-center gap-2">
              {/* Schema */}
              <ToolbarMenu
                title="Schema"
                align="end"
                disabled={!isReady}
                panelClassName="flex max-h-[min(32rem,70vh)] w-80 flex-col"
                trigger={
                  <>
                    <Table2 size={14} className="shrink-0 text-cyan-400" />
                    <span className="hidden md:inline">Schema</span>
                    {countBadge(tableCount, 'bg-cyan-500/15 text-cyan-300')}
                  </>
                }
              >
                {(close) => (
                  <>
                    <MenuLabel>Schema</MenuLabel>
                    <SchemaBrowser
                      tables={tables}
                      onQueryTable={(name) => {
                        queryTable(name);
                        close();
                      }}
                      className="min-h-0 flex-1"
                    />
                  </>
                )}
              </ToolbarMenu>

              {/* History */}
              <Link href="/sandbox/history" title="Query history" className={toolbarButtonClass()}>
                <History size={14} className="shrink-0 text-violet-400" />
                <span className="hidden md:inline">History</span>
                {historyCount > 0 && countBadge(historyCount, 'bg-violet-500/15 text-violet-300')}
              </Link>

              {/* Database objects */}
              <ToolbarMenu
                title="Inspect database objects"
                align="end"
                disabled={!isReady}
                trigger={
                  <>
                    <Layers size={14} className="shrink-0 text-pink-400" />
                    <span className="hidden md:inline">Objects</span>
                  </>
                }
              >
                {(close) => (
                  <>
                    <MenuLabel>Inspect</MenuLabel>
                    <MenuItem
                      icon={<Zap size={14} />}
                      iconClassName="text-amber-400"
                      label="Triggers"
                      hint={triggerRows.length || undefined}
                      onClick={() => {
                        close();
                        openTriggers();
                      }}
                    />
                    <MenuItem
                      icon={<ScrollText size={14} />}
                      iconClassName="text-violet-400"
                      label="Procedures"
                      hint={procedureRows.length || undefined}
                      onClick={() => {
                        close();
                        openProcedures();
                      }}
                    />
                    <MenuItem
                      icon={<Repeat size={14} />}
                      iconClassName="text-cyan-400"
                      label="Cursors"
                      hint={cursorRows.length || undefined}
                      onClick={() => {
                        close();
                        openCursors();
                      }}
                    />
                    <MenuItem
                      icon={<Shield size={14} />}
                      iconClassName="text-orange-400"
                      label="Users & grants"
                      onClick={() => {
                        close();
                        openSecurity();
                      }}
                    />
                  </>
                )}
              </ToolbarMenu>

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
                        setShowImport(true);
                      }}
                    />
                    <MenuDivider />
                    <MenuItem
                      icon={<Eraser size={14} />}
                      label="Clear editor & output"
                      onClick={() => {
                        close();
                        void handleClearInputOutput();
                      }}
                    />
                    <MenuItem
                      icon={<RotateCcw size={14} />}
                      label="Reset workspace"
                      danger
                      onClick={() => {
                        close();
                        void handleResetWorkspace();
                      }}
                    />
                  </>
                )}
              </ToolbarMenu>

              <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

              {/* Run */}
              <button
                type="button"
                onClick={handleExecute}
                disabled={!isReady}
                title={`Run query (${isMac ? '⌘' : 'Ctrl'}+Enter)`}
                className="qc-sandbox-run-btn inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-all duration-200"
              >
                <Play size={14} className={isReady ? 'fill-current' : 'animate-pulse'} />
                {isReady ? 'Run' : 'Starting…'}
                <kbd className="hidden font-mono text-[11px] font-medium opacity-70 sm:inline">
                  {isMac ? '⌘' : 'Ctrl'} ↵
                </kbd>
              </button>
            </div>
          </div>
        </div>

        {/* Workspace */}
        <div className="flex flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
          <SqlEditor
            value={store.query}
            onChange={store.setQuery}
            onExecute={handleExecute}
            tables={tables}
            historyCommands={store.queryHistory.map((entry) => entry.query)}
            executionFeedback={editorFeedback}
            hasOutput={Boolean(result)}
            focusRequestKey={editorFocusRequestKey}
            showShortcutHint={false}
            fill={!hasOutputSection}
            className={hasOutputSection ? 'shrink-0' : undefined}
          />

          {hasOutputSection && (
            <section className="flex flex-col gap-2">
              <div className="flex min-h-7 items-center justify-between gap-3 px-1">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">
                    Results
                  </h2>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium',
                      result?.error ? 'bg-red-500/12 text-red-300' : 'bg-green-500/12 text-green-300',
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', result?.error ? 'bg-red-500' : 'bg-green-500')} />
                    {result?.error ? 'Failed' : 'Success'}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  {!result?.error && (
                    <span className="tabular-nums">
                      {statementResults.length} statement{statementResults.length === 1 ? '' : 's'} &middot;{' '}
                      {totalExecutionMs.toFixed(1)}ms
                    </span>
                  )}
                  {canExport && (
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Download size={13} className="text-blue-400" />
                      Export CSV
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {/* Error */}
                {result?.error && (
                  <SqlErrorAlert error={result.error} details={result.errorDetails} />
                )}

                {/* Per-statement output */}
                {!result?.error &&
                  statementResults.map((entry, index) => {
                    const key = `statement-${index}`;
                    const label = showStatementLabels && (
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-[11px] tabular-nums text-[color:var(--dim-foreground)]">
                          #{index + 1}
                        </span>
                        <SqlKindBadge sql={entry.statement} />
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {entry.statement.replace(/\s+/g, ' ').trim()}
                        </span>
                      </span>
                    );

                    if (entry.columns.length > 0) {
                      return (
                        <div key={key} className="space-y-1.5">
                          {label && <div className="px-1">{label}</div>}
                          <ResultPanel
                            columns={entry.columns}
                            rows={entry.rows}
                            rowCount={entry.rowCount}
                            executionTimeMs={entry.executionTimeMs}
                            compact
                            scrollMode="page"
                          />
                        </div>
                      );
                    }

                    return (
                      <div
                        key={key}
                        className="relative flex items-center gap-3 overflow-hidden rounded-lg border border-green-500/25 bg-green-500/[0.06] py-2.5 pl-4 pr-3 text-[13px]"
                      >
                        <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-green-500" />
                        <CheckCircle2 size={15} className="shrink-0 text-green-400" />
                        {label || <SqlKindBadge sql={entry.statement} />}
                        <span className="shrink-0 text-muted-foreground">
                          {entry.rowCount > 0
                            ? `${entry.rowCount} row${entry.rowCount === 1 ? '' : 's'} affected`
                            : 'Executed successfully'}
                        </span>
                        <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-[color:var(--dim-foreground)]">
                          {entry.executionTimeMs.toFixed(1)}ms
                        </span>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Modals */}
      <CreateTableModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        execute={execute}
        onCreated={() => {
          refreshTables();
          toast.success('Table created');
        }}
      />

      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            aria-label="Close import"
            className="qc-sandbox-overlay absolute inset-0"
            onClick={() => setShowImport(false)}
          />

          <div data-tone="violet" className="qc-sandbox-dialog relative z-10 w-full max-w-2xl rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Import SQL</h3>
                <p className="text-[11px] text-muted-foreground">
                  Paste CREATE TABLE / INSERT statements, e.g. from Table Generator.
                </p>
              </div>
              <button
                onClick={() => setShowImport(false)}
                className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
                aria-label="Close import"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <textarea
              value={importSql}
              onChange={(e) => {
                setImportSql(e.target.value);
                if (importErrorResult) setImportErrorResult(null);
              }}
              autoFocus
              placeholder={'-- Paste your SQL here\nCREATE TABLE "students" (\n  "id" INTEGER PRIMARY KEY,\n  "name" TEXT\n);'}
              className="qc-sandbox-textarea w-full rounded-xl px-4 py-3 font-mono text-sm"
              rows={10}
            />
            {importErrorResult?.error && (
              <SqlErrorAlert
                error={importErrorResult.error}
                details={importErrorResult.errorDetails}
                compact
                className="mt-2"
              />
            )}

            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                onClick={cancelImport}
                className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg px-3 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                onClick={handleImportSQL}
                disabled={!importSql.trim()}
                data-tone="violet"
                className="qc-sandbox-btn qc-sandbox-btn-tone inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                Run Import
              </button>
            </div>
          </div>
        </div>
      )}

      {showTriggersPanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            aria-label="Close trigger inspector"
            className="qc-sandbox-overlay absolute inset-0"
            onClick={() => setShowTriggersPanel(false)}
          />

          <div data-tone="cyan" className="qc-sandbox-dialog relative z-10 w-full max-w-4xl rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Trigger Inspector</h3>
                <p className="text-[11px] text-muted-foreground">
                  {triggerRows.length} trigger{triggerRows.length === 1 ? '' : 's'} in {activeDatabase}
                  {triggerQueryMs !== null && ` · ${triggerQueryMs.toFixed(1)}ms`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadTriggers}
                  data-tone="cyan"
                  className="qc-sandbox-btn qc-sandbox-btn-tone rounded-lg px-2.5 py-1 text-[11px] font-medium"
                >
                  Refresh
                </button>
                <button
                  onClick={() => setShowTriggersPanel(false)}
                  className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
                  aria-label="Close trigger inspector"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {triggerQueryError ? (
              <SqlErrorAlert error={triggerQueryError} compact />
            ) : triggerRows.length === 0 ? (
              <div className="qc-sandbox-empty-state rounded-xl px-4 py-6 text-center text-sm text-muted-foreground">
                No triggers found in this database.
              </div>
            ) : (
              <div className="max-h-[65vh] space-y-2 overflow-y-auto pr-1">
                {triggerRows.map((trigger) => (
                  <div
                    key={`${trigger.Trigger}-${trigger.Table}`}
                    className="qc-sandbox-surface-soft rounded-xl p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span data-tone="cyan" className="qc-sandbox-dialog-badge rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                        {trigger.Trigger}
                      </span>
                      <span className="text-[11px] text-muted-foreground">on table</span>
                      <span className="qc-sandbox-chip-muted rounded-full px-2 py-0.5 font-mono text-[10px]">
                        {trigger.Table}
                      </span>
                    </div>
                    <pre className="qc-sandbox-code-block overflow-x-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed text-foreground/90">
                      {trigger.Statement}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showProceduresPanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            aria-label="Close procedure inspector"
            className="qc-sandbox-overlay absolute inset-0"
            onClick={() => setShowProceduresPanel(false)}
          />

          <div data-tone="fuchsia" className="qc-sandbox-dialog relative z-10 w-full max-w-5xl rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Procedure Inspector</h3>
                <p className="text-[11px] text-muted-foreground">
                  {procedureRows.length} procedure{procedureRows.length === 1 ? '' : 's'}
                  {procedureQueryMs !== null && ` · ${procedureQueryMs.toFixed(1)}ms`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadProcedures}
                  data-tone="fuchsia"
                  className="qc-sandbox-btn qc-sandbox-btn-tone rounded-lg px-2.5 py-1 text-[11px] font-medium"
                >
                  Refresh
                </button>
                <button
                  onClick={() => setShowProceduresPanel(false)}
                  className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
                  aria-label="Close procedure inspector"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {procedureQueryError ? (
              <SqlErrorAlert error={procedureQueryError} compact />
            ) : procedureRows.length === 0 ? (
              <div className="qc-sandbox-empty-state rounded-xl px-4 py-6 text-center text-sm text-muted-foreground">
                No procedures found.
              </div>
            ) : (
              <div className="grid max-h-[65vh] grid-cols-1 gap-3 overflow-hidden lg:grid-cols-3">
                <div className="qc-sandbox-list overflow-y-auto rounded-xl p-2 lg:col-span-1">
                  <div className="mb-2 px-2 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Procedures</div>
                  <div className="space-y-1">
                    {procedureRows.map((proc) => {
                      const qualifiedName = `${proc.Db}.${proc.Name}`;
                      const isSelected = selectedProcedureName === qualifiedName;
                      return (
                        <button
                          key={qualifiedName}
                          onClick={() => loadProcedureDefinition(proc)}
                          data-tone="fuchsia"
                          data-active={isSelected ? 'true' : 'false'}
                          className="qc-sandbox-list-item w-full rounded-lg px-2.5 py-2 text-left text-xs transition-all"
                        >
                          <div className="truncate font-medium">{proc.Name}</div>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">{proc.Db}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="qc-sandbox-surface-soft rounded-xl p-3 lg:col-span-2">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[11px] text-muted-foreground">
                      {selectedProcedureName ? `Definition: ${selectedProcedureName}` : 'Select a procedure to view definition'}
                    </div>
                  </div>
                  {selectedProcedureSql ? (
                    <pre className="qc-sandbox-code-block max-h-[48vh] overflow-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed text-foreground/90">
                      {selectedProcedureSql}
                    </pre>
                  ) : (
                    <div className="qc-sandbox-empty-state rounded-lg px-4 py-6 text-center text-sm text-muted-foreground">
                      Pick a procedure from the left.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showCursorsPanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            aria-label="Close cursor inspector"
            className="qc-sandbox-overlay absolute inset-0"
            onClick={() => setShowCursorsPanel(false)}
          />

          <div data-tone="sky" className="qc-sandbox-dialog relative z-10 w-full max-w-5xl rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Cursor Inspector</h3>
                <p className="text-[11px] text-muted-foreground">
                  {cursorRows.length} cursor{cursorRows.length === 1 ? '' : 's'}
                  {cursorQueryMs !== null && ` · ${cursorQueryMs.toFixed(1)}ms`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadCursors}
                  data-tone="sky"
                  className="qc-sandbox-btn qc-sandbox-btn-tone rounded-lg px-2.5 py-1 text-[11px] font-medium"
                >
                  Refresh
                </button>
                <button
                  onClick={() => setShowCursorsPanel(false)}
                  className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
                  aria-label="Close cursor inspector"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {cursorQueryError ? (
              <SqlErrorAlert error={cursorQueryError} compact />
            ) : cursorRows.length === 0 ? (
              <div className="qc-sandbox-empty-state rounded-xl px-4 py-6 text-center text-sm text-muted-foreground">
                No cursors found in stored procedures.
              </div>
            ) : (
              <div className="grid max-h-[65vh] grid-cols-1 gap-3 overflow-hidden lg:grid-cols-3">
                <div className="qc-sandbox-list overflow-y-auto rounded-xl p-2 lg:col-span-1">
                  <div className="mb-2 px-2 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Cursors</div>
                  <div className="space-y-1">
                    {cursorRows.map((cursor) => {
                      const qualifiedName = `${cursor.Procedure}.${cursor.Cursor}`;
                      const isSelected = selectedCursorName === qualifiedName;
                      return (
                        <button
                          key={`${cursor.Db}.${qualifiedName}`}
                          onClick={() => loadCursorDefinition(cursor)}
                          data-tone="sky"
                          data-active={isSelected ? 'true' : 'false'}
                          className="qc-sandbox-list-item w-full rounded-lg px-2.5 py-2 text-left text-xs transition-all"
                        >
                          <div className="truncate font-medium">{cursor.Cursor}</div>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">{cursor.Procedure}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="qc-sandbox-surface-soft rounded-xl p-3 lg:col-span-2">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-[11px] text-muted-foreground">
                      {selectedCursorName ? `Definition: ${selectedCursorName}` : 'Select a cursor to view declaration'}
                    </div>
                  </div>
                  {selectedCursorSql ? (
                    <div className="space-y-3">
                      <pre className="qc-sandbox-code-block max-h-[30vh] overflow-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed text-foreground/90">
                        {selectedCursorSql}
                      </pre>
                      {cursorRows.find((cursor) => `${cursor.Procedure}.${cursor.Cursor}` === selectedCursorName)?.Query && (
                        <div data-tone="sky" className="qc-sandbox-list-item rounded-lg p-3">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Resolved query</div>
                          <pre className="overflow-auto font-mono text-[11px] leading-relaxed text-foreground/90">
                            {cursorRows.find((cursor) => `${cursor.Procedure}.${cursor.Cursor}` === selectedCursorName)?.Query}
                          </pre>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="qc-sandbox-empty-state rounded-lg px-4 py-6 text-center text-sm text-muted-foreground">
                      Pick a cursor from the left.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showSecurityPanel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            aria-label="Close security inspector"
            className="qc-sandbox-overlay absolute inset-0"
            onClick={() => setShowSecurityPanel(false)}
          />

          <div data-tone="amber" className="qc-sandbox-dialog relative z-10 w-full max-w-5xl rounded-2xl p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Security Inspector</h3>
                <p className="text-[11px] text-muted-foreground">
                  {users.length} user{users.length === 1 ? '' : 's'}
                  {grantsQueryMs !== null && ` · grants fetched in ${grantsQueryMs.toFixed(1)}ms`}
                </p>
              </div>
              <button
                onClick={() => setShowSecurityPanel(false)}
                className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
                aria-label="Close security inspector"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid max-h-[65vh] grid-cols-1 gap-3 overflow-hidden lg:grid-cols-3">
              <div className="qc-sandbox-list overflow-y-auto rounded-xl p-2 lg:col-span-1">
                <div className="mb-2 px-2 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Users</div>
                <div className="space-y-1">
                  {users.map((userName) => {
                    const normalizedUser = userName.toLowerCase();
                    const isSelected = selectedSecurityUser.toLowerCase() === normalizedUser;
                    const isActive = activeUser.toLowerCase() === normalizedUser;
                    return (
                      <button
                        key={userName}
                        onClick={() => {
                          setSelectedSecurityUser(userName);
                          loadGrantsForUser(userName);
                        }}
                        data-tone="amber"
                        data-active={isSelected ? 'true' : 'false'}
                        className="qc-sandbox-list-item w-full rounded-lg px-2.5 py-2 text-left text-xs transition-all"
                      >
                        <div className="truncate font-medium">{userName}</div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground">{isActive ? 'current session user' : 'available user'}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="qc-sandbox-surface-soft overflow-y-auto rounded-xl p-3 lg:col-span-2">
                <div className="mb-2 text-[11px] text-muted-foreground">
                  {selectedSecurityUser ? `Grants for ${selectedSecurityUser}` : 'Select a user to inspect grants'}
                </div>

                {grantsQueryError ? (
                  <SqlErrorAlert error={grantsQueryError} compact />
                ) : grantsRows.length === 0 ? (
                  <div className="qc-sandbox-empty-state rounded-lg px-4 py-6 text-center text-sm text-muted-foreground">
                    No grants to show.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {grantsRows.map((grant, index) => (
                      <pre
                        key={`${grant}-${index}`}
                        className="qc-sandbox-code-block overflow-x-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed text-foreground/90"
                      >
                        {grant}
                      </pre>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
