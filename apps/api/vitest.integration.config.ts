import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Integration tests: run the real Nest app against an embedded PostgreSQL.
 * Requires DATABASE_URL to point at a fresh database; the harness applies
 * migrations automatically (see test/helpers/db.ts).
 */
export default defineConfig({
  test: {
    include: ['test/integration/**/*.test.ts'],
    environment: 'node',
    globalSetup: 'test/helpers/global-setup.ts',
    hookTimeout: 120_000,
    testTimeout: 60_000,
    fileParallelism: false,
    pool: 'forks',
    poolOptions: {
      forks: { singleFork: true },
    },
  },
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
        target: 'es2022',
      },
    }),
  ],
  define: {
    'import.meta.env.TEST': true,
  },
});
