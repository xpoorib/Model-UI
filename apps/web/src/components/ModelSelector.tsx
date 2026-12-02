'use client';

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Check, ChevronDown, Cpu } from 'lucide-react';
import type { ModelInfoDto } from '@/lib/types';

interface ModelSelectorProps {
  models: ModelInfoDto[];
  selectedId: string | null;
  onSelect: (modelId: string) => void;
  disabled?: boolean;
  compact?: boolean;
}

/** Dropdown for selecting the AI model (grouped by provider). */
export function ModelSelector({
  models,
  selectedId,
  onSelect,
  disabled,
  compact,
}: ModelSelectorProps): ReactElement {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const selected = models.find((m) => m.id === selectedId);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        className={`flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-1.5 text-sm transition-colors hover:bg-surface-3 disabled:opacity-50 ${
          compact ? '' : 'min-w-52'
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select AI model"
      >
        <Cpu size={14} className="text-accent" />
        <span className="truncate">{selected ? selected.displayName : 'No model selected'}</span>
        <ChevronDown size={14} className="ml-auto text-text-muted" />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full z-30 mt-1 max-h-80 w-72 overflow-y-auto rounded-lg border border-border-subtle bg-surface-1 p-1 shadow-lg"
          role="listbox"
          aria-label="Models"
        >
          {models.length === 0 && (
            <p className="px-3 py-4 text-center text-sm text-text-muted">
              No models yet — add a provider in Settings
            </p>
          )}
          {Object.entries(
            models.reduce<Record<string, ModelInfoDto[]>>((acc, m) => {
              (acc[m.providerName] ??= []).push(m);
              return acc;
            }, {}),
          ).map(([providerName, providerModels]) => (
            <div key={providerName}>
              <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                {providerName}
              </div>
              {providerModels.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={m.id === selectedId}
                  className={`flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-2 ${
                    m.id === selectedId ? 'text-accent' : ''
                  }`}
                  onClick={() => {
                    onSelect(m.id);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{m.displayName}</span>
                  <span className="ml-auto flex items-center gap-1">
                    {m.supportsFiles && (
                      <span title="Supports file attachments" className="text-text-muted">
                        📎
                      </span>
                    )}
                    {m.id === selectedId && <Check size={14} />}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
