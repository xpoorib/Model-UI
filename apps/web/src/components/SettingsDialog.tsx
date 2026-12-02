'use client';

import { useState, type ReactElement } from 'react';
import { X } from 'lucide-react';
import { Theme, type Accent, type FontSize, type Theme as ThemeType } from '@/lib/types';
import { useUiStore } from '@/lib/store/ui';
import { useAuthStore } from '@/lib/store/auth';
import { GeneralTab } from './settings/GeneralTab';
import { ProvidersTab } from './settings/ProvidersTab';
import { TemplatesTab } from './settings/TemplatesTab';
import { DataTab } from './settings/DataTab';

type Tab = 'general' | 'providers' | 'templates' | 'data';

const TABS: { id: Tab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'providers', label: 'AI Providers' },
  { id: 'templates', label: 'Prompt Templates' },
  { id: 'data', label: 'Data & Privacy' },
];

export function SettingsDialog(): ReactElement {
  const [tab, setTab] = useState<Tab>('general');
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
  const user = useAuthStore((s) => s.user);
  void Theme;

  if (!open) return <></>;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-testid="settings-dialog"
    >
      <div className="flex h-[min(640px,90vh)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-1 shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
          <h2 className="text-base font-semibold">Settings</h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1.5 text-text-muted hover:bg-surface-3"
            aria-label="Close settings"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <nav className="w-44 shrink-0 border-r border-border-subtle p-2" aria-label="Settings sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`mb-0.5 w-full rounded-lg px-3 py-2 text-left text-sm ${
                  tab === t.id ? 'bg-accent-soft font-medium text-text-main' : 'text-text-muted hover:bg-surface-2'
                }`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === 'general' && <GeneralTab />}
            {tab === 'providers' && <ProvidersTab isAdmin={user?.role === 'ADMIN'} />}
            {tab === 'templates' && <TemplatesTab />}
            {tab === 'data' && <DataTab />}
          </div>
        </div>
      </div>
    </div>
  );
}

export type { Accent, FontSize, ThemeType };
