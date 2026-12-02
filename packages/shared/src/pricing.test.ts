import { describe, expect, it } from 'vitest';
import { estimateCost, estimateTokens } from '../src/pricing';

describe('estimateCost', () => {
  it('returns null when no usage is known', () => {
    expect(estimateCost('gpt-4o', null, null)).toBeNull();
  });

  it('prices known models per 1M tokens', () => {
    // gpt-4o: $2.50 input, $10 output per 1M
    expect(estimateCost('gpt-4o', 1_000_000, 1_000_000)).toBeCloseTo(12.5, 6);
  });

  it('prefers the longest matching prefix', () => {
    // gpt-4o-mini must not match gpt-4o pricing
    expect(estimateCost('gpt-4o-mini', 1_000_000, 0)).toBeCloseTo(0.15, 6);
  });

  it('honors per-model overrides', () => {
    expect(estimateCost('custom-model', 1000, 2000, { input: 5, output: 10 })).toBeCloseTo(
      (1000 * 5 + 2000 * 10) / 1_000_000,
      9,
    );
  });

  it('treats unknown models as free unless overridden', () => {
    expect(estimateCost('totally-unknown-model', 1000, 1000)).toBe(0);
  });

  it('handles null components', () => {
    expect(estimateCost('gpt-4o', 1_000_000, null)).toBeCloseTo(2.5, 6);
    expect(estimateCost('gpt-4o', null, 1_000_000)).toBeCloseTo(10, 6);
  });
});

describe('estimateTokens', () => {
  it('estimates roughly 4 chars per token', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('a')).toBe(1);
  });
});
