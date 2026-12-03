'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export function toolbarButtonClass(active = false) {
  return cn(
    'inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50',
    active
      ? 'border-primary/30 bg-primary/10 text-foreground'
      : 'border-border bg-card text-muted-foreground hover:bg-surface-hover hover:text-foreground',
  );
}

interface ToolbarMenuProps {
  trigger: ReactNode;
  title?: string;
  align?: 'start' | 'end';
  disabled?: boolean;
  chevron?: boolean;
  triggerClassName?: string;
  panelClassName?: string;
  children: (close: () => void) => ReactNode;
}

export function ToolbarMenu({
  trigger,
  title,
  align = 'start',
  disabled,
  chevron = true,
  triggerClassName,
  panelClassName,
  children,
}: ToolbarMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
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

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(toolbarButtonClass(open), triggerClassName)}
      >
        {trigger}
        {chevron && (
          <ChevronDown size={14} className={cn('shrink-0 opacity-70 transition-transform', open && 'rotate-180')} />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={cn(
            'absolute top-full z-40 mt-2 w-60 overflow-hidden rounded-xl border border-border bg-card p-1.5 shadow-[0_16px_40px_-16px_var(--shadow-color)]',
            align === 'end' ? 'right-0' : 'left-0',
            panelClassName,
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
        {children}
      </span>
      {action}
    </div>
  );
}

export function MenuDivider() {
  return <div className="my-1.5 h-px bg-border" />;
}

interface MenuItemProps {
  icon?: ReactNode;
  /** Colour class for the icon, e.g. `text-violet-400`. */
  iconClassName?: string;
  label: ReactNode;
  hint?: ReactNode;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function MenuItem({ icon, iconClassName, label, hint, active, danger, disabled, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-50',
        danger
          ? 'text-danger hover:bg-danger/10'
          : active
            ? 'bg-primary/10 text-foreground'
            : 'text-foreground/90 hover:bg-muted',
      )}
    >
      {icon && (
        <span className={cn('shrink-0', danger ? 'text-danger' : (iconClassName ?? 'text-muted-foreground'))}>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint !== undefined && hint !== null && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{hint}</span>
      )}
    </button>
  );
}
