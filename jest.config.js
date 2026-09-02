export default {
  preset: null,
  testEnvironment: 'node',
  testRunner: 'jest-circus/runner',
  maxWorkers: 1,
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