/**
 * Offline migration applier.
 *
 * Applies SQL migrations from prisma/migrations in order, tracking state in
 * `_modelui_migrations`. Used by:
 *   - air-gapped/offline environments (where the Prisma schema-engine binary
 *     cannot download), and
 *   - the integration test harness (embedded Postgres).
 * In networked environments `npm run db:deploy` (prisma migrate deploy) is
 * equivalent and canonical.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';

const MIGRATIONS_DIR = join(process.cwd(), 'prisma', 'migrations');

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('db-apply: DATABASE_URL is not set');
    process.exit(1);
  }
  const client = new Client({ connectionString });
  await client.connect();

  await client.query(`
    CREATE TABLE IF NOT EXISTS "_modelui_migrations" (
      "id" TEXT PRIMARY KEY,
      "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const { rows } = await client.query<{ id: string }>(
    'SELECT "id" FROM "_modelui_migrations"',
  );
  const applied = new Set(rows.map((r) => r.id));

  const dirs = (await readdir(MIGRATIONS_DIR, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  let newCount = 0;
  for (const name of dirs) {
    if (applied.has(name)) continue;
    const sqlPath = join(MIGRATIONS_DIR, name, 'migration.sql');
    const sql = await readFile(sqlPath, 'utf8');
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO "_modelui_migrations" ("id") VALUES ($1)', [name]);
      await client.query('COMMIT');
      newCount++;
      console.log(`db-apply: applied ${name}`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`db-apply: FAILED ${name}:`, err instanceof Error ? err.message : err);
      process.exitCode = 1;
      break;
    }
  }

  if (newCount === 0) console.log('db-apply: database is up to date');
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
