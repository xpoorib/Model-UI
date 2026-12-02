import { Injectable } from '@nestjs/common';

export interface ActiveStream {
  messageId: string;
  conversationId: string;
  userId: string;
  modelId: string;
  startedAt: number;
  abort: () => void;
}

/**
 * Tracks in-flight generations. Enables:
 *  - cancel/stop from the client (or admin abuse response),
 *  - active-stream counts for monitoring,
 *  - stale-stream recovery after restarts.
 * In a multi-node deployment this would be backed by Redis pub/sub; the
 * in-process registry is the correct primitive for single-node deployments.
 */
@Injectable()
export class StreamRegistry {
  private streams = new Map<string, ActiveStream>();

  register(stream: ActiveStream): void {
    this.streams.set(stream.messageId, stream);
  }

  finish(messageId: string): void {
    this.streams.delete(messageId);
  }

  stop(messageId: string, userId?: string): boolean {
    const stream = this.streams.get(messageId);
    if (!stream) return false;
    if (userId && stream.userId !== userId) return false;
    stream.abort();
    return true;
  }

  stopAllForUser(userId: string): number {
    let count = 0;
    for (const stream of this.streams.values()) {
      if (stream.userId === userId) {
        stream.abort();
        count++;
      }
    }
    return count;
  }

  list(): (Omit<ActiveStream, 'abort'> & { durationMs: number })[] {
    const now = Date.now();
    return [...this.streams.values()].map(({ abort, ...rest }) => ({
      ...rest,
      durationMs: now - rest.startedAt,
    }));
  }

  get size(): number {
    return this.streams.size;
  }
}
