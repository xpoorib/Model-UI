import type { ProviderType } from '@model-ui/shared';
import { adapterError, contentToText, type AdapterChatRequest, type AdapterDelta, type ProviderAdapter, type ProviderEndpointConfig } from './adapter.types';
import { fetchProvider, normalizeProviderError, readBodyLines } from './http';
import { DONE_SENTINEL, SseParser } from './sse';

/** OpenAI content parts (text or image_url with data URI). */
function openAiContent(content: import('./adapter.types').AdapterMessage['content']): unknown {
  if (typeof content === 'string') return content;
  return content.map((p) =>
    p.type === 'text'
      ? { type: 'text', text: p.text }
      : { type: 'image_url', image_url: { url: `data:${p.mimeType};base64,${p.base64}` } },
  );
}

/**
 * Adapter for any OpenAI Chat Completions-compatible endpoint:
 * OpenAI, Ollama (/v1), LM Studio, vLLM, Groq, DeepSeek, and custom gateways.
 * This is the default integration path for `OPENAI_COMPATIBLE` providers.
 */
export class OpenAICompatibleAdapter implements ProviderAdapter {
  constructor(readonly providerType: ProviderType = 'OPENAI_COMPATIBLE') {}

  protected endpointUrl(endpoint: ProviderEndpointConfig, path: string): string {
    const base = (endpoint.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    return `${base}${path}`;
  }

  protected headers(endpoint: ProviderEndpointConfig): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (endpoint.apiKey) h['authorization'] = `Bearer ${endpoint.apiKey}`;
    return h;
  }

  protected requestBody(req: AdapterChatRequest): Record<string, unknown> {
    return {
      model: req.model,
      messages: req.messages.map((m) => ({
        role: m.role.toLowerCase(),
        content: openAiContent(m.content),
      })),
      stream: req.stream,
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
      ...(req.topP !== undefined ? { top_p: req.topP } : {}),
      ...(req.stream ? { stream_options: { include_usage: true } } : {}),
    };
  }

  async *streamChat(
    req: AdapterChatRequest,
    endpoint: ProviderEndpointConfig,
  ): AsyncIterable<AdapterDelta> {
    const url = this.endpointUrl(endpoint, '/chat/completions');
    const res = await fetchProvider(url, {
      method: 'POST',
      headers: this.headers(endpoint),
      body: JSON.stringify(this.requestBody(req)),
      signal: req.signal,
      timeoutMs: req.timeoutMs,
    });

    if (!res.ok) {
      throw await normalizeProviderError(res, this.displayName());
    }
    if (!res.body) {
      throw adapterError('PROVIDER_ERROR', 'Provider returned an empty response body');
    }

    const parser = new SseParser();
    let sawUsage = false;
    for await (const chunk of readBodyLines(res)) {
      for (const dataLines of parser.push(chunk)) {
        for (const data of dataLines) {
          if (data === DONE_SENTINEL) return;
          let parsed: OpenAIStreamChunk;
          try {
            parsed = JSON.parse(data) as OpenAIStreamChunk;
          } catch {
            continue; // tolerate malformed keep-alives
          }
          const delta = parsed.choices?.[0]?.delta;
          if (delta && typeof delta.content === 'string' && delta.content.length > 0) {
            yield { content: delta.content };
          }
          if (parsed.usage) {
            sawUsage = true;
            yield {
              content: '',
              usage: {
                promptTokens: parsed.usage.prompt_tokens,
                completionTokens: parsed.usage.completion_tokens,
              },
            };
          }
        }
      }
    }
    if (!sawUsage) {
      // Some servers (older Ollama/vLLM) never send usage — that's fine,
      // the chat engine estimates tokens when none is reported.
    }
  }

  protected displayName(): string {
    return 'the provider';
  }

  async listModels(endpoint: ProviderEndpointConfig): Promise<string[]> {
    const url = this.endpointUrl(endpoint, '/models');
    const res = await fetchProvider(url, {
      method: 'GET',
      headers: this.headers(endpoint),
      timeoutMs: 10_000,
    });
    if (!res.ok) throw await normalizeProviderError(res, this.displayName());
    const json = (await res.json()) as { data?: { id?: string }[] };
    return (json.data ?? []).map((m) => m.id ?? '').filter(Boolean);
  }

  async healthCheck(endpoint: ProviderEndpointConfig): Promise<{ ok: boolean; detail?: string }> {
    try {
      const models = await this.listModels(endpoint);
      return { ok: true, detail: `${models.length} models available` };
    } catch (err) {
      const e = err as AdapterErrorShape;
      return { ok: false, detail: e.message };
    }
  }
}

interface AdapterErrorShape extends Error {
  code?: string;
}

interface OpenAIStreamChunk {
  choices?: {
    delta?: { content?: string | null; role?: string };
    finish_reason?: string | null;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}
