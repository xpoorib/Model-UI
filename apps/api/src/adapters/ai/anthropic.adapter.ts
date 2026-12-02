import { adapterError, contentToText, type AdapterChatRequest, type AdapterDelta, type ProviderEndpointConfig, type ProviderAdapter } from './adapter.types';
import { fetchProvider, normalizeProviderError, readBodyLines } from './http';
import { SseParser } from './sse';

const ANTHROPIC_DEFAULT_BASE = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';

/**
 * Anthropic Messages API adapter. Anthropic is not OpenAI-compatible:
 *  - POST {base}/v1/messages with `x-api-key` + `anthropic-version` headers
 *  - System prompt is a top-level `system` field, not a message
 *  - Stream events: content_block_delta → delta.text
 *  - max_tokens is required
 */
export class AnthropicAdapter implements ProviderAdapter {
  readonly providerType = 'ANTHROPIC' as const;

  async *streamChat(
    req: AdapterChatRequest,
    endpoint: ProviderEndpointConfig,
  ): AsyncIterable<AdapterDelta> {
    const base = (endpoint.baseUrl ?? ANTHROPIC_DEFAULT_BASE).replace(/\/+$/, '');
    const messages = req.messages
      .filter((m) => m.role !== 'SYSTEM')
      .map((m) => ({
        role: m.role === 'ASSISTANT' ? 'assistant' : 'user',
        content:
          typeof m.content === 'string'
            ? m.content
            : m.content.map((p) =>
                p.type === 'text'
                  ? { type: 'text', text: p.text }
                  : {
                      type: 'image',
                      source: { type: 'base64', media_type: p.mimeType, data: p.base64 },
                    },
              ),
      }));
    const system = req.messages
      .filter((m) => m.role === 'SYSTEM')
      .map((m) => contentToText(m.content))
      .join('\n\n');

    const res = await fetchProvider(`${base}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': endpoint.apiKey,
        'anthropic-version': endpoint.apiVersion ?? ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: req.model,
        max_tokens: req.maxTokens ?? 4096,
        stream: true,
        messages,
        ...(system ? { system } : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.topP !== undefined ? { top_p: req.topP } : {}),
      }),
      signal: req.signal,
      timeoutMs: req.timeoutMs,
    });
    if (!res.ok) throw await normalizeProviderError(res, 'Anthropic');

    const parser = new SseParser();
    for await (const chunk of readBodyLines(res)) {
      for (const dataLines of parser.push(chunk)) {
        for (const data of dataLines) {
          let evt: AnthropicStreamEvent;
          try {
            evt = JSON.parse(data) as AnthropicStreamEvent;
          } catch {
            continue;
          }
          if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) {
            yield { content: evt.delta.text };
          } else if (evt.type === 'message_start' && evt.message?.usage) {
            yield {
              content: '',
              usage: { promptTokens: evt.message.usage.input_tokens },
            };
          } else if (evt.type === 'message_delta' && evt.usage) {
            yield {
              content: '',
              usage: { completionTokens: evt.usage.output_tokens },
            };
          } else if (evt.type === 'error') {
            throw adapterError('PROVIDER_ERROR', evt.error?.message ?? 'Anthropic stream error', {
              retryable: true,
            });
          }
        }
      }
    }
  }

  async listModels(endpoint: ProviderEndpointConfig): Promise<string[]> {
    const base = (endpoint.baseUrl ?? ANTHROPIC_DEFAULT_BASE).replace(/\/+$/, '');
    const res = await fetchProvider(`${base}/v1/models`, {
      method: 'GET',
      headers: {
        'x-api-key': endpoint.apiKey,
        'anthropic-version': endpoint.apiVersion ?? ANTHROPIC_VERSION,
      },
      timeoutMs: 10_000,
    });
    if (!res.ok) throw await normalizeProviderError(res, 'Anthropic');
    const json = (await res.json()) as { data?: { id?: string }[] };
    return (json.data ?? []).map((m) => m.id ?? '').filter(Boolean);
  }

  async healthCheck(endpoint: ProviderEndpointConfig): Promise<{ ok: boolean; detail?: string }> {
    try {
      const models = await this.listModels(endpoint);
      return { ok: true, detail: `${models.length} models available` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : 'unknown error' };
    }
  }
}

type AnthropicStreamEvent =
  | { type: 'message_start'; message?: { usage?: { input_tokens?: number; output_tokens?: number } } }
  | { type: 'content_block_delta'; delta?: { type?: string; text?: string } }
  | { type: 'message_delta'; usage?: { output_tokens?: number } }
  | { type: 'message_stop' }
  | { type: 'error'; error?: { type?: string; message?: string } };
