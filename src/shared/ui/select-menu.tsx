'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Options sharing a group are listed under that heading. */
  group?: string;
}

interface SelectMenuProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  /** Custom rendering for the closed button; defaults to the option label. */
  renderValue?: (option: SelectOption<T> | undefined) => ReactNode;
  align?: 'start' | 'end';
  className?: string;
  panelClassName?: string;
  'aria-label'?: string;
}

/** A themed replacement for <select>, whose native popup ignores dark themes. */
export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  renderValue,
  align = 'start',
  className,
  panelClassName,
  'aria-label': ariaLabel,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const groups: { name?: string; items: SelectOption<T>[] }[] = [];
  for (const option of options) {
    const last = groups[groups.length - 1];
    if (last && last.name === option.group) last.items.push(option);
    else groups.push({ name: option.group, items: [option] });
  }

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'qc-field flex h-8 w-full items-center justify-between gap-1.5 rounded-md px-2.5 text-left text-xs outline-none',
          className,
        )}
      >
        <span className="min-w-0 truncate">{renderValue ? renderValue(current) : (current?.label ?? value)}</span>
        <ChevronDown size={13} className={cn('shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="listbox"
          className={cn(
            'absolute top-full z-40 mt-1 max-h-72 min-w-full overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-[0_16px_40px_-16px_var(--shadow-color)]',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {groups.map((group, gi) => (
            <div key={group.name ?? gi} className={cn(gi > 0 && 'mt-1 border-t border-border pt-1')}>
              {group.name && (
                <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/80">
                  {group.name}
                </p>
              )}
              {group.items.map((option) => {
                const selected = option.value === value;
                return (
                  <button
                    key={option.value}
                    ref={selected ? selectedRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                      selected ? 'bg-primary/10 text-foreground' : 'text-foreground/85 hover:bg-muted',
                    )}
                  >
                    <span className="truncate">{option.label}</span>
                    {selected && <Check size={12} className="shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
