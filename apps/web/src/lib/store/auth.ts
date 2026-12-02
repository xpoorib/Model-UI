'use client';

import { create } from 'zustand';
import type { AuthResponse, UserDto } from '@model-ui/shared';
import { api, configureApi } from '@/lib/api';

interface AuthState {
  user: UserDto | null;
  accessToken: string | null;
  /** null = unknown (initial hydration), false = logged out, true = ready */
  ready: boolean;
  setSession: (res: AuthResponse) => void;
  setUser: (user: UserDto) => void;
  tryRefresh: () => Promise<boolean>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  ready: false,

  setSession: (res) => set({ user: res.user, accessToken: res.accessToken, ready: true }),
  setUser: (user) => set({ user }),

  tryRefresh: async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        set({ user: null, accessToken: null, ready: true });
        return false;
      }
      const json = (await res.json()) as AuthResponse;
      set({ user: json.user, accessToken: json.accessToken, ready: true });
      return true;
    } catch {
      set({ user: null, accessToken: null, ready: true });
      return false;
    }
  },

  logout: async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(
      () => undefined,
    );
    set({ user: null, accessToken: null, ready: true });
  },

  hydrate: async () => {
    await get().tryRefresh();
  },
}));

// Wire the low-level api client to the auth store (token + auto-refresh).
let refreshing: Promise<boolean> | null = null;

configureApi({
  getToken: () => useAuthStore.getState().accessToken,
  refreshAndRetry: () => {
    refreshing ??= useAuthStore.getState().tryRefresh().finally(() => {
      refreshing = null;
    });
    return refreshing;
  },
});
