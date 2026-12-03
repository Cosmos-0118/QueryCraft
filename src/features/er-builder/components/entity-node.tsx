'use client';

import { memo, type CSSProperties } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { entitySize } from '@/features/er-builder/lib/er-layout';
import { HIDDEN_HANDLE } from './node-style';

interface EntityData {
  label: string;
  isWeak: boolean;
}

export const EntityNode = memo(function EntityNode({ data, selected }: NodeProps) {
  const { label, isWeak } = data as unknown as EntityData;
  const { width, height } = entitySize(label);
  const tone = isWeak ? 'var(--warning)' : 'var(--primary)';
  const line = `color-mix(in oklab, ${tone} ${selected ? 90 : 62}%, var(--border))`;

  // A weak entity is drawn with a double border (Chen notation).
  const rings = [
    isWeak && `inset 0 0 0 3px var(--card), inset 0 0 0 4.5px ${line}`,
    selected && `0 0 0 3px color-mix(in oklab, ${tone} 24%, transparent)`,
  ].filter(Boolean);

  const style: CSSProperties = {
    width,
    height,
    borderColor: line,
    background: `color-mix(in oklab, ${tone} 7%, var(--card))`,
    boxShadow: rings.length ? rings.join(', ') : undefined,
  };

  return (
    <div
      className="flex items-center justify-center rounded-[6px] border-[1.5px] px-4 text-[14px] font-semibold leading-none tracking-[-0.01em] text-foreground transition-[border-color,box-shadow] duration-150"
      style={style}
      title={isWeak ? `${label} (weak entity)` : label}
    >
      <span className="truncate py-0.5 leading-[1.3]">{label}</span>
      <Handle type="target" position={Position.Top} isConnectable={false} className={HIDDEN_HANDLE} />
      <Handle type="source" position={Position.Bottom} isConnectable={false} className={HIDDEN_HANDLE} />
    </div>
  );
});
