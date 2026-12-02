import { adapterError, type AdapterError } from './adapter.types';
import { maskSecrets } from '../../utils/mask';

/** Shared HTTP plumbing for provider adapters: timeout, abort, error normalization. */
export async function fetchProvider(
  url: string,
  init: RequestInit & { signal?: AbortSignal; timeoutMs?: number },
): Promise<Response> {
  const controller = new AbortController();
  const timeout = init.timeoutMs
    ? setTimeout(() => controller.abort(new Error('Provider request timed out')), init.timeoutMs)
    : null;
  const onOuterAbort = () => controller.abort(new Error('Client aborted'));
  init.signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        ...init.headers,
        'user-agent': 'ModelUI/1.0 (+https://github.com/xpoorib/Model-UI)',
      },
    });
  } catch (err) {
    if (init.signal?.aborted) {
      throw adapterError('CANCELLED', 'Request cancelled', { retryable: false });
    }
    if (timeout !== null && controller.signal.aborted && !init.signal?.aborted) {
      throw adapterError('TIMEOUT', 'Provider request timed out', { retryable: true });
    }
    throw adapterError('NETWORK_ERROR', `Could not reach provider endpoint: ${err instanceof Error ? err.message : 'unknown error'}`, {
      retryable: true,
    });
  } finally {
    if (timeout !== null) clearTimeout(timeout);
    init.signal?.removeEventListener('abort', onOuterAbort);
  }
}

/** Convert a provider HTTP error response into a normalized AdapterError. */
export async function normalizeProviderError(
  res: Response,
  providerName: string,
): Promise<AdapterError> {
  let bodyText = '';
  try {
    bodyText = await res.text();
  } catch {
    // ignore
  }
  const snippet = maskSecrets(bodyText.slice(0, 500));
  let detail: string | undefined;
  try {
    const json = JSON.parse(bodyText) as Record<string, unknown>;
    const errObj = (json.error ?? json.message ?? null) as Record<string, unknown> | string | null;
    if (typeof errObj === 'string') detail = errObj;
    else if (errObj && typeof errObj === 'object')
      detail = String(errObj.message ?? JSON.stringify(errObj).slice(0, 300));
  } catch {
    detail = bodyText ? snippet : undefined;
  }
  detail = detail ? maskSecrets(detail.slice(0, 400)) : undefined;

  const code: AdapterError['code'] =
    res.status === 401 || res.status === 403
      ? 'AUTH_FAILED'
      : res.status === 429
        ? 'RATE_LIMITED'
        : res.status === 404
          ? 'MODEL_NOT_FOUND'
          : 'PROVIDER_ERROR';

  const friendly = {
    AUTH_FAILED: `${providerName} rejected the API key (401/403). Check the credential.`,
    RATE_LIMITED: `${providerName} rate limit reached. Retry shortly.`,
    MODEL_NOT_FOUND: `Model not found on ${providerName}. Check the model id.`,
    PROVIDER_ERROR: `${providerName} returned an error (HTTP ${res.status}).`,
  }[code]!;

  return adapterError(code, friendly, {
    status: res.status,
    detail,
    retryable: code === 'RATE_LIMITED' || res.status >= 500,
  });
}

/** Read a response body as an async iterable of strings, tolerating aborts. */
export async function* readBodyLines(res: Response): AsyncGenerator<string> {
  if (!res.body) return;
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield decoder.decode(value, { stream: true });
    }
    const tail = decoder.decode();
    if (tail) yield tail;
  } catch (err) {
    if (isAbortError(err)) {
      throw adapterError('CANCELLED', 'Stream cancelled', { retryable: false });
    }
    throw err;
  } finally {
    reader.releaseLock();
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
}
