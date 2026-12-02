/**
 * Vitest global setup for integration tests.
 *
 * Boots an embedded PostgreSQL (npm-distributed binaries — no network needed),
 * applies the committed SQL migrations, and injects test environment
 * configuration before the Nest testing module is created.
 */
import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const TEST_DB_DIR = join(process.cwd(), '.test-data', 'int-pg');
export const TEST_DB_PORT = 55433;
export const TEST_DB_URL = `postgresql://test:test@127.0.0.1:${TEST_DB_PORT}/modelui_test`;

interface EmbeddedPg {
  initialise: () => Promise<void>;
  start: () => Promise<void>;
  createDatabase: (name: string) => Promise<void>;
  stop: () => Promise<void>;
}

let pgInstance: EmbeddedPg | null = null;

export async function setup(): Promise<void> {
  rmSync(TEST_DB_DIR, { recursive: true, force: true });
  mkdirSync(TEST_DB_DIR, { recursive: true });

  const mod = (await import('embedded-postgres')) as unknown as {
    default: new (opts: Record<string, unknown>) => EmbeddedPg;
  };
  pgInstance = new mod.default({
    databaseDir: TEST_DB_DIR,
    user: 'test',
    password: 'test',
    port: TEST_DB_PORT,
    persistent: false,
  });
  await pgInstance.initialise();
  await pgInstance.start();
  await pgInstance.createDatabase('modelui_test');

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = TEST_DB_URL;
  process.env.JWT_ACCESS_SECRET =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.JWT_REFRESH_SECRET =
    'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
  process.env.ENCRYPTION_KEYS =
    'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.DEV_EXPOSE_RESET_TOKENS = 'true';
  process.env.FILE_STORAGE_DRIVER = 'local';
  process.env.FILE_STORAGE_LOCAL_DIR = join(process.cwd(), '.test-data', 'uploads');

  // Apply migrations offline (no Prisma schema-engine binary needed).
  execSync('npx tsx scripts/db-apply.ts', {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  });
}

export async function teardown(): Promise<void> {
  if (pgInstance) {
    try {
      await pgInstance.stop();
    } catch {
      // ignore
    }
    rmSync(TEST_DB_DIR, { recursive: true, force: true });
  }
}
