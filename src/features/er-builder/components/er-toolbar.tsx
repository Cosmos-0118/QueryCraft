'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getNodesBounds, getViewportForBounds, useReactFlow } from '@xyflow/react';
import { toPng } from 'html-to-image';
import {
  ArrowRightLeft,
  BookOpen,
  Box,
  Circle,
  Diamond,
  Download,
  Ellipsis,
  Eraser,
  LayoutGrid,
  PanelRight,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useERStore } from '@/features/er-builder/store';
import type { AttributeKind, Cardinality } from '@/features/er-builder/types';
import {
  attributeSize,
  entitySize,
  relationshipSize,
  layoutDiagram,
  placeNewAttribute,
  placeNewEntity,
  placeNewRelationship,
} from '@/features/er-builder/lib/er-layout';
import { ER_PRESETS } from '@/features/er-builder/lib/er-presets';
import { FIT_VIEW_OPTIONS } from './er-canvas';
import { ToolbarMenu, MenuItem, MenuLabel, MenuDivider, toolbarButtonClass } from '@/features/sandbox/components/toolbar-menu';
import { toast } from '@/shared/ui/toast/toast';
import { cn } from '@/shared/lib/cn';

interface ERToolbarProps {
  showPanel: boolean;
  onTogglePanel: () => void;
  onConvert: () => void;
}

const ATTR_KINDS: { value: AttributeKind; label: string }[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'key', label: 'Key' },
  { value: 'multivalued', label: 'Multivalued' },
  { value: 'derived', label: 'Derived' },
  { value: 'composite', label: 'Composite' },
];

const CARDINALITIES: { value: Cardinality; title: string }[] = [
  { value: '1:1', title: 'One to one' },
  { value: '1:N', title: 'One to many' },
  { value: 'M:N', title: 'Many to many' },
];

const iconButton = cn(toolbarButtonClass(), 'w-9 justify-center px-0');

export function ERToolbar({ showPanel, onTogglePanel, onConvert }: ERToolbarProps) {
  const store = useERStore();
  const flow = useReactFlow();
  const isEmpty = store.entities.length === 0 && store.attributes.length === 0 && store.relationships.length === 0;

  /** The centre of what is on screen, in diagram coordinates. */
  const viewCentre = () => {
    const rect = document.querySelector('.er-canvas-wrapper')?.getBoundingClientRect();
    if (!rect) return { x: 200, y: 160 };
    return flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  };

  /** Refit the view if a node just added landed outside what is on screen. */
  const reveal = (position: { x: number; y: number }, size: { width: number; height: number }) => {
    const rect = document.querySelector('.er-canvas-wrapper')?.getBoundingClientRect();
    if (!rect) return;
    const topLeft = flow.screenToFlowPosition({ x: rect.left + 16, y: rect.top + 16 });
    const bottomRight = flow.screenToFlowPosition({ x: rect.right - 16, y: rect.bottom - 16 });
    const visible =
      position.x >= topLeft.x &&
      position.y >= topLeft.y &&
      position.x + size.width <= bottomRight.x &&
      position.y + size.height <= bottomRight.y;
    if (!visible) window.setTimeout(() => void flow.fitView({ ...FIT_VIEW_OPTIONS, duration: 280 }), 30);
  };

  const handleTidy = () => {
    store.applyLayout(layoutDiagram(store.getDiagram()));
  };

  const handleExport = async () => {
    const viewport = document.querySelector<HTMLElement>('.er-canvas-wrapper .react-flow__viewport');
    if (!viewport) return;
    const bounds = getNodesBounds(flow.getNodes());
    const pad = 48;
    const width = Math.ceil(bounds.width + pad * 2);
    const height = Math.ceil(bounds.height + pad * 2);
    const vp = getViewportForBounds(bounds, width, height, 1, 1, 0);
    try {
      const dataUrl = await toPng(viewport, {
        backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || undefined,
        width,
        height,
        pixelRatio: 2,
        style: {
          width: `${width}px`,
          height: `${height}px`,
          transform: `translate(${vp.x}px, ${vp.y}px) scale(1)`,
        },
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'er-diagram.png';
      a.click();
    } catch {
      toast.error('Export failed', { description: 'The diagram could not be rendered to an image.' });
    }
  };

  const handleClear = () => {
    store.clear();
    toast.success('Diagram cleared', {
      duration: 6000,
      action: { label: 'Undo', onClick: () => useERStore.getState().undo() },
    });
  };

  return (
    <div className="relative z-20 shrink-0 border-b border-border bg-surface-soft px-4 py-2.5 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {/* Add */}
        <AddMenu label="Entity" icon={<Box size={14} className="shrink-0 text-violet-400" />}>
          {() => (
            <EntityForm
              onAdd={(name, isWeak) => {
                const position = placeNewEntity(store.getDiagram(), name, viewCentre());
                const id = store.addEntity(name, position, isWeak);
                store.setSelectedId(id);
                reveal(position, entitySize(name));
              }}
            />
          )}
        </AddMenu>
        <AddMenu
          label="Attribute"
          icon={<Circle size={14} className="shrink-0 text-amber-400" />}
          disabled={store.entities.length === 0}
          title={store.entities.length === 0 ? 'Add an entity first' : undefined}
        >
          {() => (
            <AttributeForm
              onAdd={(name, kind, entityId) => {
                const position = placeNewAttribute(store.getDiagram(), entityId, name);
                store.addAttribute(name, kind, entityId, position);
                reveal(position, attributeSize(name));
              }}
            />
          )}
        </AddMenu>
        <AddMenu
          label="Relationship"
          icon={<Diamond size={14} className="shrink-0 text-sky-400" />}
          disabled={store.entities.length < 2}
          title={store.entities.length < 2 ? 'Add two entities first' : undefined}
        >
          {() => (
            <RelationshipForm
              onAdd={(name, cardinality, entities) => {
                const position = placeNewRelationship(store.getDiagram(), entities, name);
                store.addRelationship(name, cardinality, entities, position);
                reveal(position, relationshipSize(name));
              }}
            />
          )}
        </AddMenu>

        <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

        <button type="button" onClick={store.undo} disabled={!store.canUndo} className={iconButton} title="Undo (Ctrl+Z)">
          <Undo2 size={15} />
        </button>
        <button type="button" onClick={store.redo} disabled={!store.canRedo} className={iconButton} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={15} />
        </button>
        <button
          type="button"
          onClick={handleTidy}
          disabled={store.entities.length === 0}
          className={toolbarButtonClass()}
          title="Arrange every node automatically"
        >
          <LayoutGrid size={14} className="shrink-0 text-green-400" />
          <span className="hidden md:inline">Tidy up</span>
        </button>

        <div className="ml-auto flex items-center gap-2">
          {/* Examples */}
          <ToolbarMenu
            title="Examples"
            align="end"
            panelClassName="w-72"
            trigger={
              <>
                <BookOpen size={14} className="shrink-0 text-amber-400" />
                <span className="hidden md:inline">Examples</span>
              </>
            }
          >
            {(close) => (
              <>
                <MenuLabel>Load a diagram</MenuLabel>
                {ER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      store.loadDiagram(preset.build());
                    }}
                    className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted"
                  >
                    <span className="text-[13px] text-foreground/90">{preset.label}</span>
                    <span className="text-xs text-muted-foreground">{preset.description}</span>
                  </button>
                ))}
              </>
            )}
          </ToolbarMenu>

          <button
            type="button"
            onClick={onTogglePanel}
            aria-pressed={showPanel}
            className={cn(toolbarButtonClass(showPanel), 'w-9 justify-center px-0')}
            title={showPanel ? 'Hide side panel' : 'Show side panel'}
          >
            <PanelRight size={15} className={showPanel ? 'text-violet-400' : undefined} />
          </button>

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
                  icon={<Download size={14} />}
                  iconClassName="text-blue-400"
                  label="Export as PNG"
                  disabled={store.entities.length === 0}
                  onClick={() => {
                    close();
                    void handleExport();
                  }}
                />
                <MenuItem
                  icon={<Trash2 size={14} />}
                  label="Delete selected"
                  hint="Del"
                  disabled={!store.selectedId}
                  onClick={() => {
                    close();
                    if (store.selectedId) store.removeNode(store.selectedId);
                  }}
                />
                <MenuDivider />
                <MenuItem
                  icon={<Eraser size={14} />}
                  label="Clear diagram"
                  danger
                  disabled={isEmpty}
                  onClick={() => {
                    close();
                    handleClear();
                  }}
                />
              </>
            )}
          </ToolbarMenu>

          <div className="mx-0.5 hidden h-5 w-px bg-border sm:block" />

          <button
            type="button"
            onClick={onConvert}
            disabled={store.entities.length === 0}
            className="qc-sandbox-run-btn inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition-all duration-200"
          >
            <ArrowRightLeft size={14} />
            <span className="hidden sm:inline">Convert to tables</span>
            <span className="sm:hidden">Tables</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────── Add menus ───────────── */

function AddMenu({
  label,
  icon,
  disabled,
  title,
  children,
}: {
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  title?: string;
  children: () => ReactNode;
}) {
  return (
    <ToolbarMenu
      title={title ?? `Add ${label.toLowerCase()}`}
      disabled={disabled}
      panelClassName="w-80 p-3"
      trigger={
        <>
          <Plus size={13} className="-mr-1 shrink-0 opacity-60" />
          {icon}
          <span className="hidden sm:inline">{label}</span>
        </>
      }
    >
      {children}
    </ToolbarMenu>
  );
}

function useNameField() {
  const [name, setName] = useState('');
  // Bumped after each add so the name box takes focus back from the Add button.
  const [focusKey, setFocusKey] = useState(0);
  const reset = () => {
    setName('');
    setFocusKey((k) => k + 1);
  };
  return { name, setName, focusKey, reset };
}

function NameInput({
  field,
  placeholder,
  onSubmit,
}: {
  field: ReturnType<typeof useNameField>;
  placeholder: string;
  onSubmit: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const { focusKey } = field;
  useEffect(() => {
    if (focusKey > 0) ref.current?.focus();
  }, [focusKey]);

  return (
    <input
      ref={ref}
      autoFocus
      value={field.name}
      onChange={(e) => field.setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSubmit();
        }
      }}
      placeholder={placeholder}
      spellCheck={false}
      className="qc-field h-9 w-full rounded-lg px-3 text-sm outline-none"
    />
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="mb-1.5 mt-3 text-[11px] font-medium text-muted-foreground">{children}</p>;
}

function Chip({ active, onClick, children, title }: { active: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={cn(
        'inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-medium transition-colors',
        active
          ? 'border-primary/40 bg-primary/12 text-foreground'
          : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function SubmitRow({ disabled, onSubmit, note }: { disabled: boolean; onSubmit: () => void; note?: ReactNode }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{note ?? 'Enter to add · Esc to close'}</span>
      <button
        type="button"
        onClick={onSubmit}
        disabled={disabled}
        className="qc-sandbox-run-btn inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
      >
        <Plus size={13} />
        Add
      </button>
    </div>
  );
}

function EntityForm({ onAdd }: { onAdd: (name: string, isWeak: boolean) => void }) {
  const field = useNameField();
  const [isWeak, setIsWeak] = useState(false);
  const submit = () => {
    const name = field.name.trim();
    if (!name) return;
    onAdd(name, isWeak);
    field.reset();
  };

  return (
    <div>
      <NameInput field={field} placeholder="Entity name, e.g. Student" onSubmit={submit} />
      <FieldLabel>Type</FieldLabel>
      <div className="flex gap-1.5">
        <Chip active={!isWeak} onClick={() => setIsWeak(false)}>
          Strong
        </Chip>
        <Chip active={isWeak} onClick={() => setIsWeak(true)} title="Identified through another entity">
          Weak
        </Chip>
      </div>
      <SubmitRow disabled={!field.name.trim()} onSubmit={submit} />
    </div>
  );
}

function EntityChips({ value, onChange, exclude }: { value: string; onChange: (id: string) => void; exclude?: string }) {
  const entities = useERStore((s) => s.entities);
  return (
    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
      {entities.map((e) => (
        <Chip key={e.id} active={value === e.id} onClick={() => onChange(e.id)}>
          <span className={cn(e.id === exclude && 'opacity-50')}>{e.name}</span>
        </Chip>
      ))}
    </div>
  );
}

function AttributeForm({ onAdd }: { onAdd: (name: string, kind: AttributeKind, entityId: string) => void }) {
  const field = useNameField();
  const [kind, setKind] = useState<AttributeKind>('regular');
  // Default to the entity that is selected (or owns the selected attribute).
  const [entityId, setEntityId] = useState(() => {
    const { entities, attributes, selectedId } = useERStore.getState();
    if (entities.some((e) => e.id === selectedId)) return selectedId!;
    return attributes.find((a) => a.id === selectedId)?.entityId ?? entities[0]?.id ?? '';
  });

  const submit = () => {
    const name = field.name.trim();
    if (!name || !entityId) return;
    onAdd(name, kind, entityId);
    field.reset();
    if (kind === 'key') setKind('regular');
  };

  return (
    <div>
      <NameInput field={field} placeholder="Attribute name, e.g. student_id" onSubmit={submit} />
      <FieldLabel>Belongs to</FieldLabel>
      <EntityChips value={entityId} onChange={setEntityId} />
      <FieldLabel>Kind</FieldLabel>
      <div className="flex flex-wrap gap-1.5">
        {ATTR_KINDS.map((k) => (
          <Chip key={k.value} active={kind === k.value} onClick={() => setKind(k.value)}>
            {k.label}
          </Chip>
        ))}
      </div>
      <SubmitRow disabled={!field.name.trim() || !entityId} onSubmit={submit} />
    </div>
  );
}

function RelationshipForm({
  onAdd,
}: {
  onAdd: (name: string, cardinality: Cardinality, entities: [string, string]) => void;
}) {
  const field = useNameField();
  const [cardinality, setCardinality] = useState<Cardinality>('1:N');
  const [first, setFirst] = useState(() => useERStore.getState().entities[0]?.id ?? '');
  const [second, setSecond] = useState(() => useERStore.getState().entities[1]?.id ?? '');
  const same = first === second;

  const submit = () => {
    const name = field.name.trim();
    if (!name || !first || !second || same) return;
    onAdd(name, cardinality, [first, second]);
    field.reset();
  };

  return (
    <div>
      <NameInput field={field} placeholder="Relationship name, e.g. enrolls" onSubmit={submit} />
      <FieldLabel>From</FieldLabel>
      <EntityChips value={first} onChange={setFirst} />
      <FieldLabel>Cardinality</FieldLabel>
      <div className="flex gap-1.5">
        {CARDINALITIES.map((c) => (
          <Chip key={c.value} active={cardinality === c.value} onClick={() => setCardinality(c.value)} title={c.title}>
            <span className="font-mono">{c.value}</span>
          </Chip>
        ))}
      </div>
      <FieldLabel>To</FieldLabel>
      <EntityChips value={second} onChange={setSecond} exclude={first} />
      <SubmitRow
        disabled={!field.name.trim() || !first || !second || same}
        onSubmit={submit}
        note={same ? <span className="text-amber-500">Pick two different entities</span> : undefined}
      />
    </div>
  );
}
