'use client';

import { useState, type ReactElement } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileText,
  GitBranch,
  ImageIcon,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { MessageDto } from '@/lib/types';
import { Markdown } from './Markdown';

interface MessageProps {
  message: MessageDto;
  isStreaming: boolean;
  canEdit: boolean;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onRegenerate: (messageId: string) => void;
  onBranch: (messageId: string) => void;
}

function formatUsage(m: MessageDto): string | null {
  if (m.role !== 'ASSISTANT' || !m.usage) return null;
  const parts: string[] = [];
  if (m.usage.totalTokens != null) parts.push(`${m.usage.totalTokens} tokens`);
  if (m.usage.latencyMs != null) parts.push(`${(m.usage.latencyMs / 1000).toFixed(1)}s`);
  if (m.usage.estimatedCost != null && m.usage.estimatedCost > 0) {
    parts.push(`~$${m.usage.estimatedCost.toFixed(4)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function Message({
  message,
  isStreaming,
  canEdit,
  onEdit,
  onDelete,
  onRegenerate,
  onBranch,
}: MessageProps): ReactElement {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);

  const isUser = message.role === 'USER';
  const usage = formatUsage(message);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const submitEdit = (): void => {
    if (draft.trim() && draft !== message.content) {
      onEdit(message.id, draft.trim());
    }
    setEditing(false);
  };

  return (
    <div
      className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}
      data-testid={`message-${message.role.toLowerCase()}`}
    >
      <div
        className={`max-w-[min(100%,46rem)] rounded-2xl px-4 py-2.5 ${
          isUser
            ? 'bg-accent text-accent-foreground rounded-br-sm'
            : 'bg-surface-1 border border-border-subtle rounded-bl-sm'
        }`}
      >
        {editing ? (
          <div className="w-[min(90vw,38rem)]">
            <textarea
              className="w-full resize-y rounded-md border border-border-subtle bg-surface-2 p-2 text-sm text-text-main outline-none focus:ring-1 focus:ring-accent"
              rows={Math.min(12, draft.split('\n').length + 1)}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Edit message"
              autoFocus
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md px-2.5 py-1 text-sm text-text-muted hover:bg-surface-2"
                onClick={() => {
                  setDraft(message.content);
                  setEditing(false);
                }}
              >
                <X size={14} className="mr-1 inline" />
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-accent px-2.5 py-1 text-sm text-accent-foreground hover:opacity-90"
                onClick={submitEdit}
              >
                <Check size={14} className="mr-1 inline" />
                Save & resend
              </button>
            </div>
          </div>
        ) : (
          <>
            {message.attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {message.attachments.map((a) => (
                  <a
                    key={a.id}
                    href={a.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 rounded-md bg-black/10 px-2 py-1 text-xs"
                    title={a.fileName}
                  >
                    {a.mimeType.startsWith('image/') ? <ImageIcon size={12} /> : <FileText size={12} />}
                    {a.fileName}
                  </a>
                ))}
              </div>
            )}
            {isUser ? (
              <p className="whitespace-pre-wrap break-words text-[15px]">{message.content}</p>
            ) : (
              <div
                className={
                  isStreaming && message.status === 'STREAMING' && message.content.length === 0
                    ? 'stream-cursor text-sm text-text-muted'
                    : undefined
                }
              >
                {message.content.length > 0 ? (
                  <Markdown content={message.content} />
                ) : message.status === 'STREAMING' ? (
                  'Thinking…'
                ) : null}
                {isStreaming && message.status === 'STREAMING' && message.content.length > 0 && (
                  <span className="stream-cursor" aria-hidden />
                )}
              </div>
            )}
            {message.status === 'FAILED' && (
              <div className="mt-1 flex items-center gap-1.5 text-xs text-rose-500">
                <AlertTriangle size={13} />
                {message.content?.length ? 'Response failed partway.' : message.usage ? '' : 'Generation failed.'}
                <span className="text-text-muted">{message.usage?.latencyMs != null ? '' : ''}</span>
              </div>
            )}
          </>
        )}
      </div>

      {!editing && (
        <div
          className={`flex items-center gap-0.5 text-xs text-text-muted ${isUser ? 'flex-row-reverse' : ''}`}
        >
          <button
            type="button"
            onClick={copy}
            className="rounded p-1.5 hover:bg-surface-3"
            aria-label="Copy message"
            title="Copy"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
          {canEdit && !isStreaming && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded p-1.5 hover:bg-surface-3"
              aria-label="Edit message"
              title="Edit & resend"
            >
              <Pencil size={13} />
            </button>
          )}
          {!isUser && !isStreaming && (
            <button
              type="button"
              onClick={() => onRegenerate(message.id)}
              className="rounded p-1.5 hover:bg-surface-3"
              aria-label="Regenerate response"
              title="Regenerate"
            >
              <RefreshCw size={13} />
            </button>
          )}
          {!isStreaming && (
            <button
              type="button"
              onClick={() => onBranch(message.id)}
              className="rounded p-1.5 hover:bg-surface-3"
              aria-label="Branch from here"
              title="Branch conversation from here"
            >
              <GitBranch size={13} />
            </button>
          )}
          {!isStreaming && canEdit && (
            <button
              type="button"
              onClick={() => onDelete(message.id)}
              className="rounded p-1.5 hover:bg-surface-3"
              aria-label="Delete message"
              title="Delete"
            >
              <Trash2 size={13} />
            </button>
          )}
          {usage && <span className="ml-1 select-none">{usage}</span>}
          {message.status === 'FAILED' && message.content?.length === 0 && (
            <span className="ml-1 flex items-center gap-1 text-rose-500">
              <AlertTriangle size={12} /> failed — try regenerate
            </span>
          )}
          {message.status === 'STOPPED' && (
            <span className="ml-1 select-none" title="Generation was stopped">
              stopped
            </span>
          )}
        </div>
      )}
    </div>
  );
}
