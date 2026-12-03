'use client';

import { type FC } from 'react';
import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps } from '@xyflow/react';

type InternalNode = NonNullable<ReturnType<typeof useInternalNode>>;

export interface FloatingEdgeData extends Record<string, unknown> {
  /** Which end the label belongs to: it is drawn just off that node's border. */
  labelAt?: 'source' | 'target';
}

function getNodeBox(node: InternalNode) {
  const w = node.measured?.width ?? node.width ?? 0;
  const h = node.measured?.height ?? node.height ?? 0;
  return {
    cx: node.internals.positionAbsolute.x + w / 2,
    cy: node.internals.positionAbsolute.y + h / 2,
    hw: w / 2,
    hh: h / 2,
  };
}

/**
 * The point where the line towards (targetX, targetY) leaves a node, using each
 * shape's real outline: rectangle (entity), diamond (relationship), ellipse (attribute).
 */
function getBoundaryPoint(node: InternalNode, targetX: number, targetY: number): [number, number] {
  const { cx, cy, hw, hh } = getNodeBox(node);
  const dx = targetX - cx;
  const dy = targetY - cy;
  if ((dx === 0 && dy === 0) || hw === 0 || hh === 0) return [cx, cy];

  let s: number;
  switch (node.type) {
    case 'relationship':
      s = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
      break;
    case 'attribute':
      s = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
      break;
    default:
      s = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity);
  }
  return [cx + dx * s, cy + dy * s];
}

export const FloatingEdge: FC<EdgeProps> = ({ id, source, target, style, label, data }) => {
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  if (!sourceNode || !targetNode) return null;

  const sBox = getNodeBox(sourceNode);
  const tBox = getNodeBox(targetNode);
  const [sx, sy] = getBoundaryPoint(sourceNode, tBox.cx, tBox.cy);
  const [tx, ty] = getBoundaryPoint(targetNode, sBox.cx, sBox.cy);

  let labelX = (sx + tx) / 2;
  let labelY = (sy + ty) / 2;
  const labelAt = (data as FloatingEdgeData | undefined)?.labelAt;
  if (labelAt) {
    // Sit the cardinality close to its entity, but never past the middle of a short line.
    const [ax, ay, bx, by] = labelAt === 'source' ? [sx, sy, tx, ty] : [tx, ty, sx, sy];
    const length = Math.hypot(bx - ax, by - ay);
    const t = length > 0 ? Math.min(0.5, 24 / length) : 0.5;
    labelX = ax + (bx - ax) * t;
    labelY = ay + (by - ay) * t;
  }

  return (
    <>
      <BaseEdge id={id} path={`M ${sx} ${sy} L ${tx} ${ty}`} style={style} interactionWidth={12} />
      {label !== undefined && label !== null && label !== '' && (
        <EdgeLabelRenderer>
          <div
            className="pointer-events-none absolute flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-border bg-card px-1 text-[11px] font-semibold leading-none tabular-nums text-foreground"
            style={{ transform: `translate(-50%, -50%) translate(${Math.round(labelX)}px, ${Math.round(labelY)}px)` }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
