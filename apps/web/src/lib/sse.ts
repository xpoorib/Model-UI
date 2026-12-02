import type { StreamEvent } from '@model-ui/shared';

/**
 * Consumes an SSE POST stream (chat generation) and invokes `onEvent` per
 * parsed event. Aborting the fetch stops the stream client-side and cancels
 * generation server-side.
 */
export async function consumeSseStream(
  response: Response,
  onEvent: (event: StreamEvent) => void,
): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of raw.split('\n')) {
          const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
          if (!clean.startsWith('data:')) continue;
          const payload = clean.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            onEvent(JSON.parse(payload) as StreamEvent);
          } catch {
            // ignore malformed keep-alive frames
          }
        }
      }
    }
    const tail = decoder.decode();
    if (tail) {
      for (const line of tail.split('\n')) {
        if (line.startsWith('data:')) {
          try {
            onEvent(JSON.parse(line.slice(5).trim()) as StreamEvent);
          } catch {
            // ignore
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** POST to the chat endpoint and return the streaming response. */
export async function startChatStream(
  path: string,
  body: unknown,
  accessToken: string | null,
  signal: AbortSignal,
): Promise<Response> {
  return fetch(`/api${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
  });
}
