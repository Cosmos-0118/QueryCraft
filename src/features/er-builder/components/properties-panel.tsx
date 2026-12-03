'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { useERStore } from '@/features/er-builder/store';
import type { AttributeKind, Cardinality, EREntity } from '@/features/er-builder/types';
import { cn } from '@/shared/lib/cn';

type ShapeKind = 'entity' | 'weak' | AttributeKind | 'relationship';

/** The tones the canvas draws each shape with, so panel and diagram read alike. */
const TONE: Record<ShapeKind, string> = {
  entity: 'var(--primary)',
  weak: 'var(--warning)',
  regular: 'var(--muted-foreground)',
  key: 'var(--warning)',
  multivalued: 'var(--info)',
  derived: 'var(--muted-foreground)',
  composite: 'var(--success)',
  relationship: 'var(--accent, var(--primary))',
};

const ATTRIBUTE_KINDS: { value: AttributeKind; label: string; hint: string }[] = [
  { value: 'regular', label: 'Regular', hint: 'A single, plain value' },
  { value: 'key', label: 'Key', hint: 'Uniquely identifies the entity' },
  { value: 'multivalued', label: 'Multivalued', hint: 'Can hold several values' },
  { value: 'derived', label: 'Derived', hint: 'Computed from other data' },
  { value: 'composite', label: 'Composite', hint: 'Made of smaller parts' },
];

const CARDINALITIES: Cardinality[] = ['1:1', '1:N', 'M:N'];

const toneText = (kind: ShapeKind) => `color-mix(in oklab, ${TONE[kind]} 80%, var(--foreground))`;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

/* ───────────── Building blocks ───────────── */

/** A small Chen-notation shape in the same colour the canvas uses. */
function Glyph({ kind, width = 26, height = 15 }: { kind: ShapeKind; width?: number; height?: number }) {
  const tone = TONE[kind];
  const muted = kind === 'regular' || kind === 'derived';
  const stroke: CSSProperties = {
    stroke: `color-mix(in oklab, ${tone} ${muted ? 55 : 80}%, var(--border))`,
    fill: muted ? 'none' : `color-mix(in oklab, ${tone} 14%, transparent)`,
    strokeWidth: 1.25,
  };
  const inner: CSSProperties = { ...stroke, fill: 'none' };
  const w = 28;
  const h = 16;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${w} ${h}`} className="block shrink-0" aria-hidden>
      {(kind === 'entity' || kind === 'weak') && <rect x="1" y="1" width="26" height="14" rx="2" style={stroke} />}
      {kind === 'weak' && <rect x="3.75" y="3.75" width="20.5" height="8.5" rx="1" style={inner} />}
      {kind === 'relationship' && <polygon points="14,1 27,8 14,15 1,8" style={stroke} />}
      {kind !== 'entity' && kind !== 'weak' && kind !== 'relationship' && (
        <ellipse
          cx="14"
          cy="8"
          rx="13"
          ry="7"
          style={{ ...stroke, strokeDasharray: kind === 'derived' ? '3 2' : undefined }}
        />
      )}
      {kind === 'multivalued' && <ellipse cx="14" cy="8" rx="10" ry="4.5" style={inner} />}
      {kind === 'key' && <line x1="9" y1="10.5" x2="19" y2="10.5" style={inner} />}
    </svg>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
        {aside !== undefined && <span className="text-[11px] tabular-nums text-dim-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** A bordered list of rows, styled like the table cards in the Tables tab. */
function List({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">{children}</div>;
}

function Row({
  glyph,
  title,
  subtitle,
  trailing,
  onClick,
}: {
  glyph: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-surface-hover"
    >
      {glyph}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-foreground">{title}</span>
        {subtitle && <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>}
      </span>
      {trailing}
      <ChevronRight size={14} className="shrink-0 text-dim-foreground transition-colors group-hover:text-foreground" />
    </button>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border px-3 py-3 text-center text-xs leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

function CardinalityBadge({ value }: { value: string }) {
  return (
    <span className="shrink-0 rounded border border-border bg-muted px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
      {value}
    </span>
  );
}

/** Same look as the Inspect / Tables switch above the panel. */
function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" className="flex gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-7 flex-1 rounded-md text-xs font-medium transition-colors',
            value === o.value
              ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function AttributeName({ name, kind }: { name: string; kind: AttributeKind }) {
  return (
    <span
      className={cn(
        kind === 'key' && 'font-semibold underline decoration-[1.25px] underline-offset-[3px]',
        kind === 'derived' && 'italic text-muted-foreground',
      )}
    >
      {name}
    </span>
  );
}

/* ───────────── Selected item ───────────── */

export function PropertiesPanel() {
  const store = useERStore();
  const { selectedId, entities, attributes, relationships, setSelectedId } = store;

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

  // Esc steps back to the overview, unless a field has focus.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isTyping(e.target)) setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, setSelectedId]);

  if (!selected) return <Overview />;

  const saveName = () => {
    const name = editName.trim();
    if (!name || name === selected.name) {
      setEditName(selected.name);
      return;
    }
    if (entity) store.updateEntity(entity.id, { name });
    else if (attribute) store.updateAttribute(attribute.id, { name });
    else if (relationship) store.updateRelationship(relationship.id, { name });
  };

  const shape: ShapeKind = entity ? (entity.isWeak ? 'weak' : 'entity') : attribute ? attribute.kind : 'relationship';
  const kindLabel = entity
    ? entity.isWeak
      ? 'Weak entity'
      : 'Entity'
    : attribute
      ? `${ATTRIBUTE_KINDS.find((k) => k.value === attribute.kind)?.label ?? ''} attribute`
      : 'Relationship';
  const owner = attribute ? entities.find((e) => e.id === attribute.entityId) : undefined;
  const nameOf = (id: string) => entities.find((e) => e.id === id)?.name ?? 'Missing entity';

  return (
    <div className="flex h-full flex-col">
      {/* Breadcrumb: always a way back to the list of everything. */}
      <nav className="flex shrink-0 items-center gap-0.5 border-b border-border px-2 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setSelectedId(null)}
          title="Back to overview (Esc)"
          className="inline-flex h-7 items-center gap-1 rounded-md pl-1 pr-2 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronLeft size={15} />
          Diagram
        </button>
        {owner && (
          <>
            <ChevronRight size={12} className="shrink-0 text-dim-foreground" />
            <button
              type="button"
              onClick={() => setSelectedId(owner.id)}
              className="inline-flex h-7 min-w-0 items-center rounded-md px-2 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <span className="truncate">{owner.name}</span>
            </button>
          </>
        )}
      </nav>

      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {/* Identity */}
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-12 shrink-0 items-center justify-center rounded-lg border border-border bg-card">
            <Glyph kind={shape} width={32} height={18} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
              {editName.trim() || selected.name}
            </p>
            <p className="mt-0.5 text-xs font-medium" style={{ color: toneText(shape) }}>
              {kindLabel}
            </p>
          </div>
        </div>

        <Section title="Name">
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setEditName(selected.name);
                requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
              }
            }}
            spellCheck={false}
            className="qc-field h-9 w-full rounded-lg px-3 text-sm outline-none"
          />
        </Section>

        {entity && (
          <EntityDetails
            entity={entity}
            onSetWeak={(isWeak) => store.updateEntity(entity.id, { isWeak })}
            nameOf={nameOf}
          />
        )}

        {attribute && (
          <>
            <Section title="Kind">
              <div role="radiogroup" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {ATTRIBUTE_KINDS.map((k) => {
                  const active = attribute.kind === k.value;
                  return (
                    <button
                      key={k.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => store.updateAttribute(attribute.id, { kind: k.value })}
                      className={cn(
                        'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors',
                        active ? 'bg-primary/10' : 'hover:bg-surface-hover',
                      )}
                    >
                      <Glyph kind={k.value} />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-[13px]', active ? 'font-medium text-foreground' : 'text-foreground/90')}>
                          {k.label}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">{k.hint}</span>
                      </span>
                      {active && <Check size={14} className="shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section title="Belongs to">
              <select
                value={attribute.entityId}
                onChange={(e) => store.updateAttribute(attribute.id, { entityId: e.target.value })}
                className="qc-field h-9 w-full rounded-lg px-2.5 text-sm outline-none"
              >
                {entities.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Section>
          </>
        )}

        {relationship && (
          <>
            <Section title="Cardinality">
              <Segmented
                value={relationship.cardinality}
                options={CARDINALITIES.map((c) => ({ value: c, label: <span className="font-mono">{c}</span> }))}
                onChange={(cardinality) => store.updateRelationship(relationship.id, { cardinality })}
              />
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {describeCardinality(relationship.cardinality, nameOf(relationship.entities[0]), nameOf(relationship.entities[1]))}
              </p>
            </Section>

            <Section title="Connects">
              <List>
                {relationship.entities.map((id, i) => {
                  const e = entities.find((x) => x.id === id);
                  return (
                    <Row
                      key={i}
                      glyph={<Glyph kind={e?.isWeak ? 'weak' : 'entity'} />}
                      title={e?.name ?? 'Missing entity'}
                      trailing={<CardinalityBadge value={relationship.cardinality.split(':')[i]} />}
                      onClick={() => e && setSelectedId(e.id)}
                    />
                  );
                })}
              </List>
            </Section>
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-border p-3">
        <button
          type="button"
          onClick={() => store.removeNode(selected.id)}
          className="flex h-8 w-full items-center justify-center gap-2 rounded-lg border border-border text-xs font-medium text-danger transition-colors hover:border-danger/40 hover:bg-danger/10"
        >
          <Trash2 size={13} />
          Delete {entity ? 'entity' : attribute ? 'attribute' : 'relationship'}
        </button>
      </div>
    </div>
  );
}

function describeCardinality(c: Cardinality, a: string, b: string) {
  const [left, right] = c.split(':');
  const many = (side: string) => (side === '1' ? 'one' : 'many');
  return `Each ${a} relates to ${many(right)} ${b}; each ${b} relates to ${many(left)} ${a}.`;
}

function EntityDetails({
  entity,
  onSetWeak,
  nameOf,
}: {
  entity: EREntity;
  onSetWeak: (isWeak: boolean) => void;
  nameOf: (id: string) => string;
}) {
  const attributes = useERStore((s) => s.attributes);
  const relationships = useERStore((s) => s.relationships);
  const setSelectedId = useERStore((s) => s.setSelectedId);

  const own = attributes.filter((a) => a.entityId === entity.id);
  const links = relationships.filter((r) => r.entities.includes(entity.id));

  return (
    <>
      <Section title="Type">
        <Segmented
          value={entity.isWeak ? 'weak' : 'strong'}
          options={[
            { value: 'strong', label: 'Strong' },
            { value: 'weak', label: 'Weak' },
          ]}
          onChange={(v) => onSetWeak(v === 'weak')}
        />
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {entity.isWeak
            ? 'Identified through an owner entity, via an identifying relationship.'
            : 'Identified by its own key attribute.'}
        </p>
      </Section>

      <Section title="Attributes" aside={own.length || undefined}>
        {own.length ? (
          <List>
            {own.map((a) => (
              <Row
                key={a.id}
                glyph={<Glyph kind={a.kind} />}
                title={<AttributeName name={a.name} kind={a.kind} />}
                trailing={
                  a.kind !== 'regular' && (
                    <span className="shrink-0 text-[11px]" style={{ color: toneText(a.kind) }}>
                      {a.kind}
                    </span>
                  )
                }
                onClick={() => setSelectedId(a.id)}
              />
            ))}
          </List>
        ) : (
          <Empty>No attributes yet. Use Attribute in the toolbar to add one.</Empty>
        )}
      </Section>

      <Section title="Relationships" aside={links.length || undefined}>
        {links.length ? (
          <List>
            {links.map((r) => {
              const other = r.entities[0] === entity.id ? r.entities[1] : r.entities[0];
              return (
                <Row
                  key={r.id}
                  glyph={<Glyph kind="relationship" />}
                  title={r.name}
                  subtitle={`with ${nameOf(other)}`}
                  trailing={<CardinalityBadge value={r.cardinality} />}
                  onClick={() => setSelectedId(r.id)}
                />
              );
            })}
          </List>
        ) : (
          <Empty>Not part of any relationship yet.</Empty>
        )}
      </Section>
    </>
  );
}

/* ───────────── Nothing selected ───────────── */

const LEGEND: { kind: ShapeKind; label: string }[] = [
  { kind: 'entity', label: 'Entity' },
  { kind: 'weak', label: 'Weak entity' },
  { kind: 'relationship', label: 'Relationship' },
  { kind: 'regular', label: 'Attribute' },
  { kind: 'key', label: 'Key' },
  { kind: 'multivalued', label: 'Multivalued' },
  { kind: 'derived', label: 'Derived' },
  { kind: 'composite', label: 'Composite' },
];

const SHORTCUTS: [string, string][] = [
  ['Esc', 'Back to overview'],
  ['Delete', 'Remove selected'],
  ['Ctrl Z', 'Undo'],
  ['Ctrl Shift Z', 'Redo'],
];

function Overview() {
  const entities = useERStore((s) => s.entities);
  const attributes = useERStore((s) => s.attributes);
  const relationships = useERStore((s) => s.relationships);
  const setSelectedId = useERStore((s) => s.setSelectedId);
  const empty = entities.length === 0 && relationships.length === 0;
  const nameOf = (id: string) => entities.find((e) => e.id === id)?.name ?? 'Missing entity';

  return (
    <div className="h-full space-y-6 overflow-y-auto p-4">
      <div>
        <p className="text-[15px] font-semibold text-foreground">Diagram</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {empty
            ? 'Nothing here yet. Add an entity from the toolbar, or load one of the examples.'
            : 'Pick an item below or click a shape on the canvas to edit it.'}
        </p>
      </div>

      {entities.length > 0 && (
        <Section title="Entities" aside={entities.length}>
          <List>
            {entities.map((e) => {
              const count = attributes.filter((a) => a.entityId === e.id).length;
              return (
                <Row
                  key={e.id}
                  glyph={<Glyph kind={e.isWeak ? 'weak' : 'entity'} />}
                  title={e.name}
                  subtitle={`${e.isWeak ? 'Weak · ' : ''}${count} attribute${count === 1 ? '' : 's'}`}
                  onClick={() => setSelectedId(e.id)}
                />
              );
            })}
          </List>
        </Section>
      )}

      {relationships.length > 0 && (
        <Section title="Relationships" aside={relationships.length}>
          <List>
            {relationships.map((r) => (
              <Row
                key={r.id}
                glyph={<Glyph kind="relationship" />}
                title={r.name}
                subtitle={`${nameOf(r.entities[0])} — ${nameOf(r.entities[1])}`}
                trailing={<CardinalityBadge value={r.cardinality} />}
                onClick={() => setSelectedId(r.id)}
              />
            ))}
          </List>
        </Section>
      )}

      <details open={empty} className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
          Notation
          <ChevronRight size={13} className="transition-transform group-open:rotate-90" />
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-border bg-card p-3">
          {LEGEND.map((row) => (
            <div key={row.kind} className="flex items-center gap-2.5 text-xs text-foreground/90">
              <Glyph kind={row.kind} />
              {row.kind === 'key' ? <AttributeName name={row.label} kind="key" /> : row.label}
            </div>
          ))}
        </div>
      </details>

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
          Shortcuts
          <ChevronRight size={13} className="transition-transform group-open:rotate-90" />
        </summary>
        <dl className="mt-2 space-y-2 rounded-lg border border-border bg-card p-3 text-xs">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={keys} className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="flex gap-1">
                {keys.split(' ').map((k) => (
                  <kbd key={k} className="qc-kbd rounded px-1.5 py-0.5 font-mono text-[10px]">
                    {k}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
