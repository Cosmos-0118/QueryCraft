'use client';

import { useCallback, useEffect, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  useReactFlow,
  type Node,
  type Edge,
  type NodeChange,
  type OnNodesChange,
  BackgroundVariant,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useERStore } from '@/features/er-builder/store';
import { attributeSize, entitySize, relationshipSize } from '@/features/er-builder/lib/er-layout';
import { EntityNode } from './entity-node';
import { AttributeNode } from './attribute-node';
import { RelationshipNode } from './relationship-node';
import { FloatingEdge } from './floating-edge';

const nodeTypes = {
  entity: EntityNode,
  attribute: AttributeNode,
  relationship: RelationshipNode,
};

const edgeTypes = {
  floating: FloatingEdge,
};

export const FIT_VIEW_OPTIONS = { padding: 0.12, maxZoom: 1.1 } as const;

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

export function ERCanvas() {
  const store = useERStore();
  const { fitView } = useReactFlow();

  // Undo / redo, but never while typing in a field.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        store.redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [store]);

  // Refit after a preset load or auto layout replaces every position.
  useEffect(() => {
    if (store.layoutNonce === 0) return;
    const timer = window.setTimeout(() => void fitView({ ...FIT_VIEW_OPTIONS, duration: 280 }), 30);
    return () => window.clearTimeout(timer);
  }, [store.layoutNonce, fitView]);

  // Weak entities make the relationships that own them "identifying".
  const weakIds = useMemo(() => new Set(store.entities.filter((e) => e.isWeak).map((e) => e.id)), [store.entities]);

  // Every node's size is known up front, so edges and fitView never wait on measuring.
  const nodes = useMemo<Node[]>(() => {
    const n: Node[] = [];
    for (const e of store.entities) {
      const size = entitySize(e.name);
      n.push({
        id: e.id,
        type: 'entity',
        position: e.position,
        ...size,
        measured: size,
        data: { label: e.name, isWeak: e.isWeak },
        selected: store.selectedId === e.id,
      });
    }
    for (const a of store.attributes) {
      const size = attributeSize(a.name);
      n.push({
        id: a.id,
        type: 'attribute',
        position: a.position,
        ...size,
        measured: size,
        data: { label: a.name, kind: a.kind },
        selected: store.selectedId === a.id,
      });
    }
    for (const r of store.relationships) {
      const size = relationshipSize(r.name);
      n.push({
        id: r.id,
        type: 'relationship',
        position: r.position,
        ...size,
        measured: size,
        data: {
          label: r.name,
          cardinality: r.cardinality,
          identifying: r.entities.some((id) => weakIds.has(id)),
        },
        selected: store.selectedId === r.id,
      });
    }
    return n;
  }, [store.entities, store.attributes, store.relationships, store.selectedId, weakIds]);

  // Lines touching the selected node take the accent colour so its links are easy to follow.
  const edges = useMemo<Edge[]>(() => {
    const selected = store.selectedId;
    const highlight = 'color-mix(in oklab, var(--primary) 85%, transparent)';
    const e: Edge[] = [];
    for (const attr of store.attributes) {
      const active = selected === attr.id || selected === attr.entityId;
      e.push({
        id: `attr-${attr.id}`,
        source: attr.entityId,
        target: attr.id,
        type: 'floating',
        style: {
          stroke: active ? highlight : 'color-mix(in oklab, var(--muted-foreground) 50%, transparent)',
          strokeWidth: 1.25,
        },
      });
    }
    for (const rel of store.relationships) {
      const [e1, e2] = rel.entities;
      const [left, right] = rel.cardinality.split(':');
      const style = (entityId: string) => ({
        stroke:
          selected === rel.id || selected === entityId
            ? highlight
            : 'color-mix(in oklab, var(--foreground) 45%, transparent)',
        strokeWidth: 1.5,
      });
      e.push({
        id: `rel-${rel.id}-a`,
        source: e1,
        target: rel.id,
        type: 'floating',
        label: left,
        data: { labelAt: 'source' },
        style: style(e1),
      });
      e.push({
        id: `rel-${rel.id}-b`,
        source: rel.id,
        target: e2,
        type: 'floating',
        label: right,
        data: { labelAt: 'target' },
        style: style(e2),
      });
    }
    return e;
  }, [store.attributes, store.relationships, store.selectedId]);

  const onNodesChange: OnNodesChange = useCallback(
    (changes: NodeChange[]) => {
      for (const change of changes) {
        if (change.type === 'position' && change.position) {
          const id = change.id;
          const position = { x: Math.round(change.position.x), y: Math.round(change.position.y) };
          if (store.entities.some((e) => e.id === id)) store.updateEntityPos(id, position);
          else if (store.attributes.some((a) => a.id === id)) store.updateAttributePos(id, position);
          else if (store.relationships.some((r) => r.id === id)) store.updateRelationshipPos(id, position);
        }
        if (change.type === 'select') {
          if (change.selected) store.setSelectedId(change.id);
          else if (store.selectedId === change.id) store.setSelectedId(null);
        }
      }
    },
    [store],
  );

  return (
    <div
      className="er-canvas-wrapper relative h-full w-full overflow-hidden"
      style={{ background: 'var(--sandbox-editor-bg)' }}
    >
      <style>{`
        .er-canvas-wrapper .react-flow__node:focus,
        .er-canvas-wrapper .react-flow__node:focus-visible { outline: none; }
        .er-canvas-wrapper .react-flow__edge-path { stroke-linecap: round; }
      `}</style>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onPaneClick={() => store.setSelectedId(null)}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        deleteKeyCode={['Backspace', 'Delete']}
        onNodesDelete={(deleted) => deleted.forEach((n) => store.removeNode(n.id))}
        minZoom={0.2}
        maxZoom={2}
        snapToGrid
        snapGrid={[4, 4]}
        nodeDragThreshold={2}
        selectNodesOnDrag={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color="color-mix(in oklab, var(--muted-foreground) 28%, transparent)"
        />
        <Controls
          showInteractive={false}
          fitViewOptions={FIT_VIEW_OPTIONS}
          className="!m-3 !overflow-hidden !rounded-lg !border !border-border !bg-card !shadow-none [&>button]:!h-7 [&>button]:!w-7 [&>button]:!border-border [&>button]:!bg-transparent [&>button]:!fill-muted-foreground [&>button]:!text-muted-foreground [&>button:hover]:!bg-muted"
        />
      </ReactFlow>
    </div>
  );
}
