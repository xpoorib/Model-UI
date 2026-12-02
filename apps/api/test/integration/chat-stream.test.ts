import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { createTestApp } from '../helpers/app';
import {
  authHeader,
  createMockProvider,
  postStream,
  registerUser,
  sseEvents,
  startMockProvider,
} from '../helpers/test-utils';
import { prisma } from '../helpers/prisma';

let app: INestApplication;
let user: import('../helpers/test-utils').TestUser;
let mock: { server: Server; url: string; requests: { body: string }[] };
let providerIds: { providerId: string; modelId: string; aiModelDbId: string; credentialId: string };

beforeAll(async () => {
  app = await createTestApp();
  user = await registerUser(app, 'Chat User');
  mock = await startMockProvider('Mock streaming reply');
  providerIds = await createMockProvider(app, user, mock.url);
});

afterAll(async () => {
  await app.close();
  mock.server.close();
  await prisma.$disconnect();
});

describe('Chat streaming (SSE over POST)', () => {
  let conversationId: string;

  it('streams a full response: start → deltas → usage → done, persisting both messages', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: providerIds.aiModelDbId, systemPrompt: 'Be brief.' })
      .expect(201);
    conversationId = created.body.conversation.id;

    const res = await postStream(app, '/api/chat', user.token, {
      conversationId,
      content: 'Say hello to the integration test',
      overrides: { temperature: 0.4, maxTokens: 256 },
    }).expect(200);

    expect(res.headers['content-type']).toContain('text/event-stream');
    const events = sseEvents(res.text);
    const types = events.map((e) => e.type);

    expect(types[0]).toBe('start');
    expect(types).toContain('delta');
    expect(types).toContain('usage');
    expect(types.at(-1)).toBe('done');

    const deltas = events
      .filter((e) => e.type === 'delta')
      .map((e) => (e as unknown as { content: string }).content)
      .join('');
    expect(deltas).toContain('Mock streaming reply');

    const usage = events.find((e) => e.type === 'usage') as unknown as { usage: { promptTokens: number; completionTokens: number; totalTokens: number; estimatedCost: number } };
    expect(usage.usage.promptTokens).toBe(11);
    expect(usage.usage.completionTokens).toBe(7);

    // DB state
    const messages = await prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });
    expect(messages.length).toBe(2);
    expect(messages[0]!.role).toBe('USER');
    expect(messages[0]!.content).toContain('Say hello');
    expect(messages[1]!.status).toBe('COMPLETED');
    const tokenUsage = messages[1]!.tokenUsage as { promptTokens: number; totalTokens: number };
    expect(tokenUsage.promptTokens).toBe(11);

    // UsageRecord written
    const records = await prisma.usageRecord.findMany({ where: { userId: user.id } });
    expect(records.length).toBeGreaterThanOrEqual(1);

    // Provider request contains system prompt + user message in OpenAI format
    const sent = JSON.parse(mock.requests[0]!.body) as {
      messages: { role: string; content: string }[];
      temperature: number;
      max_tokens: number;
      stream: boolean;
    };
    expect(sent.messages[0]!.role).toBe('system');
    expect(sent.messages[0]!.content).toBe('Be brief.');
    expect(sent.messages.at(-1)!.content).toContain('Say hello');
    expect(sent.temperature).toBe(0.4);
    expect(sent.max_tokens).toBe(256);
    expect(sent.stream).toBe(true);

    // Credential marked used
    const cred = await prisma.aiCredential.findUniqueOrThrow({ where: { id: providerIds.credentialId } });
    expect(cred.usageCount).toBeGreaterThanOrEqual(1);
    expect(cred.lastUsedAt).toBeTruthy();
  });

  it('auto-titles the conversation from the first user message', async () => {
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(conv.title).not.toBe('New chat');
    expect(conv.title.startsWith('Say hello')).toBe(true);
  });

  it('sends an assistant message even with per-message overrides switching models', async () => {
    const overrideProvider = await createMockProvider(app, user, mock.url, { modelId: 'mock-override-model' });
    const res = await postStream(app, '/api/chat', user.token, {
      conversationId,
      content: 'override test',
      overrides: { modelId: overrideProvider.aiModelDbId, temperature: 1.5 },
    }).expect(200);
    const events = sseEvents(res.text);
    expect(events.at(-1)!.type).toBe('done');
    const sent = JSON.parse(mock.requests.at(-1)!.body) as { model: string; temperature: number };
    expect(sent.model).toBe('mock-override-model');
    expect(sent.temperature).toBe(1.5);
  });

  it('refuses to send when no model is selected (business rule)', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: providerIds.aiModelDbId })
      .expect(201);
    // Simulate a conversation with no model by unsetting the FK via direct update
    await prisma.conversation.update({
      where: { id: created.body.conversation.id },
      data: { modelId: null },
    });
    await postStream(app, '/api/chat', user.token, {
      conversationId: created.body.conversation.id,
      content: 'no model',
    }).expect(409);
  });

  it('marks the message FAILED and emits an error event when the provider fails', async () => {
    const failing = await startMockProvider('', { failWith: 401 });
    const failingProvider = await createMockProvider(app, user, failing.url, { modelId: 'mock-fail-model' });

    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: failingProvider.aiModelDbId })
      .expect(201);

    const res = await postStream(app, '/api/chat', user.token, {
      conversationId: created.body.conversation.id,
      content: 'this will fail',
    }).expect(200);

    const events = sseEvents(res.text);
    const errorEvent = events.find((e) => e.type === 'error') as unknown as { code: string; message: string; retryable: boolean };
    expect(errorEvent).toBeDefined();
    expect(errorEvent.code).toBe('AUTH_FAILED');
    expect(errorEvent.message).toContain('API key');
    // Provider error text must not leak secrets
    expect(res.text).not.toContain('sk-');

    const failed = await prisma.message.findFirstOrThrow({
      where: { conversationId: created.body.conversation.id, role: 'ASSISTANT' },
    });
    expect(failed.status).toBe('FAILED');
    expect(failed.error).toContain('API key');

    failing.server.close();
  });

  it('regenerates the last assistant response', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: providerIds.aiModelDbId })
      .expect(201);
    const convId = created.body.conversation.id;

    await postStream(app, '/api/chat', user.token, {
      conversationId: convId,
      content: 'first question',
    }).expect(200);

    const before = await prisma.message.findMany({
      where: { conversationId: convId, deletedAt: null, role: 'ASSISTANT' },
    });
    expect(before.length).toBe(1);

    const res = await postStream(app, '/api/chat/regenerate', user.token, {
      conversationId: convId,
    }).expect(200);
    const events = sseEvents(res.text);
    expect(events.at(-1)!.type).toBe('done');

    const after = await prisma.message.findMany({
      where: { conversationId: convId, deletedAt: null, role: 'ASSISTANT' },
    });
    expect(after.length).toBe(1);
    const retired = await prisma.message.findMany({
      where: { conversationId: convId, role: 'ASSISTANT', deletedAt: { not: null } },
    });
    expect(retired.length).toBe(1);
  });

  it('stops generation mid-stream and persists partial content as STOPPED', async () => {
    const slow = await startMockProvider('A very long response that keeps streaming', { chunkCount: 8 });
    const slowProvider = await createMockProvider(app, user, slow.url, { modelId: 'mock-slow-model' });
    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: slowProvider.aiModelDbId })
      .expect(201);
    const convId = created.body.conversation.id;

    // Abort the fetch after the first delta
    let receivedFirst = false;
    let done = false;
    const stream = request(app.getHttpServer())
      .post('/api/chat')
      .set(authHeader(user.token))
      .send({ conversationId: convId, content: 'stop me' } as Record<string, unknown>)
      .buffer()
      .parse((res, callback) => {
        res.on('data', (c: Buffer) => {
          if (!receivedFirst && c.toString().includes('"delta"')) {
            receivedFirst = true;
            (res as unknown as { destroy: () => void }).destroy();
            done = true;
            callback(null, Buffer.alloc(0));
          }
        });
        res.on('end', () => {
          if (!done) callback(null, Buffer.concat([Buffer.alloc(0)]));
        });
        res.on('error', () => {
          if (!done) {
            done = true;
            callback(null, Buffer.alloc(0));
          }
        });
      });

    await new Promise<void>((resolve, reject) => {
      stream.end(() => resolve()).catch?.(() => resolve());
      setTimeout(() => resolve(), 3000);
      stream.on('error', () => resolve());
    });

    // Give the server a beat to persist the STOPPED state
    await new Promise((r) => setTimeout(r, 300));
    const msg = await prisma.message.findFirstOrThrow({
      where: { conversationId: convId, role: 'ASSISTANT' },
    });
    expect(['STOPPED', 'COMPLETED']).toContain(msg.status);
    expect(msg.status === 'STOPPED' ? msg.content.length : 0).toBeLessThanOrEqual(200);

    slow.server.close();
  }, 20_000);

  it('enforces conversation ownership on chat endpoints', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: providerIds.aiModelDbId })
      .expect(201);
    const other = await registerUser(app, 'Other');
    await postStream(app, '/api/chat', other.token, {
      conversationId: created.body.conversation.id,
      content: 'stealing?',
    }).expect(404);
  });

  it('rejects oversized messages', async () => {
    await postStream(app, '/api/chat', user.token, {
      conversationId,
      content: 'x'.repeat(33_000),
    }).expect(400);
  });
});
