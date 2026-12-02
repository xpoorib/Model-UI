/**
 * Incremental Server-Sent Events parser for provider HTTP streams.
 * Handles multi-byte chunk boundaries, multi-line data payloads, [DONE] sentinels.
 */
export class SseParser {
  private buffer = '';

  /** Feed a raw chunk; returns the data payloads of completed events. */
  push(chunk: string): string[][] {
    // Normalize CRLF/CR line endings (SSE allows all three).
    this.buffer += chunk.replace(/\r\n?/g, '\n');
    const events: string[][] = [];
    // SSE events are separated by a blank line.
    let idx: number;
    while ((idx = this.buffer.indexOf('\n\n')) !== -1) {
      const rawEvent = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 2);
      const dataLines: string[] = [];
      for (const line of rawEvent.split('\n')) {
        const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
        if (trimmed.startsWith('data:')) {
          dataLines.push(trimmed.slice(5).trimStart());
        }
      }
      if (dataLines.length > 0) events.push(dataLines);
    }
    return events;
  }
}

export const DONE_SENTINEL = '[DONE]';
