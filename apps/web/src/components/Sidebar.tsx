'use client';

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  Archive,
  ArchiveRestore,
  MessageSquarePlus,
  MoreHorizontal,
  Pin,
  PinOff,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationDto } from '@/lib/types';
import { useChatStore } from '@/lib/store/chat';

interface SidebarProps {
  conversations: ConversationDto[];
  activeId: string | null;
  open: boolean;
  showTrash: boolean;
  user: { email: string; role: string; organizationName?: string | null } | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onSearchChange: (query: string) => void;
  searchPlaceholder?: string;
  onTogglePin: (conversation: ConversationDto) => void;
  onRename: (conversation: ConversationDto, title: string) => void;
  onArchive: (conversation: ConversationDto) => void;
  onDelete: (conversation: ConversationDto) => void;
  onRestore: (conversation: ConversationDto) => void;
  onPurge: (conversation: ConversationDto) => void;
  onEmptyTrash: () => void;
  onToggleTrash: () => void;
  onOpenSettings: () => void;
}

function ConversationRow({
  conversation,
  active,
  trash,
  onOpen,
  actions,
}: {
  conversation: ConversationDto;
  active: boolean;
  trash: boolean;
  onOpen: () => void;
  actions: ReactElement;
}): ReactElement {
  return (
    <div
      className={`group flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors ${
        active ? 'bg-accent-soft text-text-main' : 'hover:bg-surface-3'
      }`}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 flex-col items-start text-left"
        onClick={onOpen}
        title={conversation.title}
      >
        <span className="flex w-full items-center gap-1.5">
          {conversation.isPinned && <Pin size={11} className="shrink-0 text-accent" />}
          <span className="truncate">{conversation.title}</span>
        </span>
      </button>
      {actions}
    </div>
  );
}

export function Sidebar({
  conversations,
  activeId,
  open,
  showTrash,
  user,
  onClose,
  onSelect,
  onNewChat,
  onSearchChange,
  searchPlaceholder,
  onTogglePin,
  onRename,
  onArchive,
  onDelete,
  onRestore,
  onPurge,
  onEmptyTrash,
  onToggleTrash,
  onOpenSettings,
}: SidebarProps): ReactElement {
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuFor(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, query]);

  const archivedCount = useChatStore((s) => s.archived.length);
  void archivedCount;

  return (
    <aside
      className={`flex h-full w-72 shrink-0 flex-col border-r border-border-subtle bg-surface-1 ${
        open ? '' : 'hidden'
      }`}
      aria-label="Conversations sidebar"
    >
      <div className="flex items-center gap-2 px-3 pt-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-2.5 top-2.5 text-text-muted" />
          <input
            data-testid="conversation-search"
            className="w-full rounded-lg border border-border-subtle bg-surface-2 py-2 pl-8 pr-2 text-sm outline-none placeholder:text-text-muted focus:ring-1 focus:ring-accent"
            placeholder={searchPlaceholder ?? 'Search conversations…'}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              onSearchChange(e.target.value);
            }}
            aria-label="Search conversations"
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 text-text-muted hover:bg-surface-3 md:hidden"
          aria-label="Close sidebar"
        >
          <X size={16} />
        </button>
      </div>

      <div className="px-3 pt-2">
        <button
          type="button"
          onClick={onNewChat}
          data-testid="new-chat"
          className="flex w-full items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-foreground hover:opacity-90"
        >
          <MessageSquarePlus size={15} />
          New chat
        </button>
      </div>

      <nav className="mt-3 flex-1 overflow-y-auto px-2 pb-2" aria-label="Conversation list">
        {showTrash ? (
          <>
            <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Trash
            </p>
            {conversations.length === 0 && (
              <p className="px-3 py-3 text-sm text-text-muted">Trash is empty</p>
            )}
            {conversations.map((c) => (
              <ConversationRow
                key={c.id}
                conversation={c}
                active={false}
                trash
                onOpen={() => undefined}
                actions={
                  <div className="flex opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onRestore(c)}
                      className="rounded p-1.5 text-text-muted hover:bg-surface-2 hover:text-text-main"
                      aria-label="Restore conversation"
                      title="Restore"
                    >
                      <ArchiveRestore size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPurge(c)}
                      className="rounded p-1.5 text-text-muted hover:bg-surface-2 hover:text-rose-500"
                      aria-label="Delete permanently"
                      title="Delete permanently"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                }
              />
            ))}
            {conversations.length > 0 && (
              <button
                type="button"
                onClick={onEmptyTrash}
                className="mt-1 w-full rounded-lg px-3 py-2 text-left text-sm text-rose-500 hover:bg-rose-500/10"
              >
                Empty trash
              </button>
            )}
          </>
        ) : (
          <>
            {filtered.length === 0 && (
              <p className="px-3 py-3 text-sm text-text-muted">
                {query ? 'No conversations match your search' : 'No conversations yet'}
              </p>
            )}
            {filtered.map((c) =>
              renamingId === c.id ? (
                <input
                  key={c.id}
                  className="w-full rounded-lg border border-accent bg-surface-2 px-2.5 py-2 text-sm outline-none"
                  value={renameValue}
                  autoFocus
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renameValue.trim()) {
                      onRename(c, renameValue.trim());
                      setRenamingId(null);
                    }
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                  onBlur={() => setRenamingId(null)}
                  aria-label="Rename conversation"
                />
              ) : (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  active={c.id === activeId}
                  trash={false}
                  onOpen={() => onSelect(c.id)}
                  actions={
                    <div className="relative flex opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuFor(menuFor === c.id ? null : c.id);
                        }}
                        className="rounded p-1.5 text-text-muted hover:bg-surface-2"
                        aria-label={`Actions for ${c.title}`}
                      >
                        <MoreHorizontal size={13} />
                      </button>
                      {menuFor === c.id && (
                        <div
                          ref={menuRef}
                          className="absolute right-0 top-full z-30 w-44 rounded-lg border border-border-subtle bg-surface-1 p-1 shadow-lg"
                          role="menu"
                        >
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface-2"
                            onClick={() => {
                              onTogglePin(c);
                              setMenuFor(null);
                            }}
                          >
                            {c.isPinned ? <PinOff size={13} /> : <Pin size={13} />}
                            {c.isPinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface-2"
                            onClick={() => {
                              setRenamingId(c.id);
                              setRenameValue(c.title);
                              setMenuFor(null);
                            }}
                          >
                            <Archive size={13} />
                            Rename
                          </button>
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-surface-2"
                            onClick={() => {
                              onArchive(c);
                              setMenuFor(null);
                            }}
                          >
                            <Archive size={13} />
                            Archive
                          </button>
                          <button
                            type="button"
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-rose-500 hover:bg-rose-500/10"
                            onClick={() => {
                              onDelete(c);
                              setMenuFor(null);
                            }}
                          >
                            <Trash2 size={13} />
                            Move to trash
                          </button>
                        </div>
                      )}
                    </div>
                  }
                />
              ),
            )}
          </>
        )}
      </nav>

      <div className="border-t border-border-subtle p-3">
        <button
          type="button"
          onClick={onToggleTrash}
          className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-text-muted hover:bg-surface-3 hover:text-text-main"
        >
          <Trash2 size={14} />
          {showTrash ? 'Back to chats' : 'Trash'}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-text-muted hover:bg-surface-3 hover:text-text-main"
        >
          <Settings size={14} />
          Settings
        </button>
        {user && (
          <div className="mt-2 flex items-center gap-2 px-2.5 py-1 text-xs text-text-muted">
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                user.role === 'ADMIN'
                  ? 'bg-accent-soft text-accent'
                  : 'bg-surface-3 text-text-muted'
              }`}
            >
              {user.role}
            </span>
            <span className="truncate">{user.email}</span>
          </div>
        )}
        {user?.role === 'ADMIN' && (
          <a
            href="/admin"
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-text-muted hover:bg-surface-3 hover:text-text-main"
          >
            <ShieldCheck size={14} />
            Admin dashboard
          </a>
        )}
      </div>
    </aside>
  );
}
