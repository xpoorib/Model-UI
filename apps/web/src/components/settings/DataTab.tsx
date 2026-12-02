'use client';

import { useState, type ReactElement } from 'react';
import { Download, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { api, apiRaw } from '@/lib/api';
import { useAuthStore } from '@/lib/store/auth';

export function DataTab(): ReactElement {
  const user = useAuthStore((s) => s.user);
  const [exporting, setExporting] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const exportData = async (): Promise<void> => {
    setExporting(true);
    setMessage(null);
    try {
      const res = await apiRaw('/users/me/export');
      if (!res.ok) throw new Error('export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'modelui-export.json';
      a.click();
      URL.revokeObjectURL(url);
      setMessage('Export downloaded.');
    } catch {
      setMessage('Export failed — try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck size={15} className="text-accent" /> Your data
        </h3>
        <p className="mb-3 text-xs text-text-muted">
          Download a JSON export of your account, conversations, messages, and usage records.
        </p>
        <button
          type="button"
          onClick={() => void exportData()}
          disabled={exporting}
          className="flex items-center gap-2 rounded-lg border border-border-subtle px-3 py-2 text-sm hover:bg-surface-2 disabled:opacity-40"
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          Export my data
        </button>
        {message && <p className="mt-2 text-xs text-text-muted">{message}</p>}
      </section>

      <section>
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <Trash2 size={15} className="text-rose-500" /> Delete account
        </h3>
        <p className="mb-3 text-xs text-text-muted">
          Permanently deletes your account, conversations, files, and usage data. This action cannot
          be undone. Type <code className="font-mono">DELETE {user?.email}</code> to confirm.
        </p>
        <div className="flex max-w-md gap-2">
          <input
            className="w-full rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-rose-500"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            aria-label="Confirm account deletion"
            placeholder={`DELETE ${user?.email ?? ''}`}
          />
          <button
            type="button"
            disabled={user ? confirmText !== `DELETE ${user.email}` : true}
            onClick={async () => {
              if (!window.confirm('Really delete your account? This cannot be undone.')) return;
              try {
                await api('/users/me', { method: 'DELETE' });
                useAuthStore.setState({ user: null, accessToken: null, ready: true });
                window.location.href = '/login';
              } catch {
                setMessage('Account deletion failed.');
              }
            }}
            className="shrink-0 rounded-lg bg-rose-500 px-3 py-2 text-sm text-white disabled:opacity-30"
          >
            Delete forever
          </button>
        </div>
      </section>
    </div>
  );
}
