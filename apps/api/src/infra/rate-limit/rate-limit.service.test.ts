import { describe, expect, it } from 'vitest';
import { RateLimitService } from './rate-limit.service';

const svc = new RateLimitService({ getClient: () => null } as never);

describe('RateLimitService (memory store)', () => {
  it('allows up to the limit then blocks', async () => {
    const key = `test-${Math.random()}`;
    for (let i = 0; i < 3; i++) {
      const r = await svc.tryConsume(key, 3, 60_000);
      expect(r.allowed).toBe(true);
    }
    const blocked = await svc.tryConsume(key, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it('isolates different keys', async () => {
    const a = `a-${Math.random()}`;
    const b = `b-${Math.random()}`;
    await svc.tryConsume(a, 1, 60_000);
    const r2 = await svc.tryConsume(b, 1, 60_000);
    expect(r2.allowed).toBe(true);
  });

  it('resets after the window elapses', async () => {
    const key = `win-${Math.random()}`;
    await svc.tryConsume(key, 1, 10);
    await new Promise((r) => setTimeout(r, 25));
    const r = await svc.tryConsume(key, 1, 10);
    expect(r.allowed).toBe(true);
  });
});
