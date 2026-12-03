'use client';

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { AlertTriangle, CheckCircle2, Info, OctagonX, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/*
 * Lightweight toaster for transient, non-blocking feedback ("Switched to
 * school", "Exported 20 rows") and for failures of actions that have no inline
 * place to show an error. Errors the user must read or fix stay inline.
 */

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  description?: string;
  /** Milliseconds before auto-dismiss. Errors default to longer. */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
  type: ToastType;
  title: string;
}

interface ToastStore {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, 'id'>) => number;
  dismiss: (id: number) => void;
}

const MAX_VISIBLE = 4;
let nextId = 1;

const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  push: (toast) => {
    const id = nextId++;
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }].slice(-MAX_VISIBLE) }));
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

function show(type: ToastType, title: string, options?: ToastOptions) {
  return useToastStore.getState().push({ type, title, ...options });
}

export const toast = {
  success: (title: string, options?: ToastOptions) => show('success', title, options),
  error: (title: string, options?: ToastOptions) => show('error', title, options),
  warning: (title: string, options?: ToastOptions) => show('warning', title, options),
  info: (title: string, options?: ToastOptions) => show('info', title, options),
  dismiss: (id: number) => useToastStore.getState().dismiss(id),
};

const TYPE_STYLE: Record<ToastType, { icon: typeof Info; color: string }> = {
  success: { icon: CheckCircle2, color: 'text-green-400' },
  error: { icon: OctagonX, color: 'text-red-400' },
  warning: { icon: AlertTriangle, color: 'text-amber-400' },
  info: { icon: Info, color: 'text-blue-400' },
};

function ToastCard({ item }: { item: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const duration = item.duration ?? (item.type === 'error' ? 7000 : 3500);
  const { icon: Icon, color } = TYPE_STYLE[item.type];

  const start = () => {
    timer.current = setTimeout(() => dismiss(item.id), duration);
  };
  const pause = () => {
    if (timer.current) clearTimeout(timer.current);
  };

  useEffect(() => {
    start();
    return pause;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      role={item.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause}
      onMouseLeave={start}
      className="qc-toast pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-[0_2px_4px_-2px_var(--shadow-color),0_18px_40px_-16px_var(--shadow-color)]"
    >
      <Icon size={16} className={cn('mt-0.5 shrink-0', color)} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-foreground">{item.title}</p>
        {item.description && (
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
        )}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action?.onClick();
            dismiss(item.id);
          }}
          className="shrink-0 rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={() => dismiss(item.id)}
        aria-label="Dismiss"
        className="-mr-1 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X size={13} />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[200] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
