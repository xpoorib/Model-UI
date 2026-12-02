'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import type { PromptTemplateDto, TemplateVariable } from '@/lib/types';
import { api, ApiError } from '@/lib/api';

const VISIBILITIES = ['PRIVATE', 'ORGANIZATION', 'PUBLIC'] as const;

export function TemplatesTab(): ReactElement {
  const [templates, setTemplates] = useState<PromptTemplateDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'ORGANIZATION' | 'PUBLIC'>('PRIVATE');
  const [variables, setVariables] = useState<TemplateVariable[]>([]);
  const [varName, setVarName] = useState('');
  const [varDefault, setVarDefault] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ items: PromptTemplateDto[] }>('/templates');
      setTemplates(res.items);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      await api('/templates', {
        method: 'POST',
        body: {
          title: title.trim(),
          content,
          ...(description.trim() ? { description: description.trim() } : {}),
          visibility,
          variables,
        },
      });
      setAdding(false);
      setTitle('');
      setContent('');
      setDescription('');
      setVariables([]);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-text-muted">
        Templates support <code className="font-mono">{'{{variables}}'}</code> — when inserted, each
        variable is replaced with its default (editable before sending).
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
          <ul className="flex flex-col gap-2">
            {templates.map((t) => (
              <li
                key={t.id}
                className="flex items-start gap-3 rounded-lg border border-border-subtle px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {t.title}
                    <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[10px] uppercase text-text-muted">
                      {t.visibility}
                    </span>
                  </p>
                  {t.description && <p className="truncate text-xs text-text-muted">{t.description}</p>}
                  <p className="mt-1 line-clamp-2 whitespace-pre-wrap font-mono text-xs text-text-muted">
                    {t.content}
                  </p>
                </div>
                {t.isOwner && (
                  <button
                    type="button"
                    onClick={async () => {
                      await api(`/templates/${t.id}`, { method: 'DELETE' });
                      await load();
                    }}
                    className="rounded p-1.5 text-text-muted hover:text-rose-500"
                    aria-label={`Delete template ${t.title}`}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
            {templates.length === 0 && (
              <li className="rounded-lg border border-dashed border-border-subtle px-3 py-4 text-center text-sm text-text-muted">
                No templates yet — create your first one.
              </li>
            )}
          </ul>

          {adding ? (
            <div className="rounded-lg border border-border-subtle p-4">
              <input
                className="mb-2 w-full rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-accent"
                placeholder="Template title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Template title"
              />
              <textarea
                className="mb-2 w-full resize-y rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 font-mono text-sm outline-none focus:ring-1 focus:ring-accent"
                rows={5}
                placeholder="Template content, e.g. Summarize this in {{tone}} tone: {{text}}"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                aria-label="Template content"
              />
              <input
                className="mb-2 w-full rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm outline-none"
                placeholder="Description (optional)"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-label="Template description"
              />
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="text-text-muted">Visibility:</span>
                {VISIBILITIES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVisibility(v)}
                    className={`rounded-md border px-2 py-1 ${
                      visibility === v
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-subtle text-text-muted'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="mb-3">
                <p className="mb-1 text-xs text-text-muted">Variables (from {'{{…}}'} in content)</p>
                {variables.map((v) => (
                  <span
                    key={v.name}
                    className="mr-1.5 inline-flex items-center gap-1 rounded-md bg-surface-3 px-2 py-1 font-mono text-xs"
                  >
                    {v.name}
                    <button
                      type="button"
                      onClick={() => setVariables((prev) => prev.filter((x) => x.name !== v.name))}
                      aria-label={`Remove variable ${v.name}`}
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
                <div className="mt-1 flex gap-2">
                  <input
                    className="w-40 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-xs outline-none"
                    placeholder="variable name"
                    value={varName}
                    onChange={(e) => setVarName(e.target.value)}
                    aria-label="Variable name"
                  />
                  <input
                    className="w-56 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-xs outline-none"
                    placeholder="default value (optional)"
                    value={varDefault}
                    onChange={(e) => setVarDefault(e.target.value)}
                    aria-label="Variable default"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (varName.trim() && !variables.some((v) => v.name === varName.trim())) {
                        setVariables((prev) => [
                          ...prev,
                          { name: varName.trim(), ...(varDefault ? { defaultValue: varDefault } : {}) },
                        ]);
                        setVarName('');
                        setVarDefault('');
                      }
                    }}
                    className="rounded-md border border-border-subtle px-2.5 py-1.5 text-xs hover:bg-surface-2"
                  >
                    Add
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={!title.trim() || !content.trim() || saving}
                  className="flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground disabled:opacity-40"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                  Save template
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
              <Plus size={14} /> New template
            </button>
          )}
        </>
      )}
    </div>
  );
}
