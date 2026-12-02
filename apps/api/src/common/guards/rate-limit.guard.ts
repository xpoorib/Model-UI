import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RATE_LIMIT_KEY, type RateLimitOptions } from '../decorators/rate-limit.decorator';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service';
import type { AuthenticatedUser } from '../interfaces/authenticated-user';

/** Client IP behind the preview/reverse proxy (set trust proxy in main.ts). */
export function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0]!.trim();
  }
  return req.ip ?? 'unknown';
}

/**
 * Fixed-window rate limiting. Unauthenticated routes are keyed by IP;
 * authenticated routes by user id (falls back to IP).
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Tests exercise rate limiting at the service level (unit tests) and keep
    // HTTP suites deterministic, so the guard is a no-op under NODE_ENV=test.
    if (process.env.NODE_ENV === 'test') return true;

    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) return true;

    const req = context.switchToHttp().getRequest<{
      ip?: string;
      headers: Record<string, unknown>;
      user?: AuthenticatedUser;
    }>();
    const key = `rl:${options.scope}:${req.user?.id ?? clientIp(req)}`;
    const result = await this.rateLimit.tryConsume(key, options.limit, options.windowMs);
    if (!result.allowed) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please slow down and try again shortly.',
          retryAfterSec: result.retryAfterSec,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
