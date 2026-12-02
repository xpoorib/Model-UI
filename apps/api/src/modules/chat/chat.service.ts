import { HttpException, Injectable, Logger, NotFoundException, type OnModuleDestroy } from '@nestjs/common';
import type { Response } from 'express';
import {
  estimateCost,
  estimateTokens,
  LIMITS,
  TEXT_ATTACHMENT_MIME,
  type StreamEvent,
} from '@model-ui/shared';
import { contentToText, type AdapterChatRequest, type AdapterContentPart, type AdapterMessage } from '../../adapters/ai/adapter.types';
import { getAdapter } from '../../adapters/ai/adapter.factory';
import { PrismaService } from '../../infra/prisma.service';
import { CryptoService } from '../../infra/crypto/crypto.service';
import { ProvidersService } from '../providers/providers.service';
import { ConversationsService } from '../conversations/conversations.service';
import { StorageService } from '../../infra/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { StreamRegistry } from './stream-registry';

interface GenerateParams {
  conversationId: string;
  /** New user message content (omitted when regenerating). */
  content?: string;
  attachmentIds?: string[];
  overrides?: {
    modelId?: string;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
    topP?: number;
  };
  /** When regenerating: the assistant message id to replace. */
  regenerateMessageId?: string;
}

const DB_FLUSH_INTERVAL_MS = 300;

@Injectable()
export class ChatService implements OnModuleDestroy {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: ProvidersService,
    private readonly conversations: ConversationsService,
    private readonly storage: StorageService,
    private readonly crypto: CryptoService,
    private readonly registry: StreamRegistry,
    private readonly audit: AuditService,
  ) {}

  onModuleDestroy(): void {
    // Graceful shutdown: abort in-flight streams; partial content persists.
    for (const stream of this.registry.list()) {
      this.registry.stop(stream.messageId);
    }
  }

  private sse(res: Response, event: StreamEvent): void {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  /**
   * Main generation pipeline: persists the user message, streams the assistant
   * response via SSE, records usage, and handles stop/failure paths.
   */
  async generate(userId: string, params: GenerateParams, res: Response): Promise<void> {
    const startedAt = Date.now();
    const conversation = await this.conversations.getConversationOrThrow(userId, params.conversationId);
    await this.conversations.recoverStaleStreaming(conversation.id);

    // ── Regenerate path: retire the old assistant message ──────────────────
    if (params.regenerateMessageId) {
      const old = await this.prisma.message.findFirst({
        where: { id: params.regenerateMessageId, conversationId: conversation.id, deletedAt: null },
      });
      if (!old) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Message to regenerate was not found' });
      }
      await this.prisma.message.update({ where: { id: old.id }, data: { deletedAt: new Date() } });
    } else if (params.content === undefined) {
      // Implicit regenerate: retire the most recent assistant message.
      const lastAssistant = await this.prisma.message.findFirst({
        where: { conversationId: conversation.id, role: 'ASSISTANT', deletedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (lastAssistant) {
        await this.prisma.message.update({
          where: { id: lastAssistant.id },
          data: { deletedAt: new Date() },
        });
      }
    }

    // ── Resolve model (a message must not be sent without an active model) ──
    const modelDbId = params.overrides?.modelId ?? conversation.modelId;
    if (!modelDbId) {
      throw new HttpException(
        { code: 'NO_MODEL_SELECTED', message: 'Select an AI model before sending a message' },
        409,
      );
    }
    const { model, provider, credential } = await this.providers.resolveModelForChat(
      { id: userId, email: '', role: 'USER', organizationId: conversation.organizationId },
      modelDbId,
    );

    // ── Persist the user message (+ attachments) ────────────────────────────
    let userMessageId: string;
    if (params.content !== undefined) {
      const userMessage = await this.createUserMessage(
        userId,
        conversation.id,
        params.content,
        params.attachmentIds ?? [],
      );
      userMessageId = userMessage.id;
      if (conversation.title === 'New chat') {
        const title = params.content.trim().replace(/\s+/g, ' ').slice(0, 60) || 'New chat';
        await this.prisma.conversation.update({ where: { id: conversation.id }, data: { title } });
      }
    } else {
      const lastUser = await this.prisma.message.findFirst({
        where: { conversationId: conversation.id, role: 'USER', deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (!lastUser) {
        throw new HttpException(
          { code: 'NOTHING_TO_REGENERATE', message: 'There is no user message to regenerate from' },
          409,
        );
      }
      userMessageId = lastUser.id;
    }

    // ── Assistant placeholder ───────────────────────────────────────────────
    const assistant = await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        role: 'ASSISTANT',
        content: '',
        modelId: model.id,
        providerId: provider.id,
        status: 'STREAMING',
        parentId: userMessageId,
      },
    });

    // ── SSE headers ─────────────────────────────────────────────────────────
    res.status(200);
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders?.();

    this.sse(res, {
      type: 'start',
      messageId: assistant.id,
      conversationId: conversation.id,
      model: model.modelId,
    });

    // ── Abort wiring (client disconnect / stop button / hard timeout) ───────
    const abortController = new AbortController();
    let stopped = false;
    const markStopped = (): void => {
      stopped = true;
      abortController.abort();
    };
    const onClientClose = (): void => markStopped();
    res.on('close', onClientClose);
    const hardTimer = setTimeout(markStopped, LIMITS.streamHardTimeoutMs);

    this.registry.register({
      messageId: assistant.id,
      conversationId: conversation.id,
      userId,
      modelId: model.modelId,
      startedAt,
      abort: markStopped,
    });

    let fullContent = '';
    let usageFromProvider: { promptTokens?: number; completionTokens?: number } | null = null;
    let lastFlush = 0;
    let history: AdapterMessage[] = [];

    try {
      history = await this.buildHistory(conversation.id, assistant.id, model.supportsFiles);
      const endpoint = {
        apiKey: this.crypto.decrypt(credential.encryptedApiKey),
        baseUrl: provider.baseUrl,
        apiVersion: provider.apiVersion,
      };
      const request: AdapterChatRequest = {
        model: model.modelId,
        messages: history,
        temperature: params.overrides?.temperature ?? conversation.temperature ?? undefined,
        maxTokens: params.overrides?.maxTokens ?? conversation.maxTokens ?? undefined,
        topP: params.overrides?.topP ?? conversation.topP ?? undefined,
        stream: true,
        signal: abortController.signal,
        timeoutMs: LIMITS.streamIdleTimeoutMs,
      };

      const adapter = getAdapter(provider.providerType);
      for await (const delta of adapter.streamChat(request, endpoint)) {
        if (delta.usage) {
          usageFromProvider = {
            promptTokens: delta.usage.promptTokens,
            completionTokens: delta.usage.completionTokens,
          };
        }
        if (delta.content) {
          fullContent += delta.content;
          this.sse(res, { type: 'delta', content: delta.content });
          const now = Date.now();
          if (now - lastFlush > DB_FLUSH_INTERVAL_MS) {
            lastFlush = now;
            await this.prisma.message.update({
              where: { id: assistant.id },
              data: { content: fullContent },
            });
          }
        }
      }

      // ── Success ────────────────────────────────────────────────────────────
      const latencyMs = Date.now() - startedAt;
      const promptTokens = usageFromProvider?.promptTokens ?? this.estimateHistoryTokens(history);
      const completionTokens = usageFromProvider?.completionTokens ?? estimateTokens(fullContent);
      const totalTokens = promptTokens + completionTokens;
      const estimatedCost = estimateCost(
        model.modelId,
        promptTokens,
        completionTokens,
        model.priceInput !== null && model.priceOutput !== null
          ? { input: model.priceInput, output: model.priceOutput }
          : null,
      );
      const tokenUsage = { promptTokens, completionTokens, totalTokens, estimatedCost, latencyMs };

      await this.prisma.message.update({
        where: { id: assistant.id },
        data: { content: fullContent, status: stopped ? 'STOPPED' : 'COMPLETED', tokenUsage, latencyMs },
      });
      await this.prisma.usageRecord.create({
        data: {
          userId,
          organizationId: conversation.organizationId,
          providerId: provider.id,
          modelId: model.modelId,
          conversationId: conversation.id,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCost,
        },
      });
      await this.providers.markCredentialUsed(credential.id);
      await this.audit.log('chat.model_call', 'ai_model', model.id, {
        userId,
        organizationId: conversation.organizationId,
        metadata: { modelId: model.modelId, providerId: provider.id, totalTokens, latencyMs },
      });

      this.sse(res, {
        type: 'usage',
        usage: { promptTokens, completionTokens, totalTokens, estimatedCost, latencyMs },
      });
      this.sse(res, { type: 'done', messageId: assistant.id, status: stopped ? 'STOPPED' : 'COMPLETED' });
    } catch (err) {
      await this.handleGenerationError(err, {
        userId,
        organizationId: conversation.organizationId,
        model,
        assistantId: assistant.id,
        res,
        content: fullContent,
        stopped,
        aborted: abortController.signal.aborted,
      });
    } finally {
      clearTimeout(hardTimer);
      res.removeListener('close', onClientClose);
      this.registry.finish(assistant.id);
      await this.prisma.message
        .update({ where: { id: assistant.id }, data: { content: fullContent } })
        .catch(() => undefined);
      res.end();
    }
  }

  /** Server-side stop for streams whose fetch the client already closed. */
  stopStream(userId: string, messageId: string): boolean {
    return this.registry.stop(messageId, userId);
  }

  /* ── Error handling ────────────────────────────────────────────────────── */

  private async handleGenerationError(
    err: unknown,
    ctx: {
      userId: string;
      organizationId: string;
      model: { id: string; modelId: string };
      assistantId: string;
      res: Response;
      content: string;
      stopped: boolean;
      aborted: boolean;
    },
  ): Promise<void> {
    const e = err as { code?: string; message?: string; detail?: string; retryable?: boolean };
    const isAbort = e.code === 'CANCELLED' || ctx.stopped || ctx.aborted;

    if (isAbort) {
      const latencyMs = null;
      await this.prisma.message.update({
        where: { id: ctx.assistantId },
        data: { content: ctx.content, status: 'STOPPED', latencyMs },
      });
      this.sse(ctx.res, { type: 'done', messageId: ctx.assistantId, status: 'STOPPED' });
      return;
    }

    const message = e.message ?? 'The AI provider returned an error. Please retry or regenerate.';
    const code = e.code ?? 'PROVIDER_ERROR';
    await this.prisma.message.update({
      where: { id: ctx.assistantId },
      data: { content: ctx.content, status: 'FAILED', error: message.slice(0, 500) },
    });
    await this.audit.log('chat.provider_error', 'ai_model', ctx.model.id, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      metadata: { modelId: ctx.model.modelId, code, detail: e.detail?.slice(0, 300) },
    });
    this.sse(ctx.res, { type: 'error', code, message, retryable: e.retryable ?? false });
  }

  /* ── Persistence helpers ───────────────────────────────────────────────── */

  private async createUserMessage(
    userId: string,
    conversationId: string,
    content: string,
    attachmentIds: string[],
  ) {
    const files =
      attachmentIds.length > 0
        ? await this.prisma.uploadedFile.findMany({
            where: { id: { in: attachmentIds }, uploaderId: userId },
          })
        : [];
    const message = await this.prisma.message.create({
      data: {
        conversationId,
        role: 'USER',
        content,
        attachments: {
          create: files.map((f) => ({ fileId: f.id, uploaderId: userId })),
        },
      },
    });
    return message;
  }

  /**
   * Builds the provider message history: optional system prompt, all
   * non-deleted messages in order, with attachments inlined when possible.
   */
  private async buildHistory(
    conversationId: string,
    excludeMessageId: string,
    supportsFiles: boolean,
  ): Promise<AdapterMessage[]> {
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
    });
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        id: { not: excludeMessageId },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { attachments: { include: { file: true } } },
    });

    const history: AdapterMessage[] = [];
    if (conversation.systemPrompt?.trim()) {
      history.push({ role: 'SYSTEM', content: conversation.systemPrompt });
    }
    for (const m of messages) {
      if (m.attachments.length === 0) {
        history.push({ role: m.role, content: m.content });
        continue;
      }
      const parts: AdapterContentPart[] = [{ type: 'text', text: m.content }];
      for (const a of m.attachments) {
        try {
          if (supportsFiles && a.file.mimeType.startsWith('image/')) {
            const obj = await this.storage.get(a.file.storageKey);
            parts.push({
              type: 'image',
              mimeType: a.file.mimeType,
              base64: (await streamToBuffer(obj.stream)).toString('base64'),
            });
          } else if ((TEXT_ATTACHMENT_MIME as readonly string[]).includes(a.file.mimeType)) {
            const obj = await this.storage.get(a.file.storageKey);
            const text = (await streamToBuffer(obj.stream)).toString('utf8').slice(0, 60_000);
            parts.push({
              type: 'text',
              text: `\n\n--- Attached file: ${a.file.fileName} ---\n${text}\n--- end of ${a.file.fileName} ---`,
            });
          }
        } catch (err) {
          this.logger.warn(
            `Skipping unreadable attachment ${a.file.fileName}: ${err instanceof Error ? err.message : err}`,
          );
        }
      }
      history.push({ role: m.role, content: parts });
    }
    return history;
  }

  private estimateHistoryTokens(history: AdapterMessage[]): number {
    return history.reduce((sum, m) => sum + estimateTokens(contentToText(m.content)), 0);
  }
}

async function streamToBuffer(stream: NodeJS.ReadableStream | AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks);
}
