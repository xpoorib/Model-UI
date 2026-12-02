import type { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { prisma } from './prisma';

let counter = 0;
export function uniqueEmail(): string {
  counter += 1;
  return `user${counter}-${Date.now()}@test.example`;
}

export interface TestUser {
  id: string;
  email: string;
  accessToken: string;
  token: string; // supertest agent with auth header preconfigured
}

export function authHeader(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function registerUser(app: INestApplication, name?: string): Promise<TestUser> {
  const email = uniqueEmail();
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ name: name ?? 'Test User', email, password: 'Password123!' })
    .expect(201);
  return {
    id: res.body.user.id,
    email,
    accessToken: res.body.accessToken,
    token: res.body.accessToken,
  };
}

export async function login(app: INestApplication, email: string, password = 'Password123!'): Promise<TestUser> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return { id: res.body.user.id, email, accessToken: res.body.accessToken, token: res.body.accessToken };
}

/**
 * Creates a provider with a model and credential wired to a local mock
 * OpenAI-compatible endpoint. Returns ids used by chat tests.
 */
export async function createMockProvider(
  app: INestApplication,
  user: TestUser,
  mockServerUrl: string,
  options: { modelId?: string; credential?: string } = {},
): Promise<{ providerId: string; modelId: string; credentialId: string; aiModelDbId: string }> {
  const providerRes = await request(app.getHttpServer())
    .post('/api/providers')
    .set(authHeader(user.token))
    .send({
      name: 'Mock Provider',
      providerType: 'OPENAI_COMPATIBLE',
      baseUrl: mockServerUrl,
    })
    .expect(201);

  const modelRes = await request(app.getHttpServer())
    .post(`/api/providers/${providerRes.body.id}/models`)
    .set(authHeader(user.token))
    .send({ modelId: options.modelId ?? 'mock-chat-model', displayName: 'Mock Chat Model' })
    .expect(201);

  const credRes = await request(app.getHttpServer())
    .post(`/api/providers/${providerRes.body.id}/credentials`)
    .set(authHeader(user.token))
    .send({ name: 'Test key', apiKey: options.credential ?? 'sk-mock-test-key-123456' })
    .expect(201);

  return {
    providerId: providerRes.body.id,
    credentialId: credRes.body.id,
    aiModelDbId: modelRes.body.id,
    modelId: options.modelId ?? 'mock-chat-model',
  };
}

/**
 * Local SSE mock of an OpenAI-compatible chat endpoint.
 * The response text is configurable; requests are captured for assertions.
 */
export function startMockProvider(
  responseText = 'Hello from mock model',
  opts: { failWith?: number; chunkCount?: number } = {},
): Promise<{ server: Server; url: string; requests: { url?: string; body: string; headers: import('http').IncomingHttpHeaders }[] }> {
  const requests: { url?: string; body: string; headers: import('http').IncomingHttpHeaders }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url, body, headers: req.headers });

      if (opts.failWith) {
        res.writeHead(opts.failWith, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Mock provider failure' } }));
        return;
      }

      const parsed = JSON.parse(body) as { model?: string };
      const chunks = opts.chunkCount ?? 3;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] })}\n\n`);
      const text = `${responseText} (${parsed.model ?? '?'})`;
      const per = Math.max(1, Math.ceil(text.length / chunks));
      for (let i = 0; i < text.length; i += per) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + per) } }] })}\n\n`);
      }
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 11, completion_tokens: 7 },
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}/v1`, requests });
    });
  });
}

export function sseEvents(raw: string): { type: string }[] {
  const events: { type: string }[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('data: ')) {
      try {
        events.push(JSON.parse(line.slice(6)) as { type: string });
      } catch {
        // ignore keep-alives
      }
    }
  }
  return events;
}

/** Reads a full SSE stream body from supertest (res.text is buffered). */
export function postStream(
  app: INestApplication,
  path: string,
  token: string,
  body: Record<string, unknown>,
): import('supertest').Test {
  return request(app.getHttpServer())
    .post(path)
    .set(authHeader(token))
    .send(body)
    .buffer()
    .parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        (res as unknown as { text: string }).text = buf.toString('utf8');
        callback(null, buf);
      });
      res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
    });
}
