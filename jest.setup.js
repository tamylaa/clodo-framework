/**
 * Cross-environment Jest setup
 *
 * Provide a `global.import.meta.url` value for tests. Use `process.cwd()` as a
 * safe fallback so this file can be loaded both as CommonJS and ESM without
 * referencing `require` or `import.meta` directly (avoids parse-time errors).
 */

const cwd = process.cwd();
Object.defineProperty(global, 'import', {
  value: {
    meta: {
      url: `file://${cwd}/`
    }
  },
  writable: false
});

// Clean up environment variables that can cause test pollution
// Be aggressive about this since tests can pollute each other
const cleanupEnvironmentVariables = () => {
  delete process.env.CLODO_ENABLE_PERSISTENCE;
  process.env.CLODO_ENABLE_PERSISTENCE = undefined;
};

// Clean up immediately
cleanupEnvironmentVariables();

/**
 * Environment isolation between test files.
 *
 * `maxWorkers: 1` means every test file shares one process, so a suite that
 * mutates `process.env` and does not restore it changes the environment for
 * every file that runs after it. This was not hypothetical:
 * `test/deployment/wrangler-deployer.test.js` deletes `NODE_ENV` in both
 * `beforeEach` and `afterEach` and never restores it. Because
 * `isProductionContext()` in src/errors/stubGuard.js treats an absent
 * `NODE_ENV` as production (it fails safe), every subsequent file ran in a
 * different context than it would alone — the signature of an order-dependent
 * failure that passes in isolation.
 *
 * Snapshotting the whole environment and restoring it after each test removes
 * the entire class, rather than chasing one variable at a time.
 */
const ENV_SNAPSHOT = { ...process.env };

// Jest sets NODE_ENV=test at startup when it is unset. Pin it so a suite that
// deletes it cannot silently flip later suites into a production code path.
if (!process.env.NODE_ENV) process.env.NODE_ENV = 'test';
ENV_SNAPSHOT.NODE_ENV = process.env.NODE_ENV;

afterEach(() => {
  // Drop anything a test added.
  for (const key of Object.keys(process.env)) {
    if (!(key in ENV_SNAPSHOT)) delete process.env[key];
  }
  // Restore anything a test changed or deleted.
  for (const [key, value] of Object.entries(ENV_SNAPSHOT)) {
    if (process.env[key] !== value) process.env[key] = value;
  }
});

// Minimal common test setup (keep quiet)
