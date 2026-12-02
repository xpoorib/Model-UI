import type { Conversation, Message, MessageAttachment, UploadedFile } from '@prisma/client';
import type { AttachmentDto, ConversationDto, MessageDto, UsageMetadata } from '@model-ui/shared';

export const messageInclude = {
  attachments: { include: { file: true } },
} as const;

type MessageWithAttachments = Message & {
  attachments: (MessageAttachment & { file: UploadedFile })[];
};

export function mapUsage(raw: unknown, latencyMs?: number | null): UsageMetadata | null {
  if (!raw || typeof raw !== 'object') {
    if (latencyMs == null) return null;
    return { promptTokens: null, completionTokens: null, totalTokens: null, estimatedCost: null, latencyMs };
  }
  const u = raw as Partial<UsageMetadata>;
  return {
    promptTokens: u.promptTokens ?? null,
    completionTokens: u.completionTokens ?? null,
    totalTokens: u.totalTokens ?? null,
    estimatedCost: u.estimatedCost ?? null,
    latencyMs: latencyMs ?? u.latencyMs ?? null,
  };
}

export function mapMessageToDto(m: MessageWithAttachments): MessageDto {
  return {
    id: m.id,
    conversationId: m.conversationId,
    role: m.role,
    content: m.content,
    status: m.status,
    modelId: m.modelId,
    providerId: m.providerId,
    usage: mapUsage(m.tokenUsage, m.latencyMs),
    attachments: m.attachments.map((a) => ({
      id: a.file.id,
      fileName: a.file.fileName,
      fileSize: a.file.fileSize,
      mimeType: a.file.mimeType,
      fileUrl: `/api/files/${a.file.id}`,
      createdAt: a.file.createdAt.toISOString(),
    })),
    createdAt: m.createdAt.toISOString(),
  };
}

export function mapConversationToDto(
  c: Conversation,
  extra: { messageCount: number; lastMessageAt: Date | null },
): ConversationDto {
  return {
    id: c.id,
    title: c.title,
    modelId: c.modelId,
    systemPrompt: c.systemPrompt,
    temperature: c.temperature,
    maxTokens: c.maxTokens,
    topP: c.topP,
    isPinned: c.isPinned,
    isArchived: c.isArchived,
    messageCount: extra.messageCount,
    lastMessageAt: (extra.lastMessageAt ?? c.updatedAt).toISOString(),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}
