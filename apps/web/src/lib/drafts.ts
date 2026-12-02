'use client';

/**
 * Offline draft saving: typed prompts survive interruptions (offline,
 * refresh, crash). Stored in localStorage, keyed per conversation.
 */

const KEY_PREFIX = 'modelui-draft:';

export function saveDraft(conversationId: string, content: string, attachments: string[]): void {
  try {
    if (!content && attachments.length === 0) {
      clearDraft(conversationId);
      return;
    }
    localStorage.setItem(
      KEY_PREFIX + conversationId,
      JSON.stringify({ content, attachments, savedAt: Date.now() }),
    );
  } catch {
    // Storage full/unavailable — drafts are best-effort.
  }
}

export function loadDraft(conversationId: string): { content: string; attachments: string[] } | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + conversationId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { content: string; attachments: string[]; savedAt: number };
    if (!parsed || typeof parsed.content !== 'string') return null;
    return { content: parsed.content, attachments: parsed.attachments ?? [] };
  } catch {
    return null;
  }
}

export function clearDraft(conversationId: string): void {
  try {
    localStorage.removeItem(KEY_PREFIX + conversationId);
  } catch {
    // ignore
  }
}

/** Restore drafts for conversations that no longer exist — used for recovery UI. */
export function listOrphanDrafts(knownIds: Set<string>): { conversationId: string; content: string }[] {
  const orphans: { conversationId: string; content: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(KEY_PREFIX)) continue;
      const conversationId = key.slice(KEY_PREFIX.length);
      if (!knownIds.has(conversationId)) {
        const draft = loadDraft(conversationId);
        if (draft?.content) orphans.push({ conversationId, content: draft.content });
      }
    }
  } catch {
    // ignore
  }
  return orphans;
}
