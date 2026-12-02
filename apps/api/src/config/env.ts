import { z } from 'zod';

/**
 * Central, validated environment configuration.
 * Fails fast at boot if required secrets are missing or malformed.
 */
const hex32 = (label: string) =>
  z
    .string()
    .min(32)
    .refine((v) => /^[0-9a-f]+$/i.test(v), {
      message: `${label} must be a hex string (>= 32 chars). Generate one with: openssl rand -hex 32`,
    });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),

  REDIS_URL: z.string().optional(),

  JWT_ACCESS_SECRET: hex32('JWT_ACCESS_SECRET'),
  JWT_REFRESH_SECRET: hex32('JWT_REFRESH_SECRET'),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  /** `v1:<64 hex chars>` — current key first; older `vN:` keys kept for rotation. */
  ENCRYPTION_KEYS: z
    .string()
    .min(1)
    .refine(
      (v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .every((s) => /^v\d+:[0-9a-f]{64}$/i.test(s)),
      {
        message:
          'ENCRYPTION_KEYS must be comma-separated "vN:<64 hex chars>" entries. Generate: openssl rand -hex 32',
      },
    ),

  DEV_EXPOSE_RESET_TOKENS: z
    .string()
    .default('false')
    .transform((v) => v === 'true' || v === '1'),

  FILE_STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  FILE_STORAGE_LOCAL_DIR: z.string().default('./data/uploads'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .string()
    .default('true')
    .transform((v) => v === 'true' || v === '1'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  ENABLE_OPENAPI_DOCS: z
    .string()
    .default('true')
    .transform((v) => v === 'true' || v === '1'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function loadEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export interface ParsedEncryptionKey {
  version: number;
  key: Buffer;
}

export function parseEncryptionKeys(raw: string): ParsedEncryptionKey[] {
  const keys = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [v, key] = s.split(':');
      return { version: Number(v!.slice(1)), key: Buffer.from(key!, 'hex') };
    });
  if (keys.length === 0) throw new Error('ENCRYPTION_KEYS must contain at least one key');
  // Validate ascending & unique versions
  const versions = keys.map((k) => k.version);
  if (new Set(versions).size !== versions.length) {
    throw new Error('ENCRYPTION_KEYS contains duplicate key versions');
  }
  return keys.sort((a, b) => a.version - b.version);
}
