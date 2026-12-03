'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Check, ClipboardPaste, Database, Plus, X } from 'lucide-react';
import { ToolbarMenu, MenuItem, MenuLabel, MenuDivider } from './toolbar-menu';
import { SqlErrorAlert } from '@/shared/ui/query-results/sql-error-alert';
import type { SqlErrorDetails } from '@/types/sql-error';
import { cn } from '@/shared/lib/cn';

/* ───────────── Optional panel toggle ───────────── */

/** Small pressed/unpressed button for revealing optional result panels. */
export function PanelToggle({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={active ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors',
        active
          ? 'border-violet-500/30 bg-violet-500/10 text-foreground'
          : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <span className={active ? 'text-violet-400' : undefined}>{icon}</span>
      {label}
    </button>
  );
}

/* ───────────── Database switcher ───────────── */

interface DatabaseMenuProps {
  databases: string[];
  activeDatabase: string;
  /** Lower-cased names of bundled sample databases, shown as "system". */
  systemDatabases: Set<string>;
  disabled?: boolean;
  onSwitch: (name: string) => void;
  /** Return an error message to keep the form open, or null on success. */
  onCreate?: (name: string) => string | null;
}

const DB_NAME_RE = /^[a-z][a-z0-9_]*$/;

export function DatabaseMenu({
  databases,
  activeDatabase,
  systemDatabases,
  disabled,
  onSwitch,
  onCreate,
}: DatabaseMenuProps) {
  return (
    <ToolbarMenu
      title="Switch database"
      disabled={disabled}
      triggerClassName="max-w-[15rem]"
      panelClassName="w-64"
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
            {databases.map((name) => {
              const lower = name.toLowerCase();
              const isActive = name === activeDatabase;
              return (
                <MenuItem
                  key={name}
                  icon={isActive ? <Check size={14} /> : <Database size={14} />}
                  label={name}
                  hint={lower === 'main' || systemDatabases.has(lower) ? 'system' : 'user'}
                  active={isActive}
                  onClick={() => {
                    close();
                    if (!isActive) onSwitch(name);
                  }}
                />
              );
            })}
          </div>
          {onCreate && (
            <>
              <MenuDivider />
              <NewDatabaseForm onCreate={onCreate} onDone={close} />
            </>
          )}
        </>
      )}
    </ToolbarMenu>
  );
}

function NewDatabaseForm({ onCreate, onDone }: { onCreate: (name: string) => string | null; onDone: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = name.trim().toLowerCase();
    if (!value) return;
    if (!DB_NAME_RE.test(value)) {
      setError('Start with a letter; use a–z, 0–9 and _ only.');
      return;
    }
    const failure = onCreate(value);
    if (failure) {
      setError(failure);
      return;
    }
    onDone();
  };

  return (
    <form onSubmit={submit} className="px-1 pb-1">
      <div className="flex items-center gap-1.5">
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="new_database"
          aria-label="New database name"
          spellCheck={false}
          className="qc-field h-8 min-w-0 flex-1 rounded-lg px-2.5 font-mono text-xs outline-none"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
        >
          <Plus size={13} className="text-green-400" />
          Create
        </button>
      </div>
      {error && <p className="mt-1.5 px-0.5 text-[11px] leading-snug text-red-400">{error}</p>}
    </form>
  );
}

/* ───────────── Import SQL dialog ───────────── */

interface ImportSqlDialogProps {
  open: boolean;
  onClose: () => void;
  /** Run the SQL; return the failure to show it inline, or nothing on success. */
  onImport: (sql: string) => { error?: string; errorDetails?: SqlErrorDetails } | void;
}

export function ImportSqlDialog({ open, onClose, onImport }: ImportSqlDialogProps) {
  const [sql, setSql] = useState('');
  const [failure, setFailure] = useState<{ error?: string; errorDetails?: SqlErrorDetails } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const close = () => {
    setFailure(null);
    onClose();
  };

  const run = () => {
    const text = sql.trim();
    if (!text) return;
    const res = onImport(text);
    if (res?.error) {
      setFailure(res);
      return;
    }
    setSql('');
    close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button aria-label="Close import" className="qc-sandbox-overlay absolute inset-0" onClick={close} />

      <div data-tone="violet" className="qc-sandbox-dialog relative z-10 w-full max-w-2xl rounded-2xl p-4 sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Import SQL</h3>
            <p className="text-[11px] text-muted-foreground">Paste CREATE TABLE / INSERT statements.</p>
          </div>
          <button
            onClick={close}
            className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg p-1.5 text-muted-foreground"
            aria-label="Close import"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <textarea
          value={sql}
          onChange={(e) => {
            setSql(e.target.value);
            if (failure) setFailure(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              run();
            }
          }}
          autoFocus
          spellCheck={false}
          placeholder={'-- Paste your SQL here\nCREATE TABLE "students" (\n  "id" INTEGER PRIMARY KEY,\n  "name" TEXT\n);'}
          className="qc-sandbox-textarea w-full rounded-xl px-4 py-3 font-mono text-sm"
          rows={10}
        />
        {failure?.error && (
          <SqlErrorAlert error={failure.error} details={failure.errorDetails} compact className="mt-2" />
        )}

        <div className="mt-3 flex items-center justify-end gap-2">
          <button onClick={close} className="qc-sandbox-btn qc-sandbox-btn-neutral rounded-lg px-3 py-2 text-sm">
            Cancel
          </button>
          <button
            onClick={run}
            disabled={!sql.trim()}
            data-tone="violet"
            className="qc-sandbox-btn qc-sandbox-btn-tone inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Run Import
          </button>
        </div>
      </div>
    </div>
  );
}
