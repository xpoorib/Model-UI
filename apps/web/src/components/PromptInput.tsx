'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { FileUp, Loader2, Send, Square, Sparkles, X } from 'lucide-react';
import { LIMITS, estimateTokens } from '@/lib/types';
import { useChatStore } from '@/lib/store/chat';

interface Attachment {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

interface PromptInputProps {
  conversationId: string;
  disabled: boolean;
  streaming: boolean;
  onSend: (content: string, attachmentIds: string[]) => void;
  onStop: () => void;
  templates: { id: string; title: string; content: string; variables: { name: string; defaultValue?: string }[] }[];
  onInsertTemplate: (content: string) => void;
  onDraftRestore?: (content: string) => void;
}

/** Prompt input with multiline support, attachments, template picker, token counter. */
export function PromptInput({
  conversationId,
  disabled,
  streaming,
  onSend,
  onStop,
  templates,
}: PromptInputProps): ReactElement {
  const [value, setValue] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [templateFilter, setTemplateFilter] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Restore draft + persist as you type (offline protection).
  useEffect(() => {
    const raw = localStorage.getItem(`modelui-draft:${conversationId}`);
    if (raw) {
      try {
        const draft = JSON.parse(raw) as { content: string; attachments: Attachment[] };
        if (draft.content) setValue(draft.content);
        if (draft.attachments) setAttachments(draft.attachments);
      } catch {
        // ignore malformed drafts
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (value || attachments.length > 0) {
          localStorage.setItem(
            `modelui-draft:${conversationId}`,
            JSON.stringify({ content: value, attachments }),
          );
        } else {
          localStorage.removeItem(`modelui-draft:${conversationId}`);
        }
      } catch {
        // best-effort
      }
    }, 400);
    return () => window.clearTimeout(id);
  }, [value, attachments, conversationId]);

  useEffect(() => {
    if (!streaming) return;
    // keep focus for quick follow-ups
  }, [streaming]);

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(240, el.scrollHeight)}px`;
  }, []);

  useEffect(resize, [value, resize]);

  useEffect(() => {
    const focus = (): void => textareaRef.current?.focus();
    const handler = (e: Event): void => {
      if ((e as CustomEvent<string>)?.detail === conversationId) focus();
    };
    window.addEventListener('modelui:focus-input', handler as EventListener);
    return () => window.removeEventListener('modelui:focus-input', handler as EventListener);
  }, [conversationId]);

  const submit = useCallback(() => {
    const content = value.trim();
    if (!content || streaming || disabled) return;
    onSend(content, attachments.map((a) => a.id));
    setValue('');
    setAttachments([]);
    localStorage.removeItem(`modelui-draft:${conversationId}`);
  }, [value, streaming, disabled, onSend, attachments, conversationId]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const handleFiles = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, LIMITS.maxAttachmentsPerMessage)) {
        if (file.size > LIMITS.maxFileSizeBytes) {
          setUploadError(`"${file.name}" is larger than 20 MB`);
          continue;
        }
        if (attachments.length >= LIMITS.maxAttachmentsPerMessage) {
          setUploadError(`Up to ${LIMITS.maxAttachmentsPerMessage} attachments per message`);
          break;
        }
        const form = new FormData();
        form.append('file', file);
        const res = await fetch('/api/files/upload', {
          method: 'POST',
          body: form,
          credentials: 'same-origin',
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          setUploadError(body?.error?.message ?? 'Upload failed');
          continue;
        }
        const json = (await res.json()) as Attachment;
        setAttachments((prev) => [...prev, json]);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredTemplates = templates.filter((t) =>
    t.title.toLowerCase().includes(templateFilter.toLowerCase()),
  );

  return (
    <div className="border-t border-border-subtle bg-surface-2 px-4 py-3">
      {uploadError && (
        <div className="mb-2 flex items-center justify-between rounded-md bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500">
          {uploadError}
          <button type="button" onClick={() => setUploadError(null)} aria-label="Dismiss error">
            <X size={12} />
          </button>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((a) => (
            <span
              key={a.id}
              className="flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-1 px-2 py-1 text-xs"
            >
              {a.fileName}
              <button
                type="button"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                aria-label={`Remove ${a.fileName}`}
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
      )}

      {showTemplates && (
        <div
          className="absolute bottom-full left-0 right-0 mb-2 max-h-72 overflow-y-auto rounded-lg border border-border-subtle bg-surface-1 p-2 shadow-lg"
          role="listbox"
          aria-label="Prompt templates"
        >
          <input
            className="mb-2 w-full rounded-md border border-border-subtle bg-surface-2 px-2 py-1.5 text-sm outline-none focus:ring-1 focus:ring-accent"
            placeholder="Search templates…"
            value={templateFilter}
            onChange={(e) => setTemplateFilter(e.target.value)}
            aria-label="Search templates"
            autoFocus
          />
          {filteredTemplates.length === 0 && (
            <p className="px-2 py-3 text-center text-sm text-text-muted">No templates found</p>
          )}
          {filteredTemplates.map((t) => (
            <button
              key={t.id}
              type="button"
              className="block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
              onClick={() => {
                let content = t.content;
                for (const v of t.variables) {
                  content = content.replace(
                    new RegExp(`\\{\\{\\s*${v.name}\\s*\\}\\}`, 'g'),
                    v.defaultValue ?? `{{${v.name}}}`,
                  );
                }
                onInsertTemplate(content);
                setShowTemplates(false);
                setTemplateFilter('');
                setTimeout(() => textareaRef.current?.focus(), 0);
              }}
            >
              <Sparkles size={12} className="mr-1.5 inline text-accent" />
              {t.title}
            </button>
          ))}
        </div>
      )}

      <div className="relative rounded-xl border border-border-subtle bg-surface-1 focus-within:ring-1 focus-within:ring-accent">
        <textarea
          ref={textareaRef}
          rows={1}
          className="w-full resize-none bg-transparent px-3.5 py-3 pr-28 text-app text-text-main outline-none placeholder:text-text-muted"
          placeholder={disabled ? 'Create or select a conversation to chat…' : 'Send a message… (Enter to send, Shift+Enter for newline)'}
          value={value}
          maxLength={LIMITS.maxMessageLength}
          disabled={disabled || streaming}
          onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Message input"
        />
        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1">
          <span className="mr-1 select-none text-[11px] text-text-muted" title="Estimated tokens">
            {value.length > 0 ? `~${estimateTokens(value)} tok` : ''}
          </span>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleFiles(e.target.files)}
            accept="image/*,.pdf,.txt,.md,.csv,.json,.py,.ts,.tsx,.js,.yml,.yaml,.xml,.html"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-lg p-2 text-text-muted hover:bg-surface-3 hover:text-text-main disabled:opacity-40"
            disabled={disabled || streaming || uploading}
            aria-label="Attach files"
            title="Attach files"
          >
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />}
          </button>
          <button
            type="button"
            onClick={() => setShowTemplates((s) => !s)}
            className="rounded-lg p-2 text-text-muted hover:bg-surface-3 hover:text-text-main disabled:opacity-40"
            disabled={disabled || streaming}
            aria-label="Insert prompt template"
            title="Insert template"
          >
            <Sparkles size={16} />
          </button>
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              className="rounded-lg bg-rose-500 p-2 text-white hover:opacity-90"
              aria-label="Stop generation"
              title="Stop generation (Esc)"
            >
              <Square size={16} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={disabled || value.trim().length === 0}
              className="rounded-lg bg-accent p-2 text-accent-foreground hover:opacity-90 disabled:opacity-40"
              aria-label="Send message"
              title="Send (Enter)"
            >
              <Send size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
