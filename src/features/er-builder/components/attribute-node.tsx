'use client';

import { memo, type CSSProperties } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { AttributeKind } from '@/features/er-builder/types';
import { attributeSize } from '@/features/er-builder/lib/er-layout';
import { cn } from '@/shared/lib/cn';
import { HIDDEN_HANDLE } from './node-style';

interface AttributeData {
  label: string;
  kind: AttributeKind;
}

/** Colour per attribute kind; the shape itself follows Chen notation. */
const TONE: Record<AttributeKind, string> = {
  regular: 'var(--muted-foreground)',
  key: 'var(--warning)',
  multivalued: 'var(--info)',
  derived: 'var(--muted-foreground)',
  composite: 'var(--success)',
};

export const AttributeNode = memo(function AttributeNode({ data, selected }: NodeProps) {
  const { label, kind } = data as unknown as AttributeData;
  const { width, height } = attributeSize(label);
  const tone = selected ? 'var(--primary)' : TONE[kind];
  const strength = kind === 'regular' || kind === 'derived' ? 45 : 70;
  const line = `color-mix(in oklab, ${tone} ${selected ? 90 : strength}%, var(--border))`;

  const rings = [
    // Multivalued: double ellipse.
    kind === 'multivalued' && `inset 0 0 0 2.5px var(--card), inset 0 0 0 3.75px ${line}`,
    selected && '0 0 0 3px color-mix(in oklab, var(--primary) 22%, transparent)',
  ].filter(Boolean);

  const style: CSSProperties = {
    width,
    height,
    borderColor: line,
    borderStyle: kind === 'derived' ? 'dashed' : 'solid',
    background:
      kind === 'regular' || kind === 'derived' ? 'var(--card)' : `color-mix(in oklab, ${TONE[kind]} 8%, var(--card))`,
    boxShadow: rings.length ? rings.join(', ') : undefined,
  };

  return (
    <div
      className="flex items-center justify-center rounded-[50%] border-[1.25px] px-3 text-[12px] leading-none transition-[border-color,box-shadow] duration-150"
      style={style}
      title={`${label} · ${kind}`}
    >
      <span
        className={cn(
          'truncate py-0.5 leading-[1.25]',
          kind === 'key' && 'font-semibold text-foreground underline decoration-[1.25px] underline-offset-[3px]',
          kind === 'derived' && 'italic text-muted-foreground',
          (kind === 'regular' || kind === 'multivalued' || kind === 'composite') && 'font-medium text-foreground/90',
        )}
      >
        {label}
      </span>
      <Handle type="target" position={Position.Top} isConnectable={false} className={HIDDEN_HANDLE} />
      <Handle type="source" position={Position.Bottom} isConnectable={false} className={HIDDEN_HANDLE} />
    </div>
  );
});
