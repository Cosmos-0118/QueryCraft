'use client';

import type { AlgebraNode, AlgebraOperationType } from '@/features/algebra/types';
import { cn } from '@/shared/lib/cn';
import { GitBranch, Table2 } from 'lucide-react';

interface ExpressionTreeProps {
  tree: AlgebraNode;
  activeNodeId?: string;
  onNodeClick?: (nodeId: string) => void;
  className?: string;
}

/* ── Sizing ───────────────────────────────────────────── */

const NODE_H = 36;
const BADGE_W = 28;
const CHAR_W = 7;        // approximate width per character at 11px font
const MIN_LABEL_W = 50;
const NODE_PAD = 20;     // horizontal padding inside the node
const V_GAP = 28;
const H_GAP = 16;

/* ── Layout types ─────────────────────────────────────── */

interface TreeLayout {
  node: AlgebraNode;
  x: number;
  y: number;
  w: number;             // actual node width
  label: string;
  children: TreeLayout[];
}

/* ── Label formatting ─────────────────────────────────── */

function getLabel(node: AlgebraNode): string {
  if (node.operation === 'relation') return node.relationName ?? node.label;
  const detail = node.condition ?? node.columns?.join(', ') ?? node.newName ?? '';
  // Operators without an argument (joins, set operations) would only repeat their symbol.
  return detail || (OP_META[node.operation]?.name ?? node.label);
}

function nodeWidth(label: string): number {
  const textW = Math.max(label.length * CHAR_W, MIN_LABEL_W);
  return BADGE_W + textW + NODE_PAD;
}

/* ── Tree layout algorithm ────────────────────────────── */

function layoutTree(node: AlgebraNode, depth: number = 0): TreeLayout {
  const label = getLabel(node);
  const w = nodeWidth(label);

  if (node.children.length === 0) {
    return { node, x: 0, y: depth * (NODE_H + V_GAP), w, label, children: [] };
  }

  const childLayouts = node.children.map((c) => layoutTree(c, depth + 1));
  const subtreeWidths = childLayouts.map((c) => getSubtreeWidth(c));
  const totalW = subtreeWidths.reduce((a, b) => a + b, 0) + (childLayouts.length - 1) * H_GAP;

  let offsetX = -totalW / 2;
  childLayouts.forEach((cl, i) => {
    shiftX(cl, offsetX + subtreeWidths[i] / 2);
    offsetX += subtreeWidths[i] + H_GAP;
  });

  return { node, x: 0, y: depth * (NODE_H + V_GAP), w, label, children: childLayouts };
}

function getSubtreeWidth(layout: TreeLayout): number {
  if (layout.children.length === 0) return layout.w;
  const all = flattenLayout(layout);
  let minLeft = Infinity;
  let maxRight = -Infinity;
  for (const n of all) {
    minLeft = Math.min(minLeft, n.x - n.w / 2);
    maxRight = Math.max(maxRight, n.x + n.w / 2);
  }
  return maxRight - minLeft;
}

function shiftX(layout: TreeLayout, dx: number) {
  layout.x += dx;
  layout.children.forEach((c) => shiftX(c, dx));
}

function flattenLayout(layout: TreeLayout): TreeLayout[] {
  return [layout, ...layout.children.flatMap(flattenLayout)];
}

/* ── Operation metadata ───────────────────────────────── */

export const OP_META: Record<AlgebraOperationType, { symbol: string; name: string; color: string }> = {
  selection:        { symbol: 'σ',  name: 'selection',        color: 'var(--hue-amber)' },
  projection:       { symbol: 'π',  name: 'projection',       color: 'var(--hue-blue)' },
  natural_join:     { symbol: '⋈',  name: 'natural join',     color: 'var(--hue-emerald)' },
  equi_join:        { symbol: '⋈',  name: 'equi join',        color: 'var(--hue-emerald)' },
  theta_join:       { symbol: '⋈θ', name: 'theta join',       color: 'var(--hue-teal)' },
  left_outer_join:  { symbol: '⟕',  name: 'left outer join',  color: 'var(--hue-cyan)' },
  right_outer_join: { symbol: '⟖',  name: 'right outer join', color: 'var(--hue-cyan)' },
  full_outer_join:  { symbol: '⟗',  name: 'full outer join',  color: 'var(--hue-sky)' },
  semi_join:        { symbol: '⋉',  name: 'semi join',        color: 'var(--hue-green)' },
  anti_join:        { symbol: '▷',  name: 'anti join',        color: 'var(--hue-rose)' },
  union:            { symbol: '∪',  name: 'union',            color: 'var(--hue-violet)' },
  intersection:     { symbol: '∩',  name: 'intersection',     color: 'var(--hue-purple)' },
  difference:       { symbol: '−',  name: 'difference',       color: 'var(--hue-red)' },
  division:         { symbol: '÷',  name: 'division',         color: 'var(--hue-fuchsia)' },
  cartesian:        { symbol: '×',  name: 'cartesian product', color: 'var(--hue-orange)' },
  rename:           { symbol: 'ρ',  name: 'rename',           color: 'var(--hue-cyan)' },
  aggregation:      { symbol: 'γ',  name: 'aggregation',      color: 'var(--hue-pink)' },
  sort:             { symbol: 'τ',  name: 'sort',             color: 'var(--hue-orange)' },
  relation:         { symbol: '',   name: 'relation',         color: 'var(--muted-foreground)' },
};

/** Theme colors are CSS variables, so transparency goes through color-mix. */
function alpha(color: string, percent: number) {
  return `color-mix(in oklab, ${color} ${percent}%, transparent)`;
}

/* ── Component ────────────────────────────────────────── */

export function ExpressionTree({ tree, activeNodeId, onNodeClick, className }: ExpressionTreeProps) {
  const root = layoutTree(tree);
  const allNodes = flattenLayout(root);

  // Compute SVG bounds from actual node widths
  let minLeft = Infinity;
  let maxRight = -Infinity;
  let maxBottom = 0;
  for (const n of allNodes) {
    minLeft = Math.min(minLeft, n.x - n.w / 2);
    maxRight = Math.max(maxRight, n.x + n.w / 2);
    maxBottom = Math.max(maxBottom, n.y + NODE_H);
  }

  const pad = 20;
  const svgW = maxRight - minLeft + pad * 2;
  const svgH = maxBottom + pad * 2;
  const ox = -minLeft + pad;
  const oy = pad;

  return (
    <div className={cn('qc-sandbox-surface-soft flex flex-col overflow-hidden rounded-xl', className)}>
      <div
        className="flex items-center gap-2 border-b px-4 py-2.5"
        style={{ borderColor: 'var(--sandbox-border-soft)' }}
      >
        <GitBranch className="h-3.5 w-3.5 text-violet-400" />
        <span className="text-[13px] font-medium text-foreground/90">Expression tree</span>
        <span className="ml-auto text-[11px] text-muted-foreground">Click a node to inspect its result</span>
      </div>
      <div className="flex flex-1 items-center overflow-x-auto p-3">
        <svg
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="mx-auto block"
        >
          {/* Edges */}
          {renderEdges(root, ox, oy)}

          {/* Nodes */}
          {allNodes.map((lay) => {
            const isActive = activeNodeId === lay.node.id;
            const meta = OP_META[lay.node.operation] ?? OP_META.relation;
            const color = meta.color;
            const cx = Math.round(lay.x + ox);
            const cy = Math.round(lay.y + oy);
            const halfW = Math.round(lay.w / 2);
            const isRelation = lay.node.operation === 'relation';

            return (
              <g
                key={lay.node.id}
                transform={`translate(${cx},${cy})`}
                onClick={() => onNodeClick?.(lay.node.id)}
                className="cursor-pointer"
              >
                <title>{lay.node.label}</title>
                <rect
                  x={-halfW + 0.5}
                  y={0.5}
                  width={halfW * 2 - 1}
                  height={NODE_H - 1}
                  rx={8}
                  style={{
                    fill: `color-mix(in oklab, ${color} ${isActive ? 14 : 6}%, var(--card))`,
                    stroke: alpha(color, isActive ? 70 : 28),
                  }}
                  strokeWidth={1}
                />
                <line
                  x1={-halfW + BADGE_W + 0.5}
                  x2={-halfW + BADGE_W + 0.5}
                  y1={8}
                  y2={NODE_H - 8}
                  style={{ stroke: alpha(color, isActive ? 40 : 18) }}
                  strokeWidth={1}
                />

                {isRelation ? (
                  <Table2
                    x={-halfW + BADGE_W / 2 - 6}
                    y={NODE_H / 2 - 6}
                    width={12}
                    height={12}
                    style={{ color }}
                  />
                ) : (
                  <text
                    x={-halfW + BADGE_W / 2}
                    y={NODE_H / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    style={{ fill: color, fontSize: 13, fontWeight: 700 }}
                  >
                    {meta.symbol}
                  </text>
                )}

                <text
                  x={-halfW + BADGE_W + (lay.w - BADGE_W) / 2}
                  y={NODE_H / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{
                    fill: isActive ? 'var(--foreground)' : 'color-mix(in oklab, var(--foreground) 78%, transparent)',
                    fontSize: 11,
                    fontWeight: isActive ? 600 : 400,
                    fontFamily: 'var(--font-mono), monospace',
                  }}
                >
                  {lay.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/* ── Edge rendering ───────────────────────────────────── */

function renderEdges(layout: TreeLayout, ox: number, oy: number): React.ReactNode[] {
  const edges: React.ReactNode[] = [];
  for (const child of layout.children) {
    const x1 = layout.x + ox;
    const y1 = layout.y + oy + NODE_H;
    const x2 = child.x + ox;
    const y2 = child.y + oy;
    const midY = (y1 + y2) / 2;

    edges.push(
      <path
        key={`${layout.node.id}-${child.node.id}`}
        d={`M${x1},${y1} C${x1},${midY} ${x2},${midY} ${x2},${y2}`}
        fill="none"
        style={{ stroke: 'var(--sandbox-border-strong)' }}
        strokeWidth={1.2}
        strokeDasharray="4 3"
      />,
    );
    edges.push(...renderEdges(child, ox, oy));
  }
  return edges;
}
