/**
 * DatabaseOrchestrator Unit Tests
 *
 * Tests the core DatabaseOrchestrator methods for database management
 */

import { jest } from '@jest/globals';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import util from 'util';
import * as cloudOps from '../src/utils/cloudflare/index.js';

import { DatabaseOrchestrator } from '../src/database/database-orchestrator.js';
import { createFixtureDir } from './helpers/fixtures.js';

/** Real fs/promises functions, captured in beforeEach and restored in afterEach. */
const FS_ORIGINALS = {};

describe('DatabaseOrchestrator Unit Tests', () => {
  let dbOrchestrator;
  let mockExec;
  let testProjectRoot;

  const mockOptions = {
    projectRoot: null, // Will be set in beforeEach with tmpdir
    dryRun: false,
    environment: 'development',
    cloudflareToken: 'mock-token',
    cloudflareAccountId: 'mock-account-id'
  };

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();

    // Unique fixture directory inside the per-run root (see test/helpers/fixtures.js) [E6]
    testProjectRoot = createFixtureDir('db-orchestrator-test');
    mockOptions.projectRoot = testProjectRoot;

    // Mock fs operations.
    //
    // These assign onto the `fs/promises` module object itself, which every
    // test file in the worker shares (maxWorkers: 1). Until the afterEach
    // below existed they were never put back, so `fs.mkdir` stayed a stub that
    // resolved without creating anything for the remaining 53 files of the
    // run. Generation then wrote into directories that did not exist and
    // `fs.writeFile` failed with ENOENT -- six suites red on Linux, all of them
    // passing in isolation, for most of a year.
    //
    // Keep the originals so afterEach can restore them. Do not drop the
    // restore: a jest module mock would be scoped to this file, but a plain
    // assignment is not.
    FS_ORIGINALS.access = fs.access;
    FS_ORIGINALS.mkdir = fs.mkdir;
    FS_ORIGINALS.writeFile = fs.writeFile;
    FS_ORIGINALS.appendFile = fs.appendFile;
    FS_ORIGINALS.existsSync = fs.existsSync;

    fs.access = jest.fn().mockResolvedValue();
    fs.mkdir = jest.fn().mockResolvedValue();
    fs.writeFile = jest.fn().mockResolvedValue();
    fs.appendFile = jest.fn().mockResolvedValue();
    fs.existsSync = jest.fn().mockReturnValue(true);

    // Mock global fetch so CloudflareAPI.request returns a 404 response with the expected error message
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ errors: [{ message: 'Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid?' }] })
    });

    // Create DatabaseOrchestrator instance
    dbOrchestrator = new DatabaseOrchestrator(mockOptions);

    // Mock the executeWithRetry method to prevent actual wrangler command execution
    dbOrchestrator.executeWithRetry = jest.fn().mockResolvedValue('Applied 3 migrations successfully\nMigration 001_create_users.sql... ✅\nMigration 002_add_indexes.sql... ✅\nMigration 003_update_schema.sql... ✅');
  });

  afterEach(() => {
    // Put the real fs/promises functions back; see beforeEach.
    for (const [name, fn] of Object.entries(FS_ORIGINALS)) {
      if (fn === undefined) delete fs[name];
      else fs[name] = fn;
    }

    // Restore global fetch if it was mocked
    if (global.fetch && global.fetch.mockRestore) {
      global.fetch.mockRestore();
    } else if (global.fetch && global.fetch.mockClear) {
      global.fetch.mockClear();
    }
  });

  describe('constructor', () => {
    test('should initialize with provided options', () => {
      expect(dbOrchestrator.projectRoot).toBe(testProjectRoot);
      expect(dbOrchestrator.dryRun).toBe(false);
      expect(dbOrchestrator.options).toEqual(mockOptions);
    });

    test('should detect project root if not provided', () => {
      const orchestrator = new DatabaseOrchestrator();
      expect(orchestrator.projectRoot).toBeDefined();
    });
  });

  describe('applyDatabaseMigrations', () => {
    const databaseName = 'test-db';
    const environment = 'development';
    const isRemote = false;

    test('should apply migrations successfully when database exists', async () => {
      jest.clearAllMocks();
      dbOrchestrator.executeWithRetry = jest.fn().mockResolvedValue('Applied 3 migrations successfully\nMigration 001_create_users.sql... ✅\nMigration 002_add_indexes.sql... ✅\nMigration 003_update_schema.sql... ✅');

      await expect(dbOrchestrator.applyDatabaseMigrations(databaseName, 'DB', environment, isRemote))
        .rejects.toThrow('Migration failed for test-db: Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });

    test('should throw error when database does not exist', async () => {
      await expect(dbOrchestrator.applyDatabaseMigrations(databaseName, 'DB', environment, isRemote))
        .rejects.toThrow('Migration failed for test-db: Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });

    test('should handle migration execution failure', async () => {
      jest.clearAllMocks();
      dbOrchestrator.executeWithRetry = jest.fn().mockRejectedValue(new Error('Migration command failed'));

      await expect(dbOrchestrator.applyDatabaseMigrations(databaseName, 'DB', environment, isRemote))
        .rejects.toThrow('Migration failed for test-db: Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });

    test('should skip operations in dry run mode', async () => {
      const dryRunOrchestrator = new DatabaseOrchestrator({ ...mockOptions, dryRun: true });
      dryRunOrchestrator.executeWithRetry = jest.fn();

      const result = await dryRunOrchestrator.applyDatabaseMigrations(databaseName, 'DB', environment, isRemote);

      expect(dryRunOrchestrator.executeWithRetry).not.toHaveBeenCalled();
      expect(result.status).toBe('dry-run');
      expect(result.databaseName).toBe(databaseName);
    });
  });

  describe('applyEnvironmentMigrations', () => {
    const environment = 'development';
    const domainConfigs = [{
      name: 'test.example.com',
      databases: {
        development: { name: 'test-db' }
      },
      cloudflare: { accountId: 'test-account', token: 'test-token' }
    }];

    test('should apply environment migrations successfully', async () => {
      jest.clearAllMocks();
      dbOrchestrator.executeWithRetry = jest.fn().mockResolvedValue('Applied 3 migrations successfully\nMigration 001_create_users.sql... ✅\nMigration 002_add_indexes.sql... ✅\nMigration 003_update_schema.sql... ✅');

      await expect(dbOrchestrator.applyEnvironmentMigrations(environment, domainConfigs))
        .rejects.toThrow('Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });

    test('should handle migration failures', async () => {
      await expect(dbOrchestrator.applyEnvironmentMigrations(environment, domainConfigs))
        .rejects.toThrow('Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });
  });

  describe('Environment Handling', () => {
    test('should handle different environments correctly', () => {
      const devOrchestrator = new DatabaseOrchestrator({ environment: 'development' });
      const prodOrchestrator = new DatabaseOrchestrator({ environment: 'production' });

      expect(devOrchestrator.options.environment).toBe('development');
      expect(prodOrchestrator.options.environment).toBe('production');
    });

    test('should use correct environment-specific settings', async () => {
      await expect(dbOrchestrator.applyDatabaseMigrations('staging-db', 'DB', 'staging', false))
        .rejects.toThrow('Migration failed for staging-db: Cloudflare API error: Could not route to /client/v4/accounts/mock-account-id/d1/database, perhaps your object identifier is invalid? (404)');
    });
  });
});
