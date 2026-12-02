'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Accent, FontSize, Theme, UserPreferences } from '@model-ui/shared';

interface UiState {
  sidebarOpen: boolean;
  settingsOpen: boolean;
  accent: Accent;
  fontSize: FontSize;
  toggleSidebar: () => void;
  setSidebar: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setAccent: (accent: Accent) => void;
  setFontSize: (size: FontSize) => void;
  /** Merge user preferences (server is the source of truth). */
  applyPreferences: (prefs: UserPreferences) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      settingsOpen: false,
      accent: 'indigo',
      fontSize: 'md',
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      setSidebar: (open) => set({ sidebarOpen: open }),
      setSettingsOpen: (open) => set({ settingsOpen: open }),
      setAccent: (accent) => set({ accent }),
      setFontSize: (fontSize) => set({ fontSize }),
      applyPreferences: (prefs) =>
        set(() => ({
          accent: prefs.accent ?? 'indigo',
          fontSize: prefs.fontSize ?? 'md',
        })),
    }),
    {
      name: 'modelui-ui',
      partialize: (s) => ({ accent: s.accent, fontSize: s.fontSize, sidebarOpen: s.sidebarOpen }),
    },
  ),
);

export function resolveTheme(theme: Theme | undefined, systemDark: boolean): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  return systemDark ? 'dark' : 'light';
}
