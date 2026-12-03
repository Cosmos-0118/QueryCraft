import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_THEME,
  RESOLVED_APPEARANCE,
  THEME_STORAGE_KEY,
  resolveThemeMode,
  type ResolvedAppearance,
  type ThemeMode,
} from '@/shared/ui/theme/theme';

export type { ThemeMode } from '@/shared/ui/theme/theme';

interface ThemeStore {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
}

export const useThemeStore = create<ThemeStore>()(
  persist(
    (set) => ({
      theme: DEFAULT_THEME,
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: THEME_STORAGE_KEY,
      version: 1,
      // v0 stored ids like 'dark', 'crimson', 'electric-night'.
      migrate: (persisted) => {
        const theme = (persisted as { theme?: unknown } | undefined)?.theme;
        return { theme: resolveThemeMode(theme) } as ThemeStore;
      },
      merge: (persisted, current) => ({
        ...current,
        theme: resolveThemeMode((persisted as { theme?: unknown } | undefined)?.theme ?? current.theme),
      }),
    },
  ),
);

/** 'light' or 'dark' for the active theme. */
export function useResolvedAppearance(): ResolvedAppearance {
  const theme = useThemeStore((state) => state.theme);
  return RESOLVED_APPEARANCE[resolveThemeMode(theme)];
}
