'use client';

import { useEffect, useLayoutEffect } from 'react';
import { applyThemeAttributes } from '@/shared/ui/theme/theme';
import { useThemeStore } from '@/shared/ui/theme/store';

// Theme colors live in a stylesheet keyed on `data-color-theme` (rendered in the
// root layout, with a boot script that sets the attribute before first paint).
// This effect keeps the attributes in sync when the user switches themes, and
// re-applies them after React's dev-mode remount clears <html> attributes.
const useThemeEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useThemeStore((state) => state.theme);

  useThemeEffect(() => {
    applyThemeAttributes(theme);
  }, [theme]);

  return <>{children}</>;
}
