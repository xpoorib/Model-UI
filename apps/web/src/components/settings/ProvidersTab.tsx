'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  PROVIDER_TYPES,
  type ProviderDto,
  type ProviderType,
  type ProviderCredentialDto,
} from '@/lib/types';
import { api, ApiError } from '@/lib/api';

interface ModelRow {
  id: string;
  displayName: string;
  enabled: boolean;
}

export function ProvidersTab({ isAdmin }: { isAdmin: boolean }): ReactElement {
  const [providers, setProviders] = useState<ProviderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newType, setNewType] = useState<ProviderType>('OPENAI');
  const [newName, setNewName] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ items: ProviderDto[] }>('/providers');
      setProviders(res.items);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to load providers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isAdmin) {
    return (
      <p className="text-sm text-text-muted">
        Only organization admins can manage AI providers and API keys. Ask your admin to configure
        providers in this section.
      </p>
    );
  }

  const createProvider = async (): Promise<void> => {
    setError(null);
    setBusy('new');
    try {
      await api('/providers', {
        method: 'POST',
        body: {
          name: newName.trim() || newType,
          type: newType,
          ...(newBaseUrl.trim() ? { baseUrl: newBaseUrl.trim() } : {}),
        },
      });
      setAdding(false);
      setNewName('');
      setNewBaseUrl('');
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to create provider');
    } finally {
      setBusy(null);
    }
  };

  const saveKey = async (providerId: string, label: string, secret: string): Promise<void> => {
    setError(null);
    try {
      await api(`/providers/${providerId}/credentials`, {
        method: 'POST',
        body: { label, secret },
      });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to save key');
    }
  };

  const deleteProvider = async (providerId: string): Promise<void> => {
    setError(null);
    try {
      await api(`/providers/${providerId}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to delete provider');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-text-muted">
        API keys are encrypted at rest (AES-256-GCM) and are never returned in full after saving —
        only a masked preview.
      </p>

      {error && (
        <div className="flex items-center justify-between rounded-md bg-rose-500/10 px-3 py-2 text-sm text-rose-500">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
            <X size={12} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8">
          <Loader2 size={20} className="animate-spin text-text-muted" />
        </div>
      ) : (
        <>
          {providers.map((p) => (
            <ProviderCard key={p.id} provider={p} onSaved={load} onDeleted={load} saveKey={saveKey} setError={setError} />
          ))}

          {adding ? (
            <div className="rounded-lg border border-border-subtle p-4">
              <h4 className="mb-3 text-sm font-semibold">Add provider</h4>
              <div className="flex flex-wrap gap-2">
                {PROVIDER_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setNewType(t)}
                    className={`rounded-lg border px-3 py-1.5 text-xs ${
                      newType === t
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-subtle text-text-muted hover:bg-surface-2'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className="w-48 rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
                  placeholder="Display name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  aria-label="Provider display name"
                />
                {newType !== 'ANTHROPIC' && newType !== 'GEMINI' && (
                  <input
                    className="w-64 rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
                    placeholder="Base URL (optional for Azure/Ollama/vLLM)"
                    value={newBaseUrl}
                    onChange={(e) => setNewBaseUrl(e.target.value)}
                    aria-label="Provider base URL"
                  />
                )}
                <button
                  type="button"
                  onClick={() => void createProvider()}
                  disabled={busy === 'new'}
                  className="flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground hover:opacity-90 disabled:opacity-40"
                >
                  {busy === 'new' ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="rounded-lg px-3 py-2 text-sm text-text-muted hover:bg-surface-2"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle px-4 py-3 text-sm text-text-muted hover:bg-surface-2"
            >
              <Plus size={14} /> Add provider
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ProviderCard({
  provider,
  onSaved,
  onDeleted,
  saveKey,
  setError,
}: {
  provider: ProviderDto;
  onSaved: () => Promise<void>;
  onDeleted: () => Promise<void>;
  saveKey: (id: string, label: string, secret: string) => Promise<void>;
  setError: (msg: string | null) => void;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const [credentials, setCredentials] = useState<ProviderCredentialDto[] | null>(null);
  const [keyLabel, setKeyLabel] = useState('Default key');
  const [keySecret, setKeySecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [models, setModels] = useState<ModelRow[] | null>(null);

  const loadCredentials = async (): Promise<void> => {
    const res = await api<{ items: ProviderCredentialDto[] }>(`/providers/${provider.id}/credentials`);
    setCredentials(res.items);
  };

  const syncModels = async (): Promise<void> => {
    setSyncing(true);
    setError(null);
    try {
      await api(`/providers/${provider.id}/sync-models`, { method: 'POST' });
      const res = await api<{ items: ModelRow[] }>(`/providers/models?providerId=${provider.id}`);
      setModels(res.items);
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? 'Model sync failed — check the API key and base URL' : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="rounded-lg border border-border-subtle">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <KeyRound size={14} className="text-accent" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{provider.name}</p>
          <p className="text-xs text-text-muted">
            {provider.type}
            {provider.baseUrl ? ` · ${provider.baseUrl}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            setExpanded((x) => !x);
            if (!expanded) await loadCredentials();
          }}
          className="rounded p-1.5 text-text-muted hover:bg-surface-2"
          aria-label="Manage credentials"
          title="API keys"
        >
          <KeyRound size={14} />
        </button>
        <button
          type="button"
          onClick={() => void syncModels()}
          disabled={syncing}
          className="rounded p-1.5 text-text-muted hover:bg-surface-2 disabled:opacity-40"
          aria-label="Sync models"
          title="Fetch model list from provider"
        >
          {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        </button>
        <button
          type="button"
          onClick={async () => {
            if (window.confirm(`Delete provider "${provider.name}"? Keys and models will be removed.`)) {
              await onDeleted();
              await api(`/providers/${provider.id}`, { method: 'DELETE' }).catch(() => undefined);
            }
          }}
          className="rounded p-1.5 text-text-muted hover:bg-surface-2 hover:text-rose-500"
          aria-label="Delete provider"
          title="Delete provider"
        >
          <Trash2 size={14} />
        </button>
      </div>

      {expanded && (
        <div className="border-t border-border-subtle px-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="w-40 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-xs outline-none"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              aria-label="Key label"
            />
            <div className="relative flex-1 min-w-48">
              <input
                className="w-full rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1.5 pr-8 font-mono text-xs outline-none"
                placeholder="sk-… / API key"
                type={showSecret ? 'text' : 'password'}
                value={keySecret}
                onChange={(e) => setKeySecret(e.target.value)}
                aria-label="API key secret"
              />
              <button
                type="button"
                onClick={() => setShowSecret((s) => !s)}
                className="absolute right-2 top-1.5 text-text-muted"
                aria-label={showSecret ? 'Hide key' : 'Show key'}
              >
                {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
            <button
              type="button"
              disabled={!keySecret.trim() || savingKey}
              onClick={async () => {
                setSavingKey(true);
                await saveKey(provider.id, keyLabel.trim() || 'Key', keySecret.trim());
                setKeySecret('');
                setSavingKey(false);
                setKeySaved(true);
                setTimeout(() => setKeySaved(false), 1500);
                await loadCredentials();
              }}
              className="flex items-center gap-1 rounded-md bg-accent px-2.5 py-1.5 text-xs text-accent-foreground disabled:opacity-40"
            >
              {savingKey ? <Loader2 size={12} className="animate-spin" /> : keySaved ? <Check size={12} /> : 'Save key'}
            </button>
          </div>

          {credentials && credentials.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1">
              {credentials.map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-xs text-text-muted">
                  <span className="font-mono">{c.maskedPreview ?? '••••'}</span>
                  <span>{c.label}</span>
                  <button
                    type="button"
                    className="ml-auto rounded p-1 hover:text-rose-500"
                    aria-label={`Delete key ${c.label}`}
                    onClick={async () => {
                      await api(`/providers/${provider.id}/credentials/${c.id}`, { method: 'DELETE' });
                      await loadCredentials();
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {models && (
            <p className="mt-3 text-xs text-text-muted">
              {models.length} models available — enable/disable them on the chat screen model picker
              after sync.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
