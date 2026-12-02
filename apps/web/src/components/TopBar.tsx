'use client';

import { WifiOff } from 'lucide-react';
import type { ReactElement } from 'react';
import { useOnlineStatus } from '@/lib/hooks';

interface TopBarProps {
  title: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  right?: ReactElement;
}

export function TopBar({ title, sidebarOpen, onToggleSidebar, right }: TopBarProps): ReactElement {
  const online = useOnlineStatus();

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border-subtle bg-surface-1 px-3">
      {!sidebarOpen && (
        <button
          type="button"
          onClick={onToggleSidebar}
          className="rounded-lg p-2 text-text-muted hover:bg-surface-3"
          aria-label="Open sidebar"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 12h18M3 6h18M3 18h18" />
          </svg>
        </button>
      )}
      <h1 className="truncate text-sm font-medium">{title}</h1>
      {!online && (
        <span className="flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-500">
          <WifiOff size={12} /> offline
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">{right}</div>
    </header>
  );
}
