import { adapterError, type AdapterChatRequest, type AdapterDelta, type ProviderEndpointConfig } from './adapter.types';
import { fetchProvider, normalizeProviderError, readBodyLines } from './http';
import { DONE_SENTINEL, SseParser } from './sse';
import type { ProviderAdapter } from './adapter.types';

/**
 * Azure OpenAI adapter. Azure exposes the OpenAI surface but with:
 *  - URL: {baseUrl}/openai/deployments/{deployment}/chat/completions?api-version=…
 *  - Auth: `api-key` header instead of Bearer
 *  - Model = deployment name
 */
export class AzureOpenAIAdapter implements ProviderAdapter {
  readonly providerType = 'AZURE_OPENAI' as const;

  private buildUrl(endpoint: ProviderEndpointConfig, deployment: string): string {
    const base = (endpoint.baseUrl ?? '').replace(/\/+$/, '');
    if (!base) {
      throw adapterError('PROVIDER_ERROR', 'Azure OpenAI provider requires a baseUrl (resource endpoint)');
    }
    const version = endpoint.apiVersion ?? '2024-10-21';
    return `${base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=${encodeURIComponent(version)}`;
  }

  async *streamChat(
    req: AdapterChatRequest,
    endpoint: ProviderEndpointConfig,
  ): AsyncIterable<AdapterDelta> {
    const url = this.buildUrl(endpoint, req.model);
    const res = await fetchProvider(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'api-key': endpoint.apiKey,
      },
      body: JSON.stringify({
        messages: req.messages.map((m) => ({ role: m.role.toLowerCase(), content: m.content })),
        stream: req.stream,
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(req.maxTokens !== undefined ? { max_tokens: req.maxTokens } : {}),
        ...(req.topP !== undefined ? { top_p: req.topP } : {}),
      }),
      signal: req.signal,
      timeoutMs: req.timeoutMs,
    });
    if (!res.ok) throw await normalizeProviderError(res, 'Azure OpenAI');

    const parser = new SseParser();
    for await (const chunk of readBodyLines(res)) {
      for (const dataLines of parser.push(chunk)) {
        for (const data of dataLines) {
          if (data === DONE_SENTINEL) return;
          let parsed: AzureStreamChunk;
          try {
            parsed = JSON.parse(data) as AzureStreamChunk;
          } catch {
            continue;
          }
          const delta = parsed.choices?.[0]?.delta;
          if (delta && typeof delta.content === 'string' && delta.content.length > 0) {
            yield { content: delta.content };
          }
        }
      }
    }
  }

  async listModels(endpoint: ProviderEndpointConfig): Promise<string[]> {
    const base = (endpoint.baseUrl ?? '').replace(/\/+$/, '');
    if (!base) {
      throw adapterError('PROVIDER_ERROR', 'Azure OpenAI provider requires a baseUrl');
    }
    const version = endpoint.apiVersion ?? '2024-10-21';
    const res = await fetchProvider(
      `${base}/openai/models?api-version=${encodeURIComponent(version)}`,
      {
        method: 'GET',
        headers: { 'api-key': endpoint.apiKey },
        timeoutMs: 10_000,
      },
    );
    if (!res.ok) throw await normalizeProviderError(res, 'Azure OpenAI');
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

interface AzureStreamChunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}
