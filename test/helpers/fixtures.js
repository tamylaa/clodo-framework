/**
 * Deterministic test fixture directories [E6]
 *
 * Two defects motivated this helper:
 *
 * 1. **Collisions.** Roughly twenty call sites built their fixture path as
 *    `join(tmpdir(), 'name-' + Date.now())`. `Date.now()` has millisecond
 *    resolution, so two `beforeEach` hooks running in the same millisecond
 *    produced the *same* directory. The first test's `afterEach` then deleted
 *    the directory out from under the second, which failed intermittently with
 *    missing files. Several distinct suites also shared a single prefix
 *    (`clodo-test-`), so the collision was not even confined to one file.
 *
 * 2. **Leakage.** Cleanup ran in `afterEach` blocks that swallowed errors. On
 *    Windows a locked file makes `rm` throw, the error was discarded, and the
 *    directory stayed forever. A survey found 860 leaked fixture directories in
 *    the OS temp folder.
 *
 * The fix is structural rather than a bigger random suffix:
 *
 * - `mkdtempSync` asks the OS for an atomically-unique directory. Two callers in
 *   the same millisecond cannot collide, by construction.
 * - Everything lives under one per-run root, which `globalTeardown` removes
 *   wholesale. A test that forgets to clean up, or crashes before it can, leaves
 *   nothing behind.
 * - `globalSetup` sweeps roots from previous runs, so a hard crash (or a killed
 *   CI job) self-heals on the next run.
 *
 * Usage:
 *
 *   import { createFixtureDir } from '../helpers/fixtures.js';
 *
 *   let testDir;
 *   beforeEach(() => { testDir = createFixtureDir('deploy-orchestrator'); });
 *   // No afterEach needed — global teardown removes the run root.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [E6].
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Prefix for every per-run root. globalSetup/globalTeardown match on this, so it
 * must stay in sync with test/helpers/globalTeardown.js.
 */
export const RUN_ROOT_PREFIX = 'clodo-test-run-';

/**
 * Environment variable carrying the run root between globalSetup, the worker
 * processes and globalTeardown. Jest workers are separate processes, so a module
 * variable would not be shared.
 */
export const RUN_ROOT_ENV = 'CLODO_TEST_RUN_ROOT';

/**
 * Resolve the per-run root, creating it if this process has not seen one.
 *
 * Normally globalSetup has already created it and exported the path. The
 * fallback exists so a single test file run directly (without global setup)
 * still gets an isolated, sweepable directory rather than writing to a shared
 * location.
 *
 * @returns {string} Absolute path to the run root
 */
export function getRunRoot() {
  const fromEnv = process.env[RUN_ROOT_ENV];
  if (fromEnv) {
    // A worker may start before the directory is visible on a slow filesystem.
    if (!fs.existsSync(fromEnv)) fs.mkdirSync(fromEnv, { recursive: true });
    return fromEnv;
  }

  const created = fs.mkdtempSync(path.join(os.tmpdir(), RUN_ROOT_PREFIX));
  process.env[RUN_ROOT_ENV] = created;
  return created;
}

/**
 * Create a unique fixture directory for the current test.
 *
 * Uniqueness comes from `mkdtempSync`, which is atomic at the OS level — unlike
 * a timestamp or a `Math.random()` suffix, it cannot collide no matter how many
 * callers run in the same millisecond.
 *
 * @param {string} [label='fixture'] - Short name to aid debugging; sanitised
 * @returns {string} Absolute path to a new, empty directory
 */
export function createFixtureDir(label = 'fixture') {
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'fixture';
  return fs.mkdtempSync(path.join(getRunRoot(), `${safeLabel}-`));
}

/**
 * Remove a fixture directory early.
 *
 * Rarely needed — global teardown removes the whole run root — but useful for a
 * test that deliberately asserts on cleanup behaviour, or one generating enough
 * data to be worth reclaiming mid-run.
 *
 * Never throws: cleanup failure must not fail a passing test. The directory
 * remains inside the run root, so teardown still collects it.
 *
 * @param {string} dir
 * @returns {boolean} Whether the directory was removed
 */
export function removeFixtureDir(dir) {
  if (!dir) return false;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    return !fs.existsSync(dir);
  } catch {
    return false;
  }
}

/**
 * True when `candidate` lives inside the current run root.
 * Used by the guard test that enforces "no test writes outside a per-run temp dir".
 *
 * @param {string} candidate
 * @returns {boolean}
 */
export function isInsideRunRoot(candidate) {
  if (!candidate) return false;
  const root = path.resolve(getRunRoot());
  const target = path.resolve(candidate);
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export default { createFixtureDir, removeFixtureDir, getRunRoot, isInsideRunRoot, RUN_ROOT_PREFIX };
