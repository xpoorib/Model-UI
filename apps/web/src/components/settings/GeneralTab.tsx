'use client';

import { useEffect, useState, type ReactElement } from 'react';
import { Check, Loader2, Moon, Sun, SunMoon } from 'lucide-react';
import {
  ACCENTS,
  FONT_SIZES,
  THEMES,
  type Accent,
  type FontSize,
  type Theme,
  type UserDto,
} from '@/lib/types';
import { api, ApiError } from '@/lib/api';
import { useAuthStore } from '@/lib/store/auth';
import { useUiStore } from '@/lib/store/ui';

const ACCENT_SWATCHES: Record<Accent, string> = {
  indigo: '#6366f1',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  emerald: '#10b981',
  rose: '#f43f5e',
  amber: '#f59e0b',
};

export function GeneralTab(): ReactElement {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const accent = useUiStore((s) => s.accent);
  const fontSize = useUiStore((s) => s.fontSize);
  const setAccent = useUiStore((s) => s.setAccent);
  const setFontSize = useUiStore((s) => s.setFontSize);
  const [name, setName] = useState(user?.name ?? '');
  const [theme, setTheme] = useState<Theme>('system');
  const [systemPrompt, setSystemPrompt] = useState(user?.preferences.defaultSystemPrompt ?? '');
  const [savingName, setSavingName] = useState(false);
  const [savedName, setSavedName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setTheme(user?.preferences.theme ?? 'system');
    setSystemPrompt(user?.preferences.defaultSystemPrompt ?? '');
  }, [user]);

  const persist = async (patch: Record<string, unknown>): Promise<void> => {
    try {
      const updated = await api<UserDto>('/users/me/preferences', {
        method: 'PATCH',
        body: patch,
      });
      setUser(updated);
    } catch {
      // Preference persistence is best-effort; local UI already applied.
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Profile</h3>
        <label className="mb-1 block text-xs text-text-muted" htmlFor="display-name">
          Display name
        </label>
        <div className="flex max-w-sm items-center gap-2">
          <input
            id="display-name"
            className="w-full rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="button"
            disabled={savingName || name === (user?.name ?? '') || name.trim().length === 0}
            className="flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground hover:opacity-90 disabled:opacity-40"
            onClick={async () => {
              setSavingName(true);
              setNameError(null);
              try {
                const updated = await api<UserDto>('/users/me', {
                  method: 'PATCH',
                  body: { name: name.trim() },
                });
                setUser(updated);
                setSavedName(true);
                setTimeout(() => setSavedName(false), 1500);
              } catch (e) {
                setNameError(e instanceof ApiError ? e.message : 'Failed to save');
              } finally {
                setSavingName(false);
              }
            }}
          >
            {savingName ? <Loader2 size={13} className="animate-spin" /> : savedName ? <Check size={13} /> : 'Save'}
          </button>
        </div>
        {nameError && <p className="mt-1 text-xs text-rose-500">{nameError}</p>}
        <p className="mt-1 text-xs text-text-muted">
          {user?.email} · {user?.organizationName}
        </p>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Theme</h3>
        <div className="flex gap-2">
          {THEMES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTheme(t);
                void persist({ theme: t });
              }}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                theme === t
                  ? 'border-accent bg-accent-soft text-text-main'
                  : 'border-border-subtle text-text-muted hover:bg-surface-2'
              }`}
            >
              {t === 'light' ? <Sun size={14} /> : t === 'dark' ? <Moon size={14} /> : <SunMoon size={14} />}
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Accent color</h3>
        <div className="flex gap-2">
          {ACCENTS.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => {
                setAccent(a);
                void persist({ accent: a });
              }}
              className={`h-8 w-8 rounded-full border-2 ${
                accent === a ? 'border-text-main' : 'border-transparent'
              }`}
              style={{ backgroundColor: ACCENT_SWATCHES[a] }}
              aria-label={`Accent ${a}`}
              title={a}
            />
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Font size</h3>
        <div className="flex gap-2">
          {FONT_SIZES.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                setFontSize(f);
                void persist({ fontSize: f });
              }}
              className={`rounded-lg border px-3 py-2 text-sm ${
                fontSize === f
                  ? 'border-accent bg-accent-soft text-text-main'
                  : 'border-border-subtle text-text-muted hover:bg-surface-2'
              }`}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Default system prompt</h3>
        <textarea
          className="w-full max-w-lg resize-y rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
          rows={3}
          maxLength={8000}
          placeholder="Applied to new conversations when no other system prompt is set…"
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          onBlur={() => {
            if (systemPrompt !== (user?.preferences.defaultSystemPrompt ?? '')) {
              void persist({ defaultSystemPrompt: systemPrompt || null });
            }
          }}
          aria-label="Default system prompt"
        />
        <p className="mt-1 text-xs text-text-muted">Saved automatically when you click outside the box.</p>
      </section>
    </div>
  );
}
