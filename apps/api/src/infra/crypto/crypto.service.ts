import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'crypto';
import { Injectable } from '@nestjs/common';
import { buildConfig } from '../../config/configuration';
import { loadEnv } from '../../config/env';
import type { AppConfig, ParsedEncryptionKey } from '../../config/configuration';

/**
 * Envelope encryption for provider API keys at rest.
 *
 * - AES-256-GCM with a random 12-byte IV per record.
 * - Data keys are versioned (`v1:…`) enabling key rotation: records store the
 *   keyVersion used at write time and are re-encrypted lazily on read/write.
 * - Auth tag is stored alongside the ciphertext (GCM authentication).
 *
 * Ciphertext format: `v<version>:<iv b64url>:<tag b64url>:<ct b64url>`
 */
@Injectable()
export class CryptoService {
  private readonly config: AppConfig;

  constructor() {
    this.config = buildConfig(loadEnv());
  }

  encrypt(plaintext: string): { ciphertext: string; keyVersion: number } {
    const key = this.config.currentEncryptionKey;
    return { ciphertext: this.encryptWithKey(plaintext, key), keyVersion: key.version };
  }

  encryptWithKey(plaintext: string, key: ParsedEncryptionKey): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key.key, iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v${key.version}:${iv.toString('base64url')}:${tag.toString('base64url')}:${ct.toString('base64url')}`;
  }

  decrypt(ciphertext: string): string {
    const m = /^v(\d+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/.exec(ciphertext);
    if (!m) throw new Error('Malformed ciphertext');
    const version = Number(m[1]);
    const key = this.config.encryptionKeys.find((k) => k.version === version);
    if (!key) throw new Error(`No encryption key available for version ${version}`);
    const iv = Buffer.from(m[2]!, 'base64url');
    const tag = Buffer.from(m[3]!, 'base64url');
    const ct = Buffer.from(m[4]!, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  }

  /**
   * Encrypt with the current key if the record was written with an older key
   * (rotation). Returns null when re-encryption is unnecessary.
   */
  rotateIfNeeded(ciphertext: string, keyVersion: number): string | null {
    if (keyVersion === this.config.currentEncryptionKey.version) return null;
    const plaintext = this.decrypt(ciphertext);
    return this.encryptWithKey(plaintext, this.config.currentEncryptionKey);
  }

  /** Constant-time comparison for token hashes. */
  safeEqual(a: string, b: string): boolean {
    const ha = createHash('sha256').update(a).digest();
    const hb = createHash('sha256').update(b).digest();
    return timingSafeEqual(ha, hb);
  }

  /** SHA-256 hash for storing refresh/reset tokens (irreversible). */
  hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** PBKDF2-free fast hash for low-entropy identifiers (checksums etc.). */
  quickHash(input: string): string {
    return createHash('sha256').update(input).digest('hex');
  }

  deriveKey(secret: string, salt: Buffer): Buffer {
    return scryptSync(secret, salt, 32);
  }
}
