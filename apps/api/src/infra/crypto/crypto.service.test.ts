import { describe, expect, it } from 'vitest';
import { parseEncryptionKeys } from '../../config/env';
import { CryptoService } from './crypto.service';

// CryptoService reads validated env at construction; provide test values.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://test:test@127.0.0.1:55433/noop';
process.env.JWT_ACCESS_SECRET ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_REFRESH_SECRET ??= 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
process.env.ENCRYPTION_KEYS =
  'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef,v2:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

const KEYS =
  'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef,v2:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';

function makeService(): CryptoService {
  const keys = parseEncryptionKeys(KEYS);
  const svc = new CryptoService();
  // Rebind private config for test determinism
  (svc as unknown as { config: { encryptionKeys: typeof keys; currentEncryptionKey: typeof keys[0] } }).config =
    {
      encryptionKeys: keys,
      currentEncryptionKey: keys[keys.length - 1]!,
    };
  return svc;
}

describe('CryptoService', () => {
  const svc = makeService();

  it('round-trips a secret', () => {
    const { ciphertext, keyVersion } = svc.encrypt('sk-super-secret-123');
    expect(keyVersion).toBe(2);
    expect(ciphertext).not.toContain('sk-super-secret');
    expect(svc.decrypt(ciphertext)).toBe('sk-super-secret-123');
  });

  it('produces different ciphertext for identical plaintext (random IV)', () => {
    const a = svc.encrypt('same');
    const b = svc.encrypt('same');
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('decrypts data written with an older key version', () => {
    const oldKey = parseEncryptionKeys(KEYS)[0]!;
    const legacy = svc.encryptWithKey('legacy-key-value', oldKey);
    expect(legacy.startsWith('v1:')).toBe(true);
    expect(svc.decrypt(legacy)).toBe('legacy-key-value');
  });

  it('rejects tampered ciphertext (GCM auth)', () => {
    const { ciphertext } = svc.encrypt('important');
    const tampered = ciphertext.replace(/.$/, ciphertext.endsWith('A') ? 'B' : 'A');
    expect(() => svc.decrypt(tampered)).toThrow();
  });

  it('rejects unknown key versions', () => {
    const bogus = 'v9:abcd:abcd:abcd';
    expect(() => svc.decrypt(bogus)).toThrow(/No encryption key/);
  });

  it('rotates records written with older keys', () => {
    const oldKey = parseEncryptionKeys(KEYS)[0]!;
    const legacy = svc.encryptWithKey('rotate-me', oldKey);
    const rotated = svc.rotateIfNeeded(legacy, 1);
    expect(rotated).not.toBeNull();
    expect(rotated!.startsWith('v2:')).toBe(true);
    expect(svc.decrypt(rotated!)).toBe('rotate-me');
    // Already current → no-op
    expect(svc.rotateIfNeeded('v2:x:y:z', 2)).toBeNull();
  });

  it('hashes tokens deterministically for storage', () => {
    expect(svc.hashToken('token')).toBe(svc.hashToken('token'));
    expect(svc.hashToken('token')).not.toBe(svc.hashToken('Token'));
  });
});
