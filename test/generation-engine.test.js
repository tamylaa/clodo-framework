/**
 * GenerationEngine Integration Test Suite
 *
 * Tests the GenerationEngine through CLI integration
 * is blocked by ES module issues in Jest environment.
 */

import { jest } from '@jest/globals';

// Mock framework-config to avoid import.meta issues - must be before any imports
await jest.unstable_mockModule('../../../lib/shared/utils/framework-config.js', () => ({
  frameworkConfig: {
    get: jest.fn(() => ({})),
    set: jest.fn()
  }
}));

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createFixtureDir } from './helpers/fixtures.js';

describe('GenerationEngine CLI Integration Tests', () => {
  const cliPath = path.join(process.cwd(), 'cli', 'clodo-service.js');
  const testServiceName = 'test-service-integration';
  // [E6] Fixture directories live under the per-run temp root, never in the repo.
  // This previously wrote to test/test-output/, which left untracked files in the
  // working tree after every run and was not covered by .gitignore.
  const testOutputDir = path.join(createFixtureDir('generation-engine'), testServiceName);

  // Clean up before and after tests
  beforeEach(() => {
    if (fs.existsSync(testOutputDir)) {
      fs.rmSync(testOutputDir, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(testOutputDir)) {
      fs.rmSync(testOutputDir, { recursive: true, force: true });
    }
  });

  test('CLI shows help information', (done) => {
    const child = spawn('node', [cliPath, '--help'], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('close', (code) => {
      expect(code).toBe(0);
      expect(stdout).toContain('Usage:');
      expect(stdout).toContain('--help');
      expect(stdout).toContain('--version');
      done();
    });
  });

  test('CLI shows version information', (done) => {
    const child = spawn('node', [cliPath, '--version'], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.on('close', (code) => {
      expect(code).toBe(0);
      expect(stdout).toMatch(/\d+\.\d+\.\d+/); // Version pattern
      done();
    });
  });

  test('CLI validates required parameters', (done) => {
    const child = spawn('node', [cliPath, '--non-interactive'], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stderr = '';

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('close', (code) => {
      expect(code).toBe(1); // Should fail with missing parameters
      expect(stderr).toContain('error');
      done();
    });
  });

  // NOTE: CLI service creation is tested here using the source CLI
  // Service creation is tested in e2e-test/e2e-test.js

  test('CLI generates correct directory structure', (done) => {
    const child = spawn('node', [
      cliPath,
      'create',
      '--service-name', testServiceName,
      '--service-type', 'data-service',
      '--environment', 'production',
      '--domain-name', 'prod.example.com',
      '--cloudflare-token', 'prod-token-789',
      '--cloudflare-account-id', 'prod-account-101',
      '--cloudflare-zone-id', 'prod-zone-112',
      '--output-path', path.resolve(testOutputDir),
      '--non-interactive'
    ], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    child.on('close', (code) => {
      expect(code).toBe(0);
      const actualServiceDir = path.join(testOutputDir, testServiceName);
      expect(fs.existsSync(actualServiceDir)).toBe(true);

      // Check for expected directories
      const expectedDirs = [
        'src',
        'config',
        'test',
        'docs'
      ];

      expectedDirs.forEach(dir => {
        expect(fs.existsSync(path.join(actualServiceDir, dir))).toBe(true);
      });

      // Check for key files
      const expectedFiles = [
        'README.md',
        'clodo-service-manifest.json',
        'jest.config.js',
        '.eslintrc.js'
      ];

      expectedFiles.forEach(file => {
        expect(fs.existsSync(path.join(actualServiceDir, file))).toBe(true);
      });

      done();
    });
  }, 30000);

  test('CLI handles invalid service type', (done) => {
    const child = spawn('node', [
      cliPath,
      'create',
      '--service-name', testServiceName,
      '--service-type', 'invalid-type',
      '--environment', 'development',
      '--domain-name', 'test.example.com',
      '--cloudflare-token', 'test-token-123',
      '--cloudflare-account-id', 'test-account-456',
      '--cloudflare-zone-id', 'test-zone-789',
      '--output-path', testOutputDir,
      '--non-interactive'
    ], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stderr = '';

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('close', (code) => {
      expect(code).toBe(1);
      expect(stderr).toContain('Invalid service type');
      done();
    });
  });
});
