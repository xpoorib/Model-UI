'use client';

import { useEffect, useRef, type ReactElement } from 'react';
import { AlertCircle, MessageSquare } from 'lucide-react';
import type { ConversationDto, MessageDto } from '@/lib/types';
import { Message } from './Message';
import { useChatStore } from '@/lib/store/chat';

interface ChatViewProps {
  conversation: ConversationDto | null;
  messages: MessageDto[];
  streaming: boolean;
  streamError: string | null;
  onEditMessage: (messageId: string, content: string) => void;
  onDeleteMessage: (messageId: string) => void;
  onRegenerate: (messageId: string | null) => void;
  onBranch: (messageId: string) => void;
  children: ReactElement;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function ChatView({
  conversation,
  messages,
  streaming,
  streamError,
  onEditMessage,
  onDeleteMessage,
  onRegenerate,
  onBranch,
  children,
}: ChatViewProps): ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const loadedConversationId = useChatStore((s) => s.loadedConversationId);

  // Auto-scroll while streaming, unless the user scrolled up to read.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickToBottom.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  const onScroll = (): void => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-surface-2">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto"
        data-testid="chat-messages"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
          {!conversation && (
            <div className="flex flex-1 flex-col items-center justify-center py-24 text-center">
              <MessageSquare size={40} className="mb-4 text-text-muted" />
              <h2 className="text-xl font-semibold">What can I help with?</h2>
              <p className="mt-1 max-w-md text-sm text-text-muted">
                Start a new chat from the sidebar, pick a model, and send your first message.
              </p>
            </div>
          )}

          {conversation &&
            messages.map((m, i) => {
              const prev = messages[i - 1];
              const showDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
              return (
                <div key={m.id} className="flex flex-col gap-4">
                  {showDay && (
                    <div className="my-1 flex items-center gap-3" aria-hidden>
                      <div className="h-px flex-1 bg-border-subtle" />
                      <span className="text-[11px] text-text-muted">{dayLabel(m.createdAt)}</span>
                      <div className="h-px flex-1 bg-border-subtle" />
                    </div>
                  )}
                  <Message
                    message={m}
                    isStreaming={streaming}
                    canEdit={m.role === 'USER'}
                    onEdit={onEditMessage}
                    onDelete={onDeleteMessage}
                    onRegenerate={(messageId) => {
                      // Regenerating a USER message regenerates the following
                      // assistant reply (implicit latest); assistant messages
                      // regenerate themselves explicitly.
                      const isUser = m.role === 'USER';
                      const nextIsAssistant =
                        isUser && messages[i + 1]?.role === 'ASSISTANT' ? messages[i + 1].id : null;
                      void nextIsAssistant;
                      onRegenerate(isUser ? null : messageId);
                    }}
                    onBranch={onBranch}
                  />
                </div>
              );
            })}

          {conversation && messages.length === 0 && loadedConversationId === conversation.id && (
            <p className="py-10 text-center text-sm text-text-muted">
              No messages yet — say hello!
            </p>
          )}

          {streamError && (
            <div className="mx-auto flex max-w-2xl items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-500">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <div>
                <p>{streamError}</p>
                <button
                  type="button"
                  className="mt-1 text-xs underline"
                  onClick={() => onRegenerate(null)}
                >
                  Retry
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
