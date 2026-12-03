'use client';

import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { relationshipSize } from '@/features/er-builder/lib/er-layout';
import { HIDDEN_HANDLE } from './node-style';

interface RelationshipData {
  label: string;
  cardinality: string;
  /** True when it ties a weak entity to its owner: drawn as a double diamond. */
  identifying?: boolean;
}

export const RelationshipNode = memo(function RelationshipNode({ data, selected }: NodeProps) {
  const { label, cardinality, identifying } = data as unknown as RelationshipData;
  const { width: w, height: h } = relationshipSize(label);
  const line = selected
    ? 'color-mix(in oklab, var(--primary) 90%, var(--border))'
    : 'color-mix(in oklab, var(--accent, var(--primary)) 62%, var(--border))';

  // Keep the stroke fully inside the box so edges meet it exactly.
  const outer = `${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}`;
  const inset = 5;
  const ratio = (h / 2) / (w / 2);
  const dx = inset / ratio;
  const inner = `${w / 2},${1 + inset} ${w - 1 - dx},${h / 2} ${w / 2},${h - 1 - inset} ${1 + dx},${h / 2}`;

  return (
    <div className="relative flex items-center justify-center" style={{ width: w, height: h }} title={`${label} (${cardinality})`}>
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="absolute inset-0 overflow-visible"
        shapeRendering="geometricPrecision"
      >
        {selected && (
          <polygon
            points={outer}
            fill="none"
            strokeWidth={6}
            strokeLinejoin="round"
            style={{ stroke: 'color-mix(in oklab, var(--primary) 22%, transparent)' }}
          />
        )}
        <polygon
          points={outer}
          strokeWidth={1.5}
          strokeLinejoin="round"
          style={{ fill: 'color-mix(in oklab, var(--accent, var(--primary)) 7%, var(--card))', stroke: line }}
        />
        {identifying && (
          <polygon points={inner} fill="none" strokeWidth={1.25} strokeLinejoin="round" style={{ stroke: line }} />
        )}
      </svg>
      <span className="relative max-w-[70%] truncate py-0.5 text-center text-[12px] font-medium leading-[1.25] text-foreground">
        {label}
      </span>
      <Handle type="target" position={Position.Left} isConnectable={false} className={HIDDEN_HANDLE} />
      <Handle type="source" position={Position.Right} isConnectable={false} className={HIDDEN_HANDLE} />
    </div>
  );
});
