'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, Palette } from 'lucide-react';
import { useThemeStore } from '@/shared/ui/theme/store';
import { THEME_OPTIONS, applyThemeAttributes, resolveThemeMode, type ThemeMode } from '@/shared/ui/theme/theme';

type ThemeOption = (typeof THEME_OPTIONS)[number];

const GROUPS: { label: string; options: ThemeOption[] }[] = [
  { label: 'Dark', options: THEME_OPTIONS.filter((option) => option.appearance === 'dark') },
  { label: 'Light', options: THEME_OPTIONS.filter((option) => option.appearance === 'light') },
];

/** A tiny window drawn in the theme's own colors: sidebar, accent, text and secondary. */
function ThemeSwatch({ preview }: { preview: ThemeOption['preview'] }) {
  return (
    <span
      aria-hidden
      className="relative h-6 w-9 shrink-0 overflow-hidden rounded-[5px]"
      style={{ background: preview.base, boxShadow: `inset 0 0 0 1px ${preview.border}` }}
    >
      <span
        className="absolute inset-y-0 left-0 w-2.5"
        style={{ background: preview.sidebar, boxShadow: `inset -1px 0 0 ${preview.border}` }}
      />
      <span className="absolute left-[14px] top-[6px] h-[3px] w-3.5 rounded-full" style={{ background: preview.accent }} />
      <span
        className="absolute left-[14px] top-[11px] h-[3px] w-[18px] rounded-full opacity-60"
        style={{ background: preview.text }}
      />
      <span className="absolute left-[14px] top-[16px] h-[3px] w-2 rounded-full" style={{ background: preview.secondary }} />
    </span>
  );
}

export function ThemeMenu() {
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  const [open, setOpen] = useState(false);
  const [previewId, setPreviewId] = useState<ThemeMode | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = resolveThemeMode(theme);
  const shown = THEME_OPTIONS.find((option) => option.value === (previewId ?? activeTheme)) ?? THEME_OPTIONS[0];

  const restore = useCallback(() => {
    setPreviewId(null);
    applyThemeAttributes(useThemeStore.getState().theme);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    restore();
  }, [restore]);

  const preview = (value: ThemeMode) => {
    setPreviewId(value);
    applyThemeAttributes(value);
  };

  const choose = (value: ThemeMode) => {
    setTheme(value);
    setPreviewId(null);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    // Start keyboard navigation from the current theme.
    listRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: false });

    const handlePointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) close();
    };
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, close]);

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      rows[(next + rows.length) % rows.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(rows.length - 1);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        className={`rounded-lg p-2 transition-colors hover:bg-muted hover:text-foreground ${
          open ? 'bg-muted text-foreground' : 'text-muted-foreground'
        }`}
        aria-label="Color theme"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Palette size={16} suppressHydrationWarning />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Color theme"
          className="qc-popover absolute right-0 top-full z-[500] mt-2 flex w-[288px] flex-col overflow-hidden rounded-xl"
        >
          <div className="flex items-baseline justify-between border-b border-border px-3.5 py-2.5">
            <p className="text-[13px] font-semibold text-foreground">Color theme</p>
            <p className="text-[11px] text-dim-foreground">Hover to preview</p>
          </div>

          <div
            ref={listRef}
            onKeyDown={handleListKeyDown}
            onPointerLeave={() => {
              if (!listRef.current?.contains(document.activeElement)) restore();
              else if (previewId) applyThemeAttributes(previewId);
            }}
            className="max-h-[min(70vh,540px)] overflow-y-auto p-1.5"
          >
            {GROUPS.map((group) => (
              <div key={group.label} role="group" aria-label={`${group.label} themes`} className="pb-1 last:pb-0">
                <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-dim-foreground">
                  {group.label}
                </p>
                {group.options.map((option) => {
                  const isActive = option.value === activeTheme;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      onPointerEnter={() => preview(option.value)}
                      onFocus={() => preview(option.value)}
                      onClick={() => choose(option.value)}
                      className={`group flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none transition-colors focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-divider ${
                        isActive ? 'bg-primary/10' : 'hover:bg-muted'
                      }`}
                    >
                      <ThemeSwatch preview={option.preview} />
                      <span
                        className={`min-w-0 flex-1 truncate text-[13px] ${
                          isActive ? 'font-medium text-foreground' : 'text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground'
                        }`}
                      >
                        {option.label}
                      </span>
                      {isActive && <Check size={14} strokeWidth={2.5} className="text-primary" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="border-t border-border bg-surface-soft px-3.5 py-2.5">
            <p className="text-[12px] font-medium text-foreground">{shown.label}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{shown.description}</p>
          </div>
        </div>
      )}
    </div>
  );
}
