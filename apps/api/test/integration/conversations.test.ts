import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from '../helpers/app';
import { authHeader, registerUser } from '../helpers/test-utils';
import { prisma } from '../helpers/prisma';

let app: INestApplication;
let user: { token: string; id: string };
let otherUser: { token: string; id: string };
let modelDbId: string;

function createConversation(token: string, title?: string) {
  return request(app.getHttpServer())
    .post('/api/conversations')
    .set(authHeader(token))
    .send({ modelId: modelDbId, ...(title ? { title } : {}) });
}

beforeAll(async () => {
  app = await createTestApp();
  user = await registerUser(app, 'Conv Owner');
  otherUser = await registerUser(app, 'Other User');

  const provider = await request(app.getHttpServer())
    .post('/api/providers')
    .set(authHeader(user.token))
    .send({ name: 'P', providerType: 'OPENAI', baseUrl: 'https://api.openai.com/v1' })
    .expect(201);
  const model = await request(app.getHttpServer())
    .post(`/api/providers/${provider.body.id}/models`)
    .set(authHeader(user.token))
    .send({ modelId: 'gpt-4o-mini', displayName: 'GPT-4o mini' })
    .expect(201);
  modelDbId = model.body.id;
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Conversation CRUD integration', () => {
  let conversationId: string;

  it('creates a conversation with a selected model', async () => {
    const res = await createConversation(user.token, 'Project chat').expect(201);
    expect(res.body.conversation.title).toBe('Project chat');
    expect(res.body.conversation.modelId).toBe(modelDbId);
    expect(res.body.messages).toEqual([]);
    conversationId = res.body.conversation.id;
  });

  it('refuses to create a conversation without a valid model', async () => {
    await request(app.getHttpServer())
      .post('/api/conversations')
      .set(authHeader(user.token))
      .send({ modelId: 'nonexistent' })
      .expect(404);
  });

  it('prevents cross-user access to conversations', async () => {
    await request(app.getHttpServer())
      .get(`/api/conversations/${conversationId}`)
      .set(authHeader(otherUser.token))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/conversations/${conversationId}`)
      .set(authHeader(otherUser.token))
      .send({ title: 'hijacked' })
      .expect(404);
  });

  it('updates title, pin and settings', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/api/conversations/${conversationId}`)
      .set(authHeader(user.token))
      .send({ title: 'Renamed chat', isPinned: true, temperature: 0.7, maxTokens: 512 })
      .expect(200);
    expect(res.body.title).toBe('Renamed chat');
    expect(res.body.isPinned).toBe(true);
    expect(res.body.temperature).toBe(0.7);
  });

  it('lists conversations with pinned first and search support', async () => {
    await createConversation(user.token, 'Alpha notes').expect(201);
    await createConversation(user.token, 'Beta notes').expect(201);

    const list = await request(app.getHttpServer())
      .get('/api/conversations')
      .set(authHeader(user.token))
      .expect(200);
    expect(list.body.items.length).toBeGreaterThanOrEqual(3);
    expect(list.body.items[0].isPinned).toBe(true);

    const search = await request(app.getHttpServer())
      .get('/api/conversations?q=alpha')
      .set(authHeader(user.token))
      .expect(200);
    expect(search.body.items.length).toBe(1);
    expect(search.body.items[0].title).toBe('Alpha notes');
  });

  it('soft-deletes, lists trash, restores and purges', async () => {
    const created = await createConversation(user.token, 'To delete').expect(201);
    const id = created.body.conversation.id;

    await request(app.getHttpServer())
      .delete(`/api/conversations/${id}`)
      .set(authHeader(user.token))
      .expect(204);

    const trashed = await request(app.getHttpServer())
      .get('/api/conversations/trash')
      .set(authHeader(user.token))
      .expect(200);
    expect(trashed.body.some((c: { id: string }) => c.id === id)).toBe(true);

    // Hidden from normal list
    const list = await request(app.getHttpServer())
      .get('/api/conversations')
      .set(authHeader(user.token))
      .expect(200);
    expect(list.body.items.some((c: { id: string }) => c.id === id)).toBe(false);

    await request(app.getHttpServer())
      .post(`/api/conversations/${id}/restore`)
      .set(authHeader(user.token))
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/conversations/${id}`)
      .set(authHeader(user.token))
      .expect(204);
    await request(app.getHttpServer())
      .post(`/api/conversations/${id}/purge`)
      .set(authHeader(user.token))
      .send({ confirm: true })
      .expect(204);

    const gone = await prisma.conversation.findUnique({ where: { id } });
    expect(gone).toBeNull();
  });

  it('purge requires explicit confirmation', async () => {
    const created = await createConversation(user.token, 'Purge me').expect(201);
    const id = created.body.conversation.id;
    await request(app.getHttpServer())
      .delete(`/api/conversations/${id}`)
      .set(authHeader(user.token))
      .expect(204);
    await request(app.getHttpServer())
      .post(`/api/conversations/${id}/purge`)
      .set(authHeader(user.token))
      .send({})
      .expect(400);
  });

  it('branches a conversation copying messages up to a point', async () => {
    const created = await createConversation(user.token, 'Branch source').expect(201);
    const id = created.body.conversation.id;
    // Insert messages directly through chat-independent means (service-level):
    await prisma.message.createMany({
      data: [
        { conversationId: id, role: 'USER', content: 'first question' },
        { conversationId: id, role: 'ASSISTANT', content: 'first answer' },
        { conversationId: id, role: 'USER', content: 'second question' },
      ],
    });

    const branch = await request(app.getHttpServer())
      .post(`/api/conversations/${id}/branch`)
      .set(authHeader(user.token))
      .send({ title: 'Forked' })
      .expect(201);
    expect(branch.body.copiedMessages).toBe(3);

    const partial = await request(app.getHttpServer())
      .get(`/api/conversations/${id}`)
      .set(authHeader(user.token))
      .expect(200);
    const secondMsgId = partial.body.messages[2].id as string;
    const cutBranch = await request(app.getHttpServer())
      .post(`/api/conversations/${id}/branch`)
      .set(authHeader(user.token))
      .send({ messageId: secondMsgId, title: 'Cut fork' })
      .expect(201);
    expect(cutBranch.body.copiedMessages).toBe(3);
  });

  it('exports conversations as JSON, markdown and text', async () => {
    const created = await createConversation(user.token, 'Export target').expect(201);
    const id = created.body.conversation.id;
    await prisma.message.createMany({
      data: [
        { conversationId: id, role: 'USER', content: 'What is 2+2?' },
        { conversationId: id, role: 'ASSISTANT', content: '4' },
      ],
    });

    const json = await request(app.getHttpServer())
      .get(`/api/conversations/${id}/export?format=json`)
      .set(authHeader(user.token))
      .expect(200);
    expect(json.headers['content-type']).toContain('application/json');
    const parsed = JSON.parse(json.text) as { messages: unknown[] };
    expect(parsed.messages.length).toBe(2);

    const md = await request(app.getHttpServer())
      .get(`/api/conversations/${id}/export?format=markdown`)
      .set(authHeader(user.token))
      .expect(200);
    expect(md.text).toContain('# Export target');
    expect(md.text).toContain('What is 2+2?');

    const txt = await request(app.getHttpServer())
      .get(`/api/conversations/${id}/export?format=text`)
      .set(authHeader(user.token))
      .expect(200);
    expect(txt.text).toContain('Assistant:');
  });

  it('edits a user message (creating an edit branch) and deletes messages', async () => {
    const created = await createConversation(user.token, 'Edit test').expect(201);
    const id = created.body.conversation.id;
    const msg = await prisma.message.create({
      data: { conversationId: id, role: 'USER', content: 'original text' },
    });
    await prisma.message.create({
      data: { conversationId: id, role: 'ASSISTANT', content: 'answer', parentId: msg.id },
    });

    const edited = await request(app.getHttpServer())
      .patch(`/api/conversations/${id}/messages/${msg.id}`)
      .set(authHeader(user.token))
      .send({ content: 'corrected text' })
      .expect(200);
    expect(edited.body.content).toBe('corrected text');

    const conv = await request(app.getHttpServer())
      .get(`/api/conversations/${id}`)
      .set(authHeader(user.token))
      .expect(200);
    // old pair soft-deleted, new user message present
    expect(conv.body.messages.length).toBe(1);
    expect(conv.body.messages[0].content).toBe('corrected text');

    await request(app.getHttpServer())
      .delete(`/api/conversations/${id}/messages/${edited.body.id}`)
      .set(authHeader(user.token))
      .expect(204);
  });

  it('rejects invalid query params (pagination bounds)', async () => {
    await request(app.getHttpServer())
      .get('/api/conversations?pageSize=9999')
      .set(authHeader(user.token))
      .expect(400);
  });
});
