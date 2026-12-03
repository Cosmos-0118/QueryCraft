'use client';

import { useState, type ReactNode } from 'react';
import { Box, Circle, Diamond, Trash2 } from 'lucide-react';
import { useERStore } from '@/features/er-builder/store';
import type { AttributeKind, Cardinality } from '@/features/er-builder/types';
import { cn } from '@/shared/lib/cn';

const KINDS: { value: AttributeKind; label: string }[] = [
  { value: 'regular', label: 'Regular' },
  { value: 'key', label: 'Key' },
  { value: 'multivalued', label: 'Multivalued' },
  { value: 'derived', label: 'Derived' },
  { value: 'composite', label: 'Composite' },
];

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{children}</p>;
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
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

export function PropertiesPanel() {
  const store = useERStore();
  const { selectedId, entities, attributes, relationships } = store;

  const entity = entities.find((e) => e.id === selectedId);
  const attribute = attributes.find((a) => a.id === selectedId);
  const relationship = relationships.find((r) => r.id === selectedId);
  const selected = entity ?? attribute ?? relationship;

  const [editName, setEditName] = useState(selected?.name ?? '');
  const [prevId, setPrevId] = useState(selectedId);
  if (prevId !== selectedId) {
    setPrevId(selectedId);
    setEditName(selected?.name ?? '');
  }

  if (!selected) return <NotationGuide />;

  const saveName = () => {
    const name = editName.trim();
    if (!name || name === selected.name) return;
    if (entity) store.updateEntity(entity.id, { name });
    else if (attribute) store.updateAttribute(attribute.id, { name });
    else if (relationship) store.updateRelationship(relationship.id, { name });
  };

  const kindLabel = entity ? (entity.isWeak ? 'Weak entity' : 'Entity') : attribute ? 'Attribute' : 'Relationship';
  const KindIcon = entity ? Box : attribute ? Circle : Diamond;
  const kindColor = entity ? 'text-violet-400' : attribute ? 'text-amber-400' : 'text-sky-400';

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <KindIcon size={14} className={kindColor} />
          {kindLabel}
        </div>

        <div>
          <Label>Name</Label>
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
            spellCheck={false}
            className="qc-field h-9 w-full rounded-lg px-3 text-sm outline-none"
          />
        </div>

        {entity && (
          <>
            <div>
              <Label>Type</Label>
              <div className="flex gap-1.5">
                <Option active={!entity.isWeak} onClick={() => store.updateEntity(entity.id, { isWeak: false })}>
                  Strong
                </Option>
                <Option active={entity.isWeak} onClick={() => store.updateEntity(entity.id, { isWeak: true })}>
                  Weak
                </Option>
              </div>
            </div>
            <div>
              <Label>Attributes</Label>
              {attributes.some((a) => a.entityId === entity.id) ? (
                <div className="-mx-1.5">
                  {attributes
                    .filter((a) => a.entityId === entity.id)
                    .map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => store.setSelectedId(a.id)}
                        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[13px] transition-colors hover:bg-muted"
                      >
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate',
                            a.kind === 'key' ? 'font-semibold text-foreground underline underline-offset-2' : 'text-foreground/90',
                            a.kind === 'derived' && 'italic text-muted-foreground',
                          )}
                        >
                          {a.name}
                        </span>
                        {a.kind !== 'regular' && <span className="text-[11px] text-muted-foreground">{a.kind}</span>}
                      </button>
                    ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">None yet. Use Attribute in the toolbar to add one.</p>
              )}
            </div>
          </>
        )}

        {attribute && (
          <>
            <div>
              <Label>Kind</Label>
              <div className="flex flex-wrap gap-1.5">
                {KINDS.map((k) => (
                  <Option
                    key={k.value}
                    active={attribute.kind === k.value}
                    onClick={() => store.updateAttribute(attribute.id, { kind: k.value })}
                  >
                    {k.label}
                  </Option>
                ))}
              </div>
            </div>
            <div>
              <Label>Belongs to</Label>
              <div className="flex flex-wrap gap-1.5">
                {entities.map((e) => (
                  <Option
                    key={e.id}
                    active={attribute.entityId === e.id}
                    onClick={() => store.updateAttribute(attribute.id, { entityId: e.id })}
                  >
                    {e.name}
                  </Option>
                ))}
              </div>
            </div>
          </>
        )}

        {relationship && (
          <>
            <div>
              <Label>Cardinality</Label>
              <div className="flex gap-1.5">
                {(['1:1', '1:N', 'M:N'] as Cardinality[]).map((c) => (
                  <Option
                    key={c}
                    active={relationship.cardinality === c}
                    onClick={() => store.updateRelationship(relationship.id, { cardinality: c })}
                  >
                    <span className="font-mono">{c}</span>
                  </Option>
                ))}
              </div>
            </div>
            <div>
              <Label>Connects</Label>
              <div className="space-y-1">
                {relationship.entities.map((id, i) => {
                  const e = entities.find((x) => x.id === id);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => e && store.setSelectedId(e.id)}
                      className="flex w-full items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-muted"
                    >
                      <span className="min-w-0 flex-1 truncate text-foreground/90">{e?.name ?? 'Missing entity'}</span>
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {relationship.cardinality.split(':')[i]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="border-t border-border p-3">
        <button
          type="button"
          onClick={() => store.removeNode(selected.id)}
          className="flex h-8 w-full items-center justify-center gap-2 rounded-lg text-xs font-medium text-danger transition-colors hover:bg-danger/10"
        >
          <Trash2 size={13} />
          Delete {kindLabel.toLowerCase()}
        </button>
      </div>
    </div>
  );
}

/* ───────────── Nothing selected ───────────── */

function NotationGuide() {
  const line = 'color-mix(in oklab, var(--muted-foreground) 60%, var(--border))';
  const rows: { label: string; shape: ReactNode }[] = [
    { label: 'Entity', shape: <span className="block h-4 w-8 rounded-[3px] border-[1.5px]" style={{ borderColor: line }} /> },
    {
      label: 'Weak entity',
      shape: (
        <span
          className="block h-4 w-8 rounded-[3px] border-[1.5px]"
          style={{ borderColor: line, boxShadow: `inset 0 0 0 2px var(--card), inset 0 0 0 3.25px ${line}` }}
        />
      ),
    },
    { label: 'Attribute', shape: <span className="block h-4 w-8 rounded-[50%] border-[1.25px]" style={{ borderColor: line }} /> },
    {
      label: 'Key attribute',
      shape: (
        <span className="flex h-4 w-8 items-center justify-center rounded-[50%] border-[1.25px] text-[8px] font-bold underline" style={{ borderColor: line }}>
          id
        </span>
      ),
    },
    {
      label: 'Multivalued',
      shape: (
        <span
          className="block h-4 w-8 rounded-[50%] border-[1.25px]"
          style={{ borderColor: line, boxShadow: `inset 0 0 0 2px var(--card), inset 0 0 0 3.25px ${line}` }}
        />
      ),
    },
    {
      label: 'Derived',
      shape: <span className="block h-4 w-8 rounded-[50%] border-[1.25px] border-dashed" style={{ borderColor: line }} />,
    },
    {
      label: 'Relationship',
      shape: (
        <svg width="32" height="18" viewBox="0 0 32 18" className="block">
          <polygon points="16,1 31,9 16,17 1,9" fill="none" strokeWidth="1.25" style={{ stroke: line }} />
        </svg>
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col overflow-y-auto p-4">
      <p className="text-sm font-medium text-foreground">Nothing selected</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        Click a shape to rename it or change its kind. Drag to move it.
      </p>

      <p className="mb-2 mt-6 text-[11px] font-medium text-muted-foreground">Notation</p>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-3 text-[13px] text-foreground/90">
            <span className="flex w-8 justify-center">{row.shape}</span>
            {row.label}
          </div>
        ))}
      </div>

      <p className="mb-2 mt-6 text-[11px] font-medium text-muted-foreground">Shortcuts</p>
      <dl className="space-y-1.5 text-xs text-muted-foreground">
        {[
          ['Delete', 'Remove selected'],
          ['Ctrl Z', 'Undo'],
          ['Ctrl Shift Z', 'Redo'],
        ].map(([keys, label]) => (
          <div key={keys} className="flex items-center justify-between">
            <dt>{label}</dt>
            <dd>
              <kbd className="qc-kbd rounded px-1.5 py-0.5 font-mono text-[10px]">{keys}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
