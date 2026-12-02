import { describe, expect, it } from 'vitest';
import { maskApiKey, maskSecrets, redactIp } from './mask';

describe('mask utils', () => {
  it('masks API keys keeping short prefix/suffix', () => {
    expect(maskApiKey('sk-proj-abcdefghij1234567890')).toBe('sk-…7890');
    expect(maskApiKey('short')).toBe('••••');
  });

  it('redacts bearer tokens and api keys in free text', () => {
    const input =
      'request failed with header authorization=Bearer abcdef1234567890abcdef and x-api-key: sk-proj-abcdefghij1234567890';
    const out = maskSecrets(input);
    expect(out).not.toContain('abcdef1234567890abcdef');
    expect(out).toContain('••••');
  });

  it('redacts sk- style keys', () => {
    const out = maskSecrets('error for key sk-1234567890abcdef1234');
    expect(out).not.toContain('sk-1234567890abcdef1234');
    expect(out).toContain('sk-…');
  });

  it('redacts IPv4 last octet', () => {
    expect(redactIp('203.0.113.42')).toBe('203.0.113.0');
    expect(redactIp('2001:db8:1234:5678:9abc::1')).toBe('2001:db8:1234:5678::');
    expect(redactIp(null)).toBeNull();
  });
});
