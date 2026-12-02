import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnthropicAdapter } from '../../src/adapters/ai/anthropic.adapter';
import { AzureOpenAIAdapter } from '../../src/adapters/ai/azure-openai.adapter';
import { GeminiAdapter } from '../../src/adapters/ai/gemini.adapter';
import { OpenAIAdapter } from '../../src/adapters/ai/openai.adapter';
import { OpenAICompatibleAdapter } from '../../src/adapters/ai/openai-compatible.adapter';
import type { AdapterChatRequest, AdapterDelta, ProviderEndpointConfig } from '../../src/adapters/ai/adapter.types';

/** Minimal capture server simulating each provider's SSE wire format. */
function startCapture(handler: (req: { url?: string; method?: string; headers: Record<string, unknown>; body: string }, res: import('http').ServerResponse) => void): Promise<{ server: Server; url: string; requests: { url?: string; headers: Record<string, unknown>; body: string }[] }> {
  const requests: { url?: string; headers: Record<string, unknown>; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const captured = { url: req.url, method: req.method, headers: req.headers, body };
      requests.push(captured);
      handler(captured, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}`, requests });
    });
  });
}

function sseResponse(res: import('http').ServerResponse, events: string[]): void {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(e);
  res.end();
}

const baseReq = (over: Partial<AdapterChatRequest> = {}): AdapterChatRequest => ({
  model: 'test-model',
  messages: [
    { role: 'SYSTEM', content: 'Be terse.' },
    { role: 'USER', content: 'Say hi' },
  ],
  stream: true,
  temperature: 0.5,
  maxTokens: 100,
  topP: 0.9,
  ...over,
});

describe('Provider adapters', () => {
  let server: Server;

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  describe('OpenAI adapter', () => {
    it('posts OpenAI wire format and streams deltas + usage', async () => {
      const cap = await startCapture((_req, res) => {
        sseResponse(res, [
          'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\n',
          'data: [DONE]\n\n',
        ]);
      });
      server = cap.server;
      const adapter = new OpenAIAdapter();
      const deltas: AdapterDelta[] = [];
      const endpoint: ProviderEndpointConfig = { apiKey: 'sk-test-123', baseUrl: cap.url };
      for await (const d of adapter.streamChat(baseReq(), endpoint)) deltas.push(d);

      expect(deltas.map((d) => d.content).join('')).toBe('Hello');
      expect(deltas.at(-1)?.usage?.promptTokens).toBe(5);
      const sent = JSON.parse(cap.requests[0]!.body) as Record<string, unknown>;
      expect(sent.model).toBe('test-model');
      expect(sent.temperature).toBe(0.5);
      expect(sent.max_tokens).toBe(100);
      expect(Array.isArray(sent.messages)).toBe(true);
      expect((cap.requests[0]!.headers as Record<string, string>).authorization).toBe('Bearer sk-test-123');
    });

    it('normalizes provider auth errors', async () => {
      const cap = await startCapture((_req, res) => {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
      });
      server = cap.server;
      const adapter = new OpenAIAdapter();
      await expect(async () => {
        for await (const _d of adapter.streamChat(baseReq(), { apiKey: 'bad', baseUrl: cap.url })) {
          // consume
        }
      }).rejects.toMatchObject({ code: 'AUTH_FAILED', status: 401 });
    });
  });

  describe('Anthropic adapter', () => {
    it('moves system prompt out of messages and parses text deltas', async () => {
      const cap = await startCapture((_req, res) => {
        sseResponse(res, [
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":9}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":1}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ]);
      });
      server = cap.server;
      const adapter = new AnthropicAdapter();
      const deltas: AdapterDelta[] = [];
      for await (const d of adapter.streamChat(baseReq(), { apiKey: 'ak-test', baseUrl: cap.url })) {
        deltas.push(d);
      }
      expect(deltas.map((d) => d.content).join('')).toBe('Hi');
      const sent = JSON.parse(cap.requests[0]!.body) as {
        system?: string;
        messages: { role: string; content: string }[];
        max_tokens: number;
      };
      expect(sent.system).toBe('Be terse.');
      expect(sent.messages).toEqual([{ role: 'user', content: 'Say hi' }]);
      expect(sent.max_tokens).toBe(100);
      expect(cap.requests[0]!.headers['x-api-key']).toBe('ak-test');
    });
  });

  describe('Gemini adapter', () => {
    it('translates to contents/systemInstruction and parses parts', async () => {
      const cap = await startCapture((_req, res) => {
        sseResponse(res, [
          'data: {"candidates":[{"content":{"parts":[{"text":"Hey"}],"role":"model"}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"!"}]}}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":2}}\n\n',
        ]);
      });
      server = cap.server;
      const adapter = new GeminiAdapter();
      const deltas: AdapterDelta[] = [];
      for await (const d of adapter.streamChat(baseReq(), { apiKey: 'g-key', baseUrl: cap.url })) {
        deltas.push(d);
      }
      expect(deltas.map((d) => d.content).join('')).toBe('Hey!');
      const sent = JSON.parse(cap.requests[0]!.body) as {
        contents: { role: string; parts: { text: string }[] }[];
        systemInstruction?: { parts: { text: string }[] };
        generationConfig: Record<string, unknown>;
      };
      expect(sent.contents).toEqual([{ role: 'user', parts: [{ text: 'Say hi' }] }]);
      expect(sent.systemInstruction?.parts[0]?.text).toBe('Be terse.');
      expect(sent.generationConfig.maxOutputTokens).toBe(100);
      expect(cap.requests[0]!.headers['x-goog-api-key']).toBe('g-key');
      expect(cap.requests[0]!.url).toContain(':streamGenerateContent?alt=sse');
    });
  });

  describe('Azure OpenAI adapter', () => {
    it('builds deployment URL with api-key header', async () => {
      const cap = await startCapture((_req, res) => {
        sseResponse(res, [
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      });
      server = cap.server;
      const adapter = new AzureOpenAIAdapter();
      const deltas: AdapterDelta[] = [];
      for await (const d of adapter.streamChat(baseReq(), {
        apiKey: 'az-key',
        baseUrl: cap.url,
        apiVersion: '2024-10-21',
      })) {
        deltas.push(d);
      }
      expect(deltas.map((d) => d.content).join('')).toBe('ok');
      expect(cap.requests[0]!.url).toContain('/openai/deployments/test-model/chat/completions');
      expect(cap.requests[0]!.url).toContain('api-version=2024-10-21');
      expect(cap.requests[0]!.headers['api-key']).toBe('az-key');
    });
  });

  describe('OpenAI-compatible adapter (Ollama-style)', () => {
    it('works without an Authorization header when key is empty (local servers)', async () => {
      const cap = await startCapture((_req, res) => {
        sseResponse(res, ['data: {"choices":[{"delta":{"content":"local"}}]}\n\ndata: [DONE]\n\n']);
      });
      server = cap.server;
      const adapter = new OpenAICompatibleAdapter();
      const deltas: AdapterDelta[] = [];
      for await (const d of adapter.streamChat(baseReq(), { apiKey: '', baseUrl: cap.url })) {
        deltas.push(d);
      }
      expect(deltas.map((d) => d.content).join('')).toBe('local');
      expect(cap.requests[0]!.headers.authorization).toBeUndefined();
    });

    it('lists models', async () => {
      const cap = await startCapture((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'llama3.2' }, { id: 'qwen2.5' }] }));
      });
      server = cap.server;
      const adapter = new OpenAICompatibleAdapter();
      const models = await adapter.listModels({ apiKey: 'x', baseUrl: cap.url });
      expect(models).toEqual(['llama3.2', 'qwen2.5']);
    });
  });
});
