'use client';

import { useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  Link2,
  Plus,
  RotateCcw,
  Table2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useGeneratorStore } from '@/features/generator/store';
import {
  TABLE_TEMPLATES,
  inferForeignKeys,
  type ColumnType,
  type GeneratorTableDef,
  type SemanticHint,
} from '@/features/generator/lib/data-generator';
import { ToolbarMenu, MenuItem, MenuLabel, toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { SelectMenu, type SelectOption } from '@/shared/ui/select-menu';
import { SqlHighlight } from '@/shared/ui/sql/sql-display';
import { toast } from '@/shared/ui/toast/toast';
import { cn } from '@/shared/lib/cn';

/* ───────────── Options ───────────── */

const TYPE_OPTIONS: SelectOption<ColumnType>[] = [
  { value: 'integer', label: 'INTEGER' },
  { value: 'text', label: 'TEXT' },
  { value: 'real', label: 'REAL' },
  { value: 'date', label: 'DATE' },
  { value: 'boolean', label: 'BOOLEAN' },
];

/** Types take the editor's syntax colours so they read the same as in SQL. */
const TYPE_COLOR: Record<ColumnType, string> = {
  integer: 'var(--syntax-number)',
  real: 'var(--syntax-number)',
  text: 'var(--syntax-string)',
  date: 'var(--syntax-type)',
  boolean: 'var(--syntax-keyword)',
};

const HINT_OPTIONS: SelectOption<SemanticHint>[] = [
  { value: 'auto', label: 'From column name', group: 'General' },
  { value: 'id', label: 'Sequence 1, 2, 3…', group: 'General' },
  { value: 'register_number', label: 'Register no. RA20240001', group: 'General' },
  { value: 'uuid', label: 'UUID', group: 'General' },
  { value: 'boolean', label: 'True / false', group: 'General' },
  { value: 'name', label: 'Full name', group: 'Person' },
  { value: 'first_name', label: 'First name', group: 'Person' },
  { value: 'last_name', label: 'Last name', group: 'Person' },
  { value: 'email', label: 'Email', group: 'Person' },
  { value: 'phone', label: 'Phone', group: 'Person' },
  { value: 'username', label: 'Username', group: 'Person' },
  { value: 'age', label: 'Age 18–65', group: 'Person' },
  { value: 'gender', label: 'Gender', group: 'Person' },
  { value: 'gpa', label: 'GPA 2.0–4.0', group: 'Academic' },
  { value: 'cgpa', label: 'CGPA 2.00–9.99', group: 'Academic' },
  { value: 'grade', label: 'Grade A+, B…', group: 'Academic' },
  { value: 'credits', label: 'Credits 1–5', group: 'Academic' },
  { value: 'semester', label: 'Semester', group: 'Academic' },
  { value: 'course_name', label: 'Course name', group: 'Academic' },
  { value: 'department', label: 'Department', group: 'Academic' },
  { value: 'salary', label: 'Salary', group: 'Money' },
  { value: 'price', label: 'Price', group: 'Money' },
  { value: 'balance', label: 'Balance', group: 'Money' },
  { value: 'quantity', label: 'Quantity', group: 'Money' },
  { value: 'percentage', label: 'Percentage', group: 'Money' },
  { value: 'rating', label: 'Rating 1–5', group: 'Money' },
  { value: 'date', label: 'Date', group: 'Other' },
  { value: 'year', label: 'Year', group: 'Other' },
  { value: 'address', label: 'Street address', group: 'Other' },
  { value: 'city', label: 'City', group: 'Other' },
  { value: 'country', label: 'Country', group: 'Other' },
  { value: 'status', label: 'Status', group: 'Other' },
  { value: 'title', label: 'Job title', group: 'Other' },
  { value: 'description', label: 'Description', group: 'Other' },
  { value: 'url', label: 'URL', group: 'Other' },
  { value: 'company', label: 'Company', group: 'Other' },
  { value: 'building', label: 'Building', group: 'Other' },
  { value: 'room_number', label: 'Room number', group: 'Other' },
  { value: 'isbn', label: 'ISBN', group: 'Other' },
];

const COLUMN_GRID = 'grid grid-cols-[minmax(0,1.3fr)_7.5rem_minmax(0,1.2fr)_2.5rem_2rem] items-center gap-2';

/* ───────────── Page ───────────── */

export default function GeneratorPage() {
  const store = useGeneratorStore();
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);
  const outputRef = useRef<HTMLElement>(null);

  const resolved = useMemo(() => inferForeignKeys(store.tables), [store.tables]);
  const columnCount = store.tables.reduce((n, t) => n + t.columns.length, 0);
  const linkCount = resolved.reduce((n, t) => n + t.columns.filter((c) => c.foreignKey).length, 0);
  const rowCount = store.tables.reduce((n, t) => n + t.rowCount, 0);
  const canGenerate = store.tables.some((t) => t.columns.length > 0);
  const isStale = Boolean(store.generatedSQL) && store.generatedFor !== JSON.stringify(store.tables);
  const lineCount = store.generatedSQL ? store.generatedSQL.split('\n').length : 0;

  const toggle = (index: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const handleAddTable = () => {
    store.addTable(`table_${store.tables.length + 1}`);
  };

  const handleRemoveTable = (index: number) => {
    const previous = store.tables;
    const name = previous[index]?.name;
    store.removeTable(index);
    setCollapsed(new Set());
    toast.success(`Removed ${name || 'table'}`, {
      duration: 6000,
      action: { label: 'Undo', onClick: () => useGeneratorStore.setState({ tables: previous }) },
    });
  };

  const handleCopy = () => {
    if (!store.generatedSQL) return;
    void navigator.clipboard.writeText(store.generatedSQL);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = () => {
    if (!store.generatedSQL) return;
    const url = URL.createObjectURL(new Blob([store.generatedSQL], { type: 'application/sql' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${store.tables[0]?.name || 'data'}.sql`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGenerate = () => {
    store.generate();
    requestAnimationFrame(() => outputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const handleReset = () => {
    const previous = store.tables;
    store.clear();
    setCollapsed(new Set());
    toast.success('Tables reset', {
      duration: 6000,
      action: { label: 'Undo', onClick: () => useGeneratorStore.setState({ tables: previous }) },
    });
  };

  return (
    <div className="qc-sandbox-page flex min-h-full flex-col">
      {/* Toolbar */}
      <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <ToolbarMenu
            title="Templates"
            panelClassName="w-80"
            trigger={
              <>
                <BookOpen size={14} className="shrink-0 text-amber-400" />
                <span className="hidden sm:inline">Templates</span>
              </>
            }
          >
            {(close) => (
              <>
                <MenuLabel>Start from a template</MenuLabel>
                {TABLE_TEMPLATES.map((template) => (
                  <button
                    key={template.name}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      store.loadTemplate(template.tables);
                      setCollapsed(new Set());
                    }}
                    className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <span className="flex w-full items-center justify-between gap-2 text-[13px] text-foreground/90">
                      {template.label}
                      <span className="text-[11px] text-muted-foreground">
                        {template.tables.length} table{template.tables.length === 1 ? '' : 's'}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">{template.description}</span>
                  </button>
                ))}
              </>
            )}
          </ToolbarMenu>

          <button type="button" onClick={handleAddTable} className={toolbarButtonClass()}>
            <Plus size={14} className="shrink-0 text-green-400" />
            <span className="hidden sm:inline">Add table</span>
          </button>

          <p className="hidden pl-1 text-xs tabular-nums text-muted-foreground lg:block">
            {store.tables.length} table{store.tables.length === 1 ? '' : 's'} · {columnCount} columns · {rowCount} rows
            {linkCount > 0 && ` · ${linkCount} foreign key${linkCount === 1 ? '' : 's'}`}
          </p>

          <div className="ml-auto flex items-center gap-2">
            <ToolbarMenu
              title="More actions"
              align="end"
              chevron={false}
              triggerClassName="w-9 justify-center px-0"
              trigger={<Ellipsis size={16} />}
            >
              {(close) => (
                <MenuItem
                  icon={<RotateCcw size={14} />}
                  label="Reset to one table"
                  danger
                  onClick={() => {
                    close();
                    handleReset();
                  }}
                />
              )}
            </ToolbarMenu>

            <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

            <button
              type="button"
              onClick={handleGenerate}
              disabled={!canGenerate}
              className="qc-sandbox-run-btn inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-all duration-200"
            >
              <Wand2 size={14} />
              {store.generatedSQL ? 'Regenerate' : 'Generate SQL'}
            </button>
          </div>
        </div>
      </div>

      {/* Workspace */}
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 sm:px-6 sm:py-5">
        <div className="space-y-3">
          {store.tables.map((table, ti) => (
            <TableCard
              key={ti}
              table={table}
              index={ti}
              resolved={resolved[ti]}
              collapsed={collapsed.has(ti)}
              canRemove={store.tables.length > 1}
              onToggle={() => toggle(ti)}
              onRemove={() => handleRemoveTable(ti)}
            />
          ))}

          <button
            type="button"
            onClick={handleAddTable}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-[13px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
          >
            <Plus size={14} />
            Add table
          </button>
        </div>

        {/* Output: appears under the tables once something is generated */}
        {store.generatedSQL && (
          <section ref={outputRef} className="qc-sandbox-surface-soft mt-5 scroll-mt-4 overflow-hidden rounded-xl">
            <header
              className="flex items-center justify-between gap-2 border-b px-4 py-2"
              style={{ borderColor: 'var(--sandbox-border-soft)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-[13px] font-medium text-foreground/90">Generated SQL</span>
                <span className="text-xs tabular-nums text-muted-foreground">{lineCount} lines</span>
                {isStale && (
                  <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-500">
                    Out of date
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copied ? <Check size={13} className="text-green-400" /> : <Copy size={13} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  title="Download as .sql"
                  className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Download size={13} />
                  .sql
                </button>
              </div>
            </header>
            <pre
              className="max-h-[70vh] overflow-auto p-4 text-[12.5px] leading-relaxed"
              style={{ background: 'var(--sandbox-editor-bg)' }}
            >
              <SqlHighlight sql={store.generatedSQL} />
            </pre>
          </section>
        )}
      </div>
    </div>
  );
}

/* ───────────── Table card ───────────── */

function TableCard({
  table,
  index,
  resolved,
  collapsed,
  canRemove,
  onToggle,
  onRemove,
}: {
  table: GeneratorTableDef;
  index: number;
  resolved: GeneratorTableDef | undefined;
  collapsed: boolean;
  canRemove: boolean;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const store = useGeneratorStore();

  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand table' : 'Collapse table'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronRight size={15} className={cn('transition-transform', !collapsed && 'rotate-90')} />
        </button>
        <Table2 size={15} className="shrink-0 text-cyan-400" />
        <input
          value={table.name}
          onChange={(e) => store.updateTableName(index, e.target.value)}
          placeholder="table_name"
          spellCheck={false}
          aria-label="Table name"
          className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-1 font-mono text-sm font-semibold text-foreground outline-none transition-colors hover:border-border focus:border-primary/50"
        />
        {collapsed && (
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
            {table.columns.length} column{table.columns.length === 1 ? '' : 's'}
          </span>
        )}
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="number"
            min={1}
            max={1000}
            value={table.rowCount}
            onChange={(e) => store.updateTableRowCount(index, Number(e.target.value))}
            className="qc-field h-7 w-16 rounded-md px-2 text-right text-xs tabular-nums outline-none"
          />
          rows
        </label>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            title="Remove table"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 size={14} />
          </button>
        )}
      </header>

      {!collapsed && (
        <div className="border-t border-border px-3 pb-3 pt-2">
          <div className={cn(COLUMN_GRID, 'px-1 pb-1.5 text-[11px] font-medium text-muted-foreground')}>
            <span>Column</span>
            <span>Type</span>
            <span>Sample data</span>
            <span className="text-center">PK</span>
            <span />
          </div>

          <div className="space-y-1">
            {table.columns.map((column, ci) => {
              const fk = resolved?.columns[ci]?.foreignKey;
              return (
                <div key={ci} className={cn(COLUMN_GRID, 'group rounded-lg px-1 py-0.5 hover:bg-muted/40')}>
                  <div className="relative min-w-0">
                    <input
                      value={column.name}
                      onChange={(e) => store.updateColumn(index, ci, { name: e.target.value })}
                      placeholder="column_name"
                      spellCheck={false}
                      aria-label="Column name"
                      className={cn('qc-field h-8 w-full rounded-md px-2.5 font-mono text-[13px] outline-none', fk && 'pr-7')}
                    />
                    {fk && (
                      <span
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-sky-400"
                        title={`References ${fk.table}.${fk.column}`}
                      >
                        <Link2 size={13} />
                      </span>
                    )}
                  </div>
                  <SelectMenu
                    value={column.type}
                    options={TYPE_OPTIONS}
                    onChange={(type) => store.updateColumn(index, ci, { type })}
                    aria-label="Column type"
                    className="font-mono"
                    renderValue={(option) => (
                      <span className="font-mono font-medium" style={{ color: TYPE_COLOR[column.type] } as CSSProperties}>
                        {option?.label}
                      </span>
                    )}
                  />
                  <SelectMenu
                    value={column.hint}
                    options={HINT_OPTIONS}
                    onChange={(hint) => store.updateColumn(index, ci, { hint })}
                    aria-label="Sample data"
                    align="end"
                    panelClassName="w-60"
                    renderValue={(option) =>
                      fk ? (
                        <span className="text-sky-400">
                          {fk.table}.{fk.column}
                        </span>
                      ) : (
                        <span className="text-foreground/85">{option?.label}</span>
                      )
                    }
                  />
                  <div className="flex justify-center">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={column.primaryKey}
                      aria-label="Primary key"
                      onClick={() => store.updateColumn(index, ci, { primaryKey: !column.primaryKey })}
                      className={cn(
                        'flex h-[18px] w-[18px] items-center justify-center rounded border transition-colors',
                        column.primaryKey
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card hover:border-primary/50',
                      )}
                    >
                      {column.primaryKey && <Check size={12} strokeWidth={3} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => store.removeColumn(index, ci)}
                    disabled={table.columns.length <= 1}
                    title="Remove column"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-all hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden"
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => store.addColumn(index)}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Plus size={13} />
            Add column
          </button>
        </div>
      )}
    </section>
  );
}
