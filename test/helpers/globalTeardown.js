/**
 * Jest global teardown [E6]
 *
 * Removes the per-run fixture root wholesale.
 *
 * This is the cleanup *guarantee*. Individual `afterEach` hooks are best-effort:
 * they swallow errors, and they do not run at all when a test crashes the worker
 * or the run is interrupted. Because every fixture lives under one root, removing
 * that root collects everything regardless.
 *
 * Set CLODO_KEEP_TEST_FIXTURES=1 to retain fixtures for debugging.
 */

import fs from 'fs';

const RUN_ROOT_ENV = 'CLODO_TEST_RUN_ROOT';

export default async function globalTeardown() {
  const runRoot = process.env[RUN_ROOT_ENV] || globalThis.__CLODO_TEST_RUN_ROOT__;
  if (!runRoot) return;

  if (process.env.CLODO_KEEP_TEST_FIXTURES === '1') {
    console.log(`[clodo-tests] fixtures kept at ${runRoot}`);
    return;
  }

  try {
    // maxRetries covers Windows, where a file handle released moments earlier can
    // still block removal briefly.
    fs.rmSync(runRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (error) {
    // Never fail a passing run over cleanup. globalSetup's age-based sweep will
    // collect it on a later run.
    console.warn(`[clodo-tests] could not remove ${runRoot}: ${error.message}`);
  }
}
