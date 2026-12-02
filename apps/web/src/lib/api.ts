'use client';

import type { ApiErrorShape } from '@model-ui/shared';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type TokenProvider = () => string | null;
type OnUnauthorized = () => Promise<boolean>; // attempts refresh; true = retry

let getToken: TokenProvider = () => null;
let refreshAndRetry: OnUnauthorized = async () => false;

/** Called once by the auth store to wire token access. */
export function configureApi(opts: {
  getToken: TokenProvider;
  refreshAndRetry: OnUnauthorized;
}): void {
  getToken = opts.getToken;
  refreshAndRetry = opts.refreshAndRetry;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip the automatic refresh-retry on 401. */
  noRetry?: boolean;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const doFetch = async (): Promise<Response> => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    return fetch(`/api${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      signal: opts.signal,
    });
  };

  let res = await doFetch();
  if (res.status === 401 && !opts.noRetry) {
    const refreshed = await refreshAndRetry();
    if (refreshed) res = await doFetch();
  }

  if (res.status === 204) return undefined as T;

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new ApiError(res.status, 'HTTP_ERROR', `Request failed (${res.status})`);
    }
    // Blob/text responses (downloads) are handled by callers using raw paths.
    return (await res.blob()) as unknown as T;
  }

  const json = (await res.json()) as T | ApiErrorShape;
  if (!res.ok) {
    const err = (json as ApiErrorShape).error;
    throw new ApiError(
      res.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? `Request failed (${res.status})`,
      err?.details,
    );
  }
  return json as T;
}

/** Authenticated raw fetch (file downloads, exports). */
export async function apiRaw(path: string, opts: { signal?: AbortSignal } = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, { headers, credentials: 'same-origin', signal: opts.signal });
  if (res.status === 401) {
    const refreshed = await refreshAndRetry();
    if (refreshed) {
      const token2 = getToken();
      if (token2) headers.authorization = `Bearer ${token2}`;
      return fetch(`/api${path}`, { headers, credentials: 'same-origin', signal: opts.signal });
    }
  }
  return res;
}
