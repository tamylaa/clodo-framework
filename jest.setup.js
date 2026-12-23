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
 * Filesystem isolation between test files.
 *
 * The same reasoning as the environment snapshot above, for the same reason:
 * `maxWorkers: 1` means every test file shares one process, and the
 * `fs/promises` module object is shared with it.
 *
 * `test/database-orchestrator-unit.test.js` assigned stubs straight onto that
 * object — `fs.mkdir = jest.fn().mockResolvedValue()` and four siblings — and
 * restored none of them. A jest module mock would have been scoped to that
 * file; a plain assignment is not. For the remaining 53 files of the run
 * `fs.mkdir` resolved without creating anything, so generation wrote into
 * directories that did not exist and `fs.writeFile` failed with ENOENT. Six
 * suites were red on Linux and every one of them passed in isolation.
 *
 * That file now restores what it patches. This is the net: it cannot be
 * defeated by a plain assignment, because it compares function identity rather
 * than looking for mock calls in the source. It warns rather than failing, so
 * it reports the offender without turning one mistake into a second failure.
 */
let FS_SNAPSHOT = null;

beforeEach(async () => {
  if (FS_SNAPSHOT) return;
  try {
    const mod = await import('fs');
    const promises = mod.promises || (mod.default && mod.default.promises);
    if (!promises) return;
    FS_SNAPSHOT = { target: promises, methods: {} };
    for (const name of Object.keys(promises)) {
      if (typeof promises[name] === 'function') FS_SNAPSHOT.methods[name] = promises[name];
    }
  } catch {
    FS_SNAPSHOT = null;
  }
});

afterEach(() => {
  if (!FS_SNAPSHOT) return;
  const { target, methods } = FS_SNAPSHOT;
  const restored = [];
  for (const [name, fn] of Object.entries(methods)) {
    if (target[name] !== fn) {
      restored.push(name);
      target[name] = fn;
    }
  }
  if (restored.length > 0) {
    console.warn(
      `[clodo-tests] restored fs/promises method(s) a test replaced and did not put ` +
      `back: ${restored.join(', ')}. Assigning onto the module object leaks into ` +
      `every later test file; capture the original and restore it, or inject the ` +
      `dependency instead.`
    );
  }
});

// Minimal common test setup (keep quiet)
