import { adapterError, type AdapterChatRequest, type AdapterDelta, type ProviderEndpointConfig, type ProviderAdapter } from './adapter.types';
import { fetchProvider, normalizeProviderError, readBodyLines } from './http';
import { SseParser } from './sse';

const GEMINI_DEFAULT_BASE = 'https://generativelanguage.googleapis.com';

/**
 * Google Gemini adapter (Generative Language API). Gemini uses its own wire
 * format, so this adapter translates:
 *  - messages → contents[{role: user|model, parts:[{text}]}]
 *  - system prompt → systemInstruction
 *  - SSE alt=sse stream: candidates[0].content.parts[0].text deltas,
 *    usageMetadata at the end.
 */
export class GeminiAdapter implements ProviderAdapter {
  readonly providerType = 'GEMINI' as const;

  private baseUrl(endpoint: ProviderEndpointConfig): string {
    return (endpoint.baseUrl ?? GEMINI_DEFAULT_BASE).replace(/\/+$/, '');
  }

  async *streamChat(
    req: AdapterChatRequest,
    endpoint: ProviderEndpointConfig,
  ): AsyncIterable<AdapterDelta> {
    const base = this.baseUrl(endpoint);
    const systemParts = req.messages.filter((m) => m.role === 'SYSTEM');
    const contents = req.messages
      .filter((m) => m.role !== 'SYSTEM')
      .map((m) => ({
        role: m.role === 'ASSISTANT' ? 'model' : 'user',
        parts:
          typeof m.content === 'string'
            ? [{ text: m.content }]
            : m.content.map((p) =>
                p.type === 'text'
                  ? { text: p.text }
                  : { inline_data: { mime_type: p.mimeType, data: p.base64 } },
              ),
      }));

    const generationConfig: Record<string, unknown> = {};
    if (req.temperature !== undefined) generationConfig.temperature = req.temperature;
    if (req.maxTokens !== undefined) generationConfig.maxOutputTokens = req.maxTokens;
    if (req.topP !== undefined) generationConfig.topP = req.topP;

    const url = `${base}/v1beta/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`;
    const res = await fetchProvider(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': endpoint.apiKey,
      },
      body: JSON.stringify({
        contents,
        generationConfig,
        ...(systemParts.length > 0
          ? { systemInstruction: { parts: systemParts.map((m) => ({ text: m.content })) } }
          : {}),
      }),
      signal: req.signal,
      timeoutMs: req.timeoutMs,
    });
    if (!res.ok) throw await normalizeProviderError(res, 'Google Gemini');

    const parser = new SseParser();
    for await (const chunk of readBodyLines(res)) {
      for (const dataLines of parser.push(chunk)) {
        for (const data of dataLines) {
          let evt: GeminiStreamChunk;
          try {
            evt = JSON.parse(data) as GeminiStreamChunk;
          } catch {
            continue;
          }
          const parts = evt.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (typeof part.text === 'string' && part.text.length > 0) {
              yield { content: part.text };
            }
          }
          if (evt.usageMetadata) {
            yield {
              content: '',
              usage: {
                promptTokens: evt.usageMetadata.promptTokenCount,
                completionTokens: evt.usageMetadata.candidatesTokenCount,
              },
            };
          }
        }
      }
    }
  }

  async listModels(endpoint: ProviderEndpointConfig): Promise<string[]> {
    const base = this.baseUrl(endpoint);
    const res = await fetchProvider(`${base}/v1beta/models`, {
      method: 'GET',
      headers: { 'x-goog-api-key': endpoint.apiKey },
      timeoutMs: 10_000,
    });
    if (!res.ok) throw await normalizeProviderError(res, 'Google Gemini');
    const json = (await res.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    return (json.models ?? [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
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

interface GeminiStreamChunk {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}
