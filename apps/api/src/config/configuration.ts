import { parseEncryptionKeys, type Env, type ParsedEncryptionKey } from './env';

export type { ParsedEncryptionKey };

export interface AppConfig {
  env: Env;
  isProd: boolean;
  webOrigins: string[];
  accessTtlSeconds: number;
  refreshTtlMs: number;
  encryptionKeys: ParsedEncryptionKey[];
  currentEncryptionKey: ParsedEncryptionKey;
}

/** Simple duration string ("15m", "1h", "2d") → seconds. */
export function parseDurationToSeconds(d: string): number {
  const m = /^(\d+)([smhd])$/.exec(d);
  if (!m) return 900;
  const n = Number(m[1]);
  switch (m[2]) {
    case 's':
      return n;
    case 'm':
      return n * 60;
    case 'h':
      return n * 3600;
    case 'd':
      return n * 86400;
    default:
      return 900;
  }
}

export function buildConfig(env: Env): AppConfig {
  const encryptionKeys = parseEncryptionKeys(env.ENCRYPTION_KEYS);
  return {
    env,
    isProd: env.NODE_ENV === 'production',
    webOrigins: env.WEB_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    accessTtlSeconds: parseDurationToSeconds(env.ACCESS_TOKEN_TTL),
    refreshTtlMs: env.REFRESH_TOKEN_TTL_DAYS * 24 * 3600 * 1000,
    encryptionKeys,
    currentEncryptionKey: encryptionKeys[encryptionKeys.length - 1]!,
  };
}
