/**
 * Jest global setup [E6]
 *
 * Creates the per-run fixture root and sweeps roots left by previous runs.
 *
 * The sweep matters because a hard crash, a killed CI job, or a `--bail` exit can
 * skip global teardown. Without it, leaked directories accumulate indefinitely —
 * the survey that motivated this found 860 of them.
 *
 * Stale roots are removed by age rather than unconditionally, so a concurrent
 * jest run (a watch process, or a second lane on the same machine) is not
 * destroyed mid-flight.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const RUN_ROOT_PREFIX = 'clodo-test-run-';
const RUN_ROOT_ENV = 'CLODO_TEST_RUN_ROOT';

/** Roots older than this are assumed abandoned. */
const STALE_AFTER_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Fixture prefixes used by suites that predate the shared helper. Swept so the
 * cleanup guarantee applies before every call site has been migrated.
 */
const LEGACY_PREFIXES = [
  'clodo-test-', 'clodo-router-test-', 'clodo-cli-tests', 'clodo-base-gen-test-',
  'clodo-comparison-', 'clodo-packagejson-test-', 'clodo-filewriter-test-',
  'clodo-template-test-', 'prog-create-', 'prog-e2e-', 'prog-parity-',
  'prog-integration-', 'deploy-domain-test-', 'deploy-orchestrator-test-',
  'deploy-test-', 'real-assess-e2e-test-', 'config-schema-e2e-',
  'real-create-e2e-test-', 'create-e2e-test-', 'real-deploy-e2e-test-',
  'real-diagnose-e2e-test-', 'real-init-config-e2e-test-', 'secrets-e2e-test-',
  'real-update-e2e-test-', 'validate-e2e-test-', 'init-validate-integration-test-',
  'manifest-test-', 'db-orchestrator-test-', 'multi-domain-test-', 'migrate-mw-',
  'svc-mw-', 'worker-gen-', 'mw-size-', 'worker-mw-', 'unified-config-test-',
  'secrets-test-', 'wrangler-test-'
];

/**
 * Remove a path, never throwing. Cleanup failure must not fail the run.
 * @param {string} target
 * @returns {boolean}
 */
function removeQuietly(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} tmp
 * @param {number} now
 * @returns {number} Count of directories removed
 */
function sweepStale(tmp, now) {
  let removed = 0;
  let entries;
  try {
    entries = fs.readdirSync(tmp, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const isRunRoot = entry.name.startsWith(RUN_ROOT_PREFIX);
    const isLegacy = LEGACY_PREFIXES.some((p) => entry.name.startsWith(p));
    if (!isRunRoot && !isLegacy) continue;

    const full = path.join(tmp, entry.name);
    try {
      // Age-based so a concurrent run is not destroyed mid-flight.
      if (now - fs.statSync(full).mtimeMs < STALE_AFTER_MS) continue;
    } catch {
      continue;
    }

    if (removeQuietly(full)) removed += 1;
  }

  return removed;
}

export default async function globalSetup() {
  const tmp = os.tmpdir();

  const removed = sweepStale(tmp, Date.now());
  if (removed > 0) {
    console.log(`[clodo-tests] swept ${removed} stale fixture director${removed === 1 ? 'y' : 'ies'}`);
  }

  const runRoot = fs.mkdtempSync(path.join(tmp, RUN_ROOT_PREFIX));
  process.env[RUN_ROOT_ENV] = runRoot;

  // globalTeardown runs in a different context; stash the path so it can find
  // the root even if the environment does not survive.
  globalThis.__CLODO_TEST_RUN_ROOT__ = runRoot;
}
