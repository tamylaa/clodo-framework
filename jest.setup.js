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

/**
 * Discard module mocks between test files.
 *
 * `jest.unstable_mockModule` registrations are recorded in the worker's ESM
 * module registry, and with `maxWorkers: 1` every test file shares one worker.
 * Seven suites mock `fs` or `fs/promises` and none of them restore, so once any
 * of them had run, every later file in the same worker imported the mock.
 *
 * The damage was invisible on Windows and total on Linux, because the only
 * thing that decides whether a mocking suite runs before or after its victims
 * is the order jest happens to enumerate files in. On Linux five of the seven
 * run before the generator suites: `BaseGenerator` then called a mocked
 * `fs.mkdir` (a no-op that resolves), a mocked `fs.access` (resolves, so the
 * directory "exists"), and a mocked `fs.writeFile` that rejects with ENOENT.
 * Generation reported success having written nothing, and the failure surfaced
 * layers away as a missing package.json. Deleting two unrelated test files was
 * enough to flip one Windows run into the same state.
 *
 * resetModules() drops the registry so the next file re-imports the real
 * modules. It is a blunt instrument; the precise fix is for each mocking suite
 * to restore what it replaced, which is worth doing and is not this change.
 */
afterEach(async () => {
  // `jest` is not injected as a global under --experimental-vm-modules, so it
  // has to be imported where it is used.
  const { jest } = await import('@jest/globals');
  jest.resetModules();
});

// Minimal common test setup (keep quiet)
