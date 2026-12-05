import { promises as fs } from 'fs';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureCliBuilt, terminateActiveCliChildren } from './test/helpers/run-cli.js';

// Ensure the CLI bundle exists and matches src/ before tests execute
export async function setup() {
  execFileSync(process.execPath, [fileURLToPath(new URL('./test/helpers/skill-release.mjs', import.meta.url)), path.join(process.env.OPENSPEC_TEST_HOME!, 'release')]);
  // A binary under test does not come from dist/, so there is nothing to rebuild.
  await ensureCliBuilt({ rebuildIfStale: !process.env.OPENSPEC_TEST_BINARY });
}

export async function teardown() {
  terminateActiveCliChildren();
  const testHome = process.env.OPENSPEC_TEST_HOME;
  if (testHome && path.basename(testHome).startsWith('openspec-test-home-')) {
    await fs.rm(testHome, { recursive: true, force: true });
  }
}
