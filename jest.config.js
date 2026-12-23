export default {
  preset: null,
  testEnvironment: 'node',
  testRunner: 'jest-circus/runner',
  // Test files must not share a worker process.
  //
  // Seven suites call jest.unstable_mockModule on 'fs' or 'fs/promises'. Those
  // registrations live in the worker's ESM mock registry and Jest 29 has no API
  // to undo them -- there is unstable_mockModule and no unstable_unmockModule,
  // and resetModules() clears the module registry, not the mock registry. With
  // one worker, the first mocking suite to run poisons every file after it.
  //
  // On Linux five of the seven ran before the generator suites, so
  // BaseGenerator got a mocked fs.mkdir (no-op, resolves), a mocked fs.access
  // (resolves, so the directory "exists") and a mocked fs.writeFile that
  // rejects with ENOENT. Generation reported success having written nothing and
  // the failure surfaced layers away as a missing package.json. Printing the
  // function identities on CI -- fs.writeFile=MOCK fs.mkdir=MOCK -- is what
  // settled it. Nothing here is platform-specific: the only variable is the
  // order jest enumerates files in, and deleting two unrelated test files was
  // enough to flip a Windows run into the same state. The three suites carrying
  // "flaky on cross-platform filesystem timing" notes were suffering from this.
  //
  // This was 1 because suites leaked process.env into each other. jest.setup.js
  // snapshots and restores the environment after every test now [W2], and
  // fixtures come from mkdtemp under a per-run root [E6], so neither reason
  // survives. Kept low rather than unbounded because several e2e suites spawn
  // the CLI.
  maxWorkers: 1,

  // Run the suites that mock core modules last. See the sequencer for why.
  testSequencer: '<rootDir>/test/helpers/mockLastSequencer.cjs',
  globals: {
    'ts-jest': {
      useESM: true,
    },
    // Ensure babel-jest transforms files as ESM for top-level await support
    'babel-jest': {
      useESM: true
    }
  },
  moduleNameMapper: {
    // Map package imports to source files during testing
    '^@tamyla/clodo-framework/utils$': '<rootDir>/src/utils/index.js',
    // Map re-export wrapper imports to their actual implementations during testing
    '^../lib/shared/utils/file-manager.js$': '<rootDir>/lib/shared/utils/file-manager.js',
    '^../lib/shared/utils/formatters.js$': '<rootDir>/lib/shared/utils/formatters.js',
    '^../lib/shared/logging/Logger.js$': '<rootDir>/lib/shared/logging/Logger.js',
    '^../../lib/shared/cloudflare/ops.js$': '<rootDir>/lib/shared/cloudflare/ops.js',
    '^../../../shared/utils/ErrorHandler.js$': '<rootDir>/lib/shared/utils/ErrorHandler.js',
    // Mock framework-config to avoid import.meta issues in lib/ paths
    '^../../../lib/shared/utils/framework-config.js$': '<rootDir>/test/mocks/framework-config.js',
    // Removed .js extension stripping for ES modules
  },
  transform: {
    '^.+\\.(js|mjs)$': ['babel-jest', { presets: ['@babel/preset-env'] }]
  },
  transformIgnorePatterns: [
    'node_modules/(?!(@babel|@jest|uuid|chalk)/)'
  ],
  // Fixture lifecycle [E6]: globalSetup creates one per-run temp root and sweeps
  // stale roots from crashed runs; globalTeardown removes the root wholesale, so a
  // test that forgets to clean up (or crashes first) cannot leave residue.
  globalSetup: '<rootDir>/test/helpers/globalSetup.js',
  globalTeardown: '<rootDir>/test/helpers/globalTeardown.js',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleDirectories: ['node_modules', '<rootDir>', '<rootDir>/lib'],
  forceExit: true,
  collectCoverageFrom: [
    'src/**/*.{js,ts}',
    '!src/**/*.d.ts',
  ],
  testPathIgnorePatterns: [
    '/node_modules/',
    '/dist/',
    '/test-output/',
    '/coverage/',
    '/backups/',
    '/i-docs/',
    '/generated/',
    '/clodo-dev-site/',
    // Generated fixture services and scratch dirs carry their own test suites with
    // dependencies this repo does not install (jsdom, @playwright/test, axe-core) and
    // aliases it cannot resolve (@/core/*). Collecting them produces failures that say
    // nothing about framework health. See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [E1]
    '/.tmp/',
    '<rootDir>/tmp/',
    '<rootDir>/test-service/',
    '<rootDir>/test-api-service/',
    '<rootDir>/test-integration-service/'
  ],
  testMatch: [
    '**/__tests__/**/*.[jt]s?(x)',
    '**/?(*.)+(spec|test).[jt]s?(x)'
  ],
  moduleFileExtensions: ['js', 'mjs', 'json'],
  testEnvironmentOptions: {
    customExportConditions: ['node']
  }
};