import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Conversation, Message } from '@prisma/client';
import { PrismaService } from '../../infra/prisma.service';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user';
import { mapMessageToDto, mapConversationToDto, messageInclude } from './conversations.mapper';

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  /* ── Access control ────────────────────────────────────────────────────── */

  async getConversationOrThrow(userId: string, conversationId: string): Promise<Conversation> {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId },
    });
    if (!conversation) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    return conversation;
  }

  /* ── CRUD ──────────────────────────────────────────────────────────────── */

  async list(
    userId: string,
    params: { q?: string; archived: boolean; page: number; pageSize: number },
  ) {
    const where = {
      userId,
      isArchived: params.archived,
      deletedAt: null,
      ...(params.q
        ? {
            OR: [
              { title: { contains: params.q, mode: 'insensitive' as const } },
              {
                messages: {
                  some: { content: { contains: params.q, mode: 'insensitive' as const } },
                },
              },
            ],
          }
        : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.conversation.count({ where }),
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ isPinned: 'desc' }, { updatedAt: 'desc' }],
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        include: {
          messages: {
            where: { deletedAt: null },
            select: { createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          _count: { select: { messages: { where: { deletedAt: null } } } },
        },
      }),
    ]);

    return {
      items: rows.map((c) =>
        mapConversationToDto(c, {
          messageCount: c._count.messages,
          lastMessageAt: c.messages[0]?.createdAt ?? null,
        }),
      ),
      total,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async create(
    user: { id: string; organizationId: string | null },
    input: {
      title?: string;
      modelId: string;
      systemPrompt?: string | null;
      temperature?: number;
      maxTokens?: number;
      topP?: number;
    },
  ) {
    const model = await this.prisma.aiModel.findUnique({
      where: { id: input.modelId },
      include: { provider: true },
    });
    if (!model || !model.isActive || model.provider.status !== 'ACTIVE') {
      throw new NotFoundException({
        code: 'MODEL_NOT_FOUND',
        message: 'Selected model is not available. Choose a model before starting a chat.',
      });
    }

    return this.prisma.conversation.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId ?? model.provider.organizationId,
        title: input.title ?? 'New chat',
        modelId: model.id,
        systemPrompt: input.systemPrompt ?? null,
        temperature: input.temperature ?? null,
        maxTokens: input.maxTokens ?? null,
        topP: input.topP ?? null,
      },
    });
  }

  async get(userId: string, conversationId: string) {
    const conversation = await this.getConversationOrThrow(userId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: conversation.id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 500,
      include: messageInclude,
    });
    return {
      conversation: mapConversationToDto(conversation, { messageCount: messages.length, lastMessageAt: null }),
      messages: messages.map(mapMessageToDto),
    };
  }

  async update(
    userId: string,
    conversationId: string,
    input: {
      title?: string;
      isPinned?: boolean;
      isArchived?: boolean;
      modelId?: string;
      systemPrompt?: string | null;
      temperature?: number;
      maxTokens?: number;
      topP?: number;
    },
  ) {
    await this.getConversationOrThrow(userId, conversationId);
    if (input.modelId) {
      const model = await this.prisma.aiModel.findUnique({
        where: { id: input.modelId },
        include: { provider: true },
      });
      if (!model || !model.isActive || model.provider.status !== 'ACTIVE') {
        throw new NotFoundException({ code: 'MODEL_NOT_FOUND', message: 'Selected model is not available' });
      }
    }
    const updated = await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
        ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
        ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
        ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
        ...(input.topP !== undefined ? { topP: input.topP } : {}),
      },
    });
    return mapConversationToDto(updated, { messageCount: 0, lastMessageAt: null });
  }

  /** Soft delete with recovery window. */
  async softDelete(userId: string, conversationId: string): Promise<void> {
    await this.getConversationOrThrow(userId, conversationId);
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { deletedAt: new Date(), isPinned: false },
    });
  }

  async restore(userId: string, conversationId: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId, deletedAt: { not: null } },
    });
    if (!conversation) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Deleted conversation not found' });
    }
    const restored = await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { deletedAt: null },
    });
    return mapConversationToDto(restored, { messageCount: 0, lastMessageAt: null });
  }

  async listTrashed(userId: string) {
    const rows = await this.prisma.conversation.findMany({
      where: { userId, deletedAt: { not: null } },
      orderBy: { deletedAt: 'desc' },
    });
    return rows.map((c) => mapConversationToDto(c, { messageCount: 0, lastMessageAt: null }));
  }

  /** Hard delete (after confirmation). Cascades to messages and usage rows. */
  async purge(userId: string, conversationId: string): Promise<void> {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id: conversationId, userId, deletedAt: { not: null } },
    });
    if (!conversation) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Deleted conversation not found' });
    }
    await this.prisma.conversation.delete({ where: { id: conversationId } });
  }

  async emptyTrash(userId: string): Promise<number> {
    const result = await this.prisma.conversation.deleteMany({
      where: { userId, deletedAt: { not: null } },
    });
    return result.count;
  }

  /* ── Export ────────────────────────────────────────────────────────────── */

  async export(
    userId: string,
    conversationId: string,
    format: 'json' | 'markdown' | 'text',
  ): Promise<{ filename: string; contentType: string; body: string }> {
    const { conversation, messages } = await this.get(userId, conversationId);
    const base = `modelui-${conversation.title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase().slice(0, 60) || 'chat'}`;

    if (format === 'json') {
      return {
        filename: `${base}.json`,
        contentType: 'application/json',
        body: JSON.stringify(
          {
            format: 'json',
            conversation,
            messages,
            exportedAt: new Date().toISOString(),
            exportedBy: userId,
          },
          null,
          2,
        ),
      };
    }

    if (format === 'markdown') {
      const lines: string[] = [
        `# ${conversation.title}`,
        '',
        `- **Model:** ${conversation.modelId ?? 'unknown'}`,
        `- **Exported:** ${new Date().toISOString()}`,
        '',
        '---',
        '',
      ];
      for (const m of messages) {
        lines.push(`### ${m.role === 'USER' ? 'You' : m.role === 'ASSISTANT' ? 'Assistant' : 'System'}`);
        lines.push('');
        lines.push(m.content);
        lines.push('');
      }
      return { filename: `${base}.md`, contentType: 'text/markdown', body: lines.join('\n') };
    }

    const plain = messages
      .map((m) => `${m.role === 'USER' ? 'You' : m.role === 'ASSISTANT' ? 'Assistant' : 'System'}:\n${m.content}`)
      .join('\n\n---\n\n');
    return { filename: `${base}.txt`, contentType: 'text/plain', body: plain };
  }

  /* ── Branching ─────────────────────────────────────────────────────────── */

  /**
   * Creates a copy of the conversation. With `messageId`, only messages up to
   * and including that message are copied (conversation fork/branch).
   */
  async branch(
    userId: string,
    conversationId: string,
    input: { messageId?: string; title?: string },
  ) {
    const source = await this.getConversationOrThrow(userId, conversationId);
    const sourceMessages = await this.prisma.message.findMany({
      where: { conversationId, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      include: messageInclude,
    });

    let cutoffIndex = sourceMessages.length;
    if (input.messageId) {
      cutoffIndex = sourceMessages.findIndex((m) => m.id === input.messageId);
      if (cutoffIndex === -1) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Message not found in conversation' });
      }
      cutoffIndex += 1;
    }

    const copy = await this.prisma.conversation.create({
      data: {
        userId,
        organizationId: source.organizationId,
        title: input.title ?? `${source.title} (branch)`.slice(0, 120),
        modelId: source.modelId,
        systemPrompt: source.systemPrompt,
        temperature: source.temperature,
        maxTokens: source.maxTokens,
        topP: source.topP,
      },
    });

    const toCopy = sourceMessages.slice(0, cutoffIndex);
    for (const m of toCopy) {
      await this.prisma.message.create({
        data: {
          conversationId: copy.id,
          role: m.role,
          content: m.content,
          modelId: m.modelId,
          providerId: m.providerId,
          tokenUsage: m.tokenUsage ?? undefined,
          latencyMs: m.latencyMs,
          status: m.status,
        },
      });
    }
    return { conversationId: copy.id, copiedMessages: toCopy.length };
  }

  /* ── Messages ──────────────────────────────────────────────────────────── */

  async getMessageOrThrow(userId: string, messageId: string): Promise<Message & { conversation: Conversation }> {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      include: { conversation: true },
    });
    if (!message || message.conversation.userId !== userId) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Message not found' });
    }
    return message as Message & { conversation: Conversation };
  }

  async listMessages(userId: string, conversationId: string, limit: number, before?: string) {
    await this.getConversationOrThrow(userId, conversationId);
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        ...(before ? { createdAt: { lt: (await this.prisma.message.findUnique({ where: { id: before } }))?.createdAt } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: messageInclude,
    });
    return messages.reverse().map(mapMessageToDto);
  }

  /** Edit a user message. Later messages are soft-deleted (edit = new branch of the conversation). */
  async editMessage(userId: string, messageId: string, content: string) {
    const message = await this.getMessageOrThrow(userId, messageId);
    if (message.role !== 'USER') {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only user messages can be edited' });
    }

    // Soft-delete this message and everything after it, then append the edit.
    const later = await this.prisma.message.findMany({
      where: { conversationId: message.conversationId, deletedAt: null, createdAt: { gte: message.createdAt } },
      select: { id: true },
    });
    await this.prisma.message.updateMany({
      where: { id: { in: later.map((m) => m.id) } },
      data: { deletedAt: new Date() },
    });

    const edited = await this.prisma.message.create({
      data: {
        conversationId: message.conversationId,
        role: 'USER',
        content,
        parentId: message.parentId,
      },
      include: messageInclude,
    });
    return mapMessageToDto(edited);
  }

  async deleteMessage(userId: string, messageId: string): Promise<void> {
    const message = await this.getMessageOrThrow(userId, messageId);
    const hasChildren = await this.prisma.message.count({
      where: { parentId: message.id, deletedAt: null },
    });
    if (hasChildren > 0) {
      // Keep referential integrity for branch history: soft-delete only.
      await this.prisma.message.update({
        where: { id: message.id },
        data: { deletedAt: new Date() },
      });
    } else {
      await this.prisma.message.delete({ where: { id: message.id } });
    }
  }

  /** Marks stale STREAMING messages as interrupted (e.g. after a server restart). */
  async recoverStaleStreaming(conversationId: string): Promise<void> {
    await this.prisma.message.updateMany({
      where: { conversationId, status: 'STREAMING' },
      data: { status: 'STOPPED', error: 'Generation interrupted' },
    });
  }
}
