import type { MessageRole, ProviderType } from '@model-ui/shared';

/** Normalized chat request handed to every provider adapter. */
export interface AdapterChatRequest {
  model: string;
  messages: AdapterMessage[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stream: boolean;
  /** AbortSignal wired to client disconnect / stop generation. */
  signal?: AbortSignal;
  /** Hard timeout for the whole generation (ms). */
  timeoutMs?: number;
}

export interface AdapterMessage {
  role: MessageRole;
  content: string | AdapterContentPart[];
}

export type AdapterContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; base64: string };

/** Normalizes string/parts content into text-only form (for non-vision models). */
export function contentToText(content: AdapterMessage['content']): string {
  if (typeof content === 'string') return content;
  return content
    .map((p) => (p.type === 'text' ? p.text : '[attached image]'))
    .join('\n');
}

export interface AdapterDelta {
  content: string;
  /** Present on the final chunk when the provider reports usage. */
  usage?: AdapterUsage;
}

export interface AdapterUsage {
  promptTokens?: number;
  completionTokens?: number;
}

export interface AdapterError extends Error {
  code:
    | 'AUTH_FAILED'
    | 'RATE_LIMITED'
    | 'MODEL_NOT_FOUND'
    | 'CONTEXT_TOO_LONG'
    | 'PROVIDER_ERROR'
    | 'NETWORK_ERROR'
    | 'CANCELLED'
    | 'TIMEOUT';
  /** True when retrying the same request may succeed. */
  retryable: boolean;
  /** HTTP status returned by the provider (if any). */
  status?: number;
  /** Sanitized provider detail (already stripped of secrets). */
  detail?: string;
}

export interface ProviderEndpointConfig {
  apiKey: string;
  baseUrl?: string | null;
  apiVersion?: string | null;
  /** Azure deployment/resource names. */
  resource?: string | null;
}

/**
 * The provider-agnostic integration contract. Adding a new AI provider means
 * implementing this interface and registering it in the adapter factory —
 * the chat engine never changes.
 */
export interface ProviderAdapter {
  readonly providerType: ProviderType;
  /** Stream chat completions as an async iterable of text deltas. */
  streamChat(req: AdapterChatRequest, endpoint: ProviderEndpointConfig): AsyncIterable<AdapterDelta>;
  /** List model ids available on this endpoint (best effort). */
  listModels(endpoint: ProviderEndpointConfig): Promise<string[]>;
  /** Cheap liveness/auth probe. */
  healthCheck(endpoint: ProviderEndpointConfig): Promise<{ ok: boolean; detail?: string }>;
}

export function adapterError(
  code: AdapterError['code'],
  message: string,
  opts: { retryable?: boolean; status?: number; detail?: string } = {},
): AdapterError {
  const err = new Error(message) as AdapterError;
  err.code = code;
  err.retryable = opts.retryable ?? (code === 'RATE_LIMITED' || code === 'NETWORK_ERROR');
  err.status = opts.status;
  err.detail = opts.detail;
  return err;
}
