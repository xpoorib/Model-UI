import { Injectable } from '@nestjs/common';
import { RedisService, type MinimalRedisClient } from '../redis.service';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSec: number;
}

/** Fixed-window counter store. Redis-backed in production; memory otherwise. */
interface CounterStore {
  increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
}

class MemoryCounterStore implements CounterStore {
  private counters = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = 0;

  async increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
    const now = Date.now();
    this.sweep(now);
    const entry = this.counters.get(key);
    if (!entry || entry.resetAt <= now) {
      const resetAt = now + windowMs;
      this.counters.set(key, { count: 1, resetAt });
      return { count: 1, resetAt };
    }
    entry.count += 1;
    return { count: entry.count, resetAt: entry.resetAt };
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 30_000) return;
    this.lastSweep = now;
    for (const [k, v] of this.counters) {
      if (v.resetAt <= now) this.counters.delete(k);
    }
  }
}

class RedisCounterStore implements CounterStore {
  constructor(private readonly redis: MinimalRedisClient) {}

  async increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
    const windowId = Math.floor(Date.now() / windowMs);
    const redisKey = `rl:${key}:${windowId}`;
    const count = await this.redis.incr(redisKey);
    if (count === 1) {
      await this.redis.pExpire(redisKey, windowMs + 1000);
    }
    const resetAt = (windowId + 1) * windowMs;
    return { count, resetAt };
  }
}

@Injectable()
export class RateLimitService {
  private readonly memory = new MemoryCounterStore();

  constructor(private readonly redisService: RedisService) {}

  private store(): CounterStore {
    const client = this.redisService.getClient();
    if (client?.isOpen) {
      return new RedisCounterStore(client);
    }
    return this.memory;
  }

  async tryConsume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const { count, resetAt } = await this.store().increment(key, windowMs);
    const allowed = count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - count),
      limit,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
    };
  }
}
