import { SetMetadata } from '@nestjs/common';

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  /** Key namespace (route class, e.g. "auth"). Combined with IP or user id. */
  scope: string;
}

export const RATE_LIMIT_KEY = 'rate_limit';

/**
 * Declares a rate limit for a route. Applied by RateLimitGuard.
 */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);
