'use client';

import { create } from 'zustand';
import type {
  AttachmentDto,
  ConversationDto,
  MessageDto,
  ModelInfoDto,
  PromptTemplateDto,
} from '@/lib/types';

export type StreamStatus = 'idle' | 'streaming' | 'error';

interface ChatState {
  conversations: ConversationDto[];
  archived: ConversationDto[];
  messages: Record<string, MessageDto[]>;
  models: ModelInfoDto[];
  templates: PromptTemplateDto[];
  streamingConversationId: string | null;
  streamingError: string | null;
  loadedConversationId: string | null;

  setConversations: (items: ConversationDto[]) => void;
  upsertConversation: (conversation: ConversationDto) => void;
  removeConversation: (id: string) => void;
  setArchived: (items: ConversationDto[]) => void;
  setModels: (models: ModelInfoDto[]) => void;
  setTemplates: (templates: PromptTemplateDto[]) => void;
  setMessages: (conversationId: string, messages: MessageDto[]) => void;
  appendMessage: (conversationId: string, message: MessageDto) => void;
  appendDelta: (conversationId: string, messageId: string, delta: string) => void;
  finalizeMessage: (conversationId: string, message: Partial<MessageDto> & { id: string }) => void;
  removeMessage: (conversationId: string, messageId: string) => void;
  setStreaming: (conversationId: string | null, error?: string | null) => void;
  getMessages: (conversationId: string) => MessageDto[];
  editLocalMessage: (conversationId: string, messageId: string, content: string) => void;
  addAttachment: (conversationId: string, messageId: string, attachment: AttachmentDto) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  archived: [],
  messages: {},
  models: [],
  templates: [],
  streamingConversationId: null,
  streamingError: null,
  loadedConversationId: null,

  setConversations: (items) => set({ conversations: items }),
  setArchived: (items) => set({ archived: items }),
  setModels: (models) => set({ models }),
  setTemplates: (templates) => set({ templates }),

  upsertConversation: (conversation) =>
    set((s) => {
      const exists = s.conversations.some((c) => c.id === conversation.id);
      const conversations = exists
        ? s.conversations.map((c) => (c.id === conversation.id ? conversation : c))
        : [conversation, ...s.conversations];
      conversations.sort(
        (a, b) =>
          Number(b.isPinned) - Number(a.isPinned) ||
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
      return { conversations };
    }),

  removeConversation: (id) =>
    set((s) => ({
      conversations: s.conversations.filter((c) => c.id !== id),
      archived: s.archived.filter((c) => c.id !== id),
    })),

  setMessages: (conversationId, messages) =>
    set((s) => ({
      messages: { ...s.messages, [conversationId]: messages },
      loadedConversationId: conversationId,
    })),

  appendMessage: (conversationId, message) =>
    set((s) => {
      const list = s.messages[conversationId] ?? [];
      return { messages: { ...s.messages, [conversationId]: [...list, message] } };
    }),

  appendDelta: (conversationId, messageId, delta) =>
    set((s) => {
      const list = (s.messages[conversationId] ?? []).map((m) =>
        m.id === messageId ? { ...m, content: m.content + delta } : m,
      );
      return { messages: { ...s.messages, [conversationId]: list } };
    }),

  finalizeMessage: (conversationId, patch) =>
    set((s) => {
      const list = (s.messages[conversationId] ?? []).map((m) =>
        m.id === patch.id
          ? {
              ...m,
              ...patch,
              usage: patch.usage ?? m.usage,
              status: patch.status ?? m.status,
            }
          : m,
      );
      return { messages: { ...s.messages, [conversationId]: list } };
    }),

  removeMessage: (conversationId, messageId) =>
    set((s) => {
      const list = (s.messages[conversationId] ?? []).filter((m) => m.id !== messageId);
      return { messages: { ...s.messages, [conversationId]: list } };
    }),

  editLocalMessage: (conversationId, messageId, content) =>
    set((s) => {
      const list = (s.messages[conversationId] ?? []).map((m) =>
        m.id === messageId ? { ...m, content } : m,
      );
      return { messages: { ...s.messages, [conversationId]: list } };
    }),

  addAttachment: (conversationId, messageId, attachment) =>
    set((s) => {
      const list = (s.messages[conversationId] ?? []).map((m) =>
        m.id === messageId ? { ...m, attachments: [...m.attachments, attachment] } : m,
      );
      return { messages: { ...s.messages, [conversationId]: list } };
    }),

  setStreaming: (conversationId, error = null) =>
    set({
      streamingConversationId: conversationId,
      streamingError: error,
      ...(conversationId === null ? { loadedConversationId: null } : {}),
    }),

  getMessages: (conversationId) => get().messages[conversationId] ?? [],
}));
