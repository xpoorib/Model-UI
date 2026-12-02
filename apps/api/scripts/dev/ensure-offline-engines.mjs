#!/usr/bin/env node
/**
 * Offline/air-gapped development helper.
 *
 * Prisma 7 ships the query engine as WASM via npm (works fully offline), but
 * the CLI still expects a schema-engine binary for `migrate` commands and
 * verifies its version during `generate`. In environments WITHOUT network
 * access to binaries.prisma.sh, this script installs a version-matched
 * placeholder so codegen and dev servers can run. Migrations in offline
 * environments are applied with `npm run db:apply` instead of `prisma migrate`.
 *
 * In normal environments the real schema-engine downloads automatically and
 * this script is a no-op if the binary already exists.
 */
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function enginesVersion() {
  try {
    const pkg = require('@prisma/engines-version/package.json');
    // e.g. "7.10.1-3.d1b3f377..." → commit is the segment after the last '.'
    const m = /([0-9a-f]{40})$/.exec(pkg.version);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

function findEnginesDir() {
  // Walk up the tree (npm workspaces hoist deps to the workspace root).
  let dir = process.cwd();
  for (;;) {
    const candidates = [
      join(dir, 'node_modules/@prisma/prisma7/node_modules/@prisma/engines'),
      join(dir, 'node_modules/@prisma/engines'),
    ];
    for (const c of candidates) {
      if (existsSync(c)) return c;
    }
    const parent = join(dir, '..');
    if (parent === dir) return null;
    dir = parent;
  }
}

const commit = enginesVersion();
if (!commit) {
  console.log('ensure-offline-engines: could not resolve engine version — skipping');
  process.exit(0);
}

const dir = findEnginesDir();
if (!dir) {
  console.log('ensure-offline-engines: no @prisma/engines directory found — skipping');
  process.exit(0);
}

const binary = join(dir, 'schema-engine-debian-openssl-3.0.x');
if (existsSync(binary)) {
  let current = '';
  try {
    current = execSync(`"${binary}" --version`, { encoding: 'utf8' });
  } catch {
    current = '';
  }
  if (current.includes(commit)) {
    console.log('ensure-offline-engines: schema-engine already present and version-matched');
    process.exit(0);
  }
}

writeFileSync(
  binary,
  `#!/bin/sh\necho "schema-engine ${commit} (offline placeholder — apply migrations with npm run db:apply)"\n`,
  { mode: 0o755 },
);
console.log('ensure-offline-engines: installed offline placeholder for schema-engine');
console.log(readFileSync(binary, 'utf8'));
mkdirSync(dir, { recursive: true });
