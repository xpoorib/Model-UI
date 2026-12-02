import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { loadEnv } from '../config/env';

/** Minimal structural type for the redis client (avoids duplicate-type conflicts). */
export interface MinimalRedisClient {
  isOpen: boolean;
  connect(): Promise<void>;
  quit(): Promise<void>;
  incr(key: string): Promise<number>;
  pExpire(key: string, ms: number): Promise<number | boolean>;
}

/**
 * Optional Redis connection. When REDIS_URL is not configured (or the server
 * is unreachable) the application degrades gracefully to in-memory stores —
 * useful for local development and tests; production should use Redis.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: MinimalRedisClient | null = null;
  private connecting: Promise<MinimalRedisClient | null> | null = null;

  get available(): boolean {
    return this.client !== null && this.client.isOpen;
  }

  getClient(): MinimalRedisClient | null {
    return this.client;
  }

  async onModuleInit(): Promise<void> {
    const env = loadEnv();
    if (!env.REDIS_URL) {
      this.logger.warn('REDIS_URL not set — using in-memory fallback for cache/rate limiting');
      return;
    }
    await this.connect();
  }

  private async connect(): Promise<MinimalRedisClient | null> {
    if (this.client) return this.client;
    this.connecting ??= (async () => {
      try {
        const { createClient } = await import('redis');
        const env = loadEnv();
        const client = createClient({ url: env.REDIS_URL }) as unknown as MinimalRedisClient & {
          on: (event: string, fn: (err: Error) => void) => void;
        };
        client.on('error', (err) => this.logger.warn(`Redis error: ${err.message}`));
        await client.connect();
        this.client = client;
        this.logger.log('Redis connected');
        return client;
      } catch (err) {
        this.logger.warn(
          `Redis unavailable (${err instanceof Error ? err.message : String(err)}) — using in-memory fallback`,
        );
        this.client = null;
        return null;
      } finally {
        this.connecting = null;
      }
    })();
    return this.connecting;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client?.isOpen) await this.client.quit().catch(() => undefined);
  }
}
