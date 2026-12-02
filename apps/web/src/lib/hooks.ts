'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useChatStore } from '@/lib/store/chat';

export type ShortcutHandlers = {
  newChat: () => void;
  focusSearch: () => void;
  focusInput: () => void;
  stopGeneration: () => void;
  cycleModel: () => void;
};

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
};

/** Global keyboard shortcuts: ⌘/Ctrl+K search, ⌘/Ctrl+J new chat, ⌘/Ctrl+Enter focus input, Esc stop. */
export function useKeyboardShortcuts(handlers: ShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey;
      const h = handlersRef.current;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        h.focusSearch();
        return;
      }
      if (mod && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        h.newChat();
        return;
      }
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        h.focusInput();
        return;
      }
      if (e.key === 'Escape' && !isTypingTarget(e.target)) {
        h.stopGeneration();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        h.cycleModel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/** AbortController ref for the active chat stream + stop() helper. */
export function useStreamAbort(): {
  abortRef: React.MutableRefObject<AbortController | null>;
  stop: () => void;
  abort: () => void;
} {
  const abortRef = useRef<AbortController | null>(null);
  const setStreaming = useChatStore((s) => s.setStreaming);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(null);
  }, [setStreaming]);

  const abort = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { abortRef, stop, abort };
}

/** Online/offline indicator hook. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Convenience: invalidate all chat-related queries. */
export function useInvalidateChats(): () => void {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['conversations'] });
    void qc.invalidateQueries({ queryKey: ['conversation'] });
    void qc.invalidateQueries({ queryKey: ['usage'] });
  }, [qc]);
}

export function useRequireAuth(ready: boolean, user: unknown): void {
  const router = useRouter();
  useEffect(() => {
    if (ready && !user) router.replace('/login');
  }, [ready, user, router]);
}
