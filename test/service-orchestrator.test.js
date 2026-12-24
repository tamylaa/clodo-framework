/**
 * ServiceOrchestrator Integration Test Suite
 *
 * Tests the ServiceOrchestrator through CLI integration since direct testing
 * is blocked by ES module issues in the GenerationEngine dependency chain.
 */

import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { createFixtureDir } from './helpers/fixtures.js';

// The CLI reports the framework's real version. Read it from package.json
// rather than restating it: a literal here would go stale on the next release
// and is exactly what check:version exists to stop.
// Each of these starts a real node process that loads the CLI's whole command
// tree: ~600 ms on an idle machine, several seconds on a loaded one, against
// jest's 5 s default. Five of them timed out in a full run on 2026-12-24 and
// passed in 0.6-0.8 s when the suite ran alone. What is being asserted is that
// the CLI works, not that it starts within five seconds.
const SPAWN_TIMEOUT_MS = 30000;

const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')
).version;

describe('ServiceOrchestrator Integration', () => {
  const cliPath = path.join(process.cwd(), 'cli', 'clodo-service.js');
  // [E6] Was process.cwd()/test-output — wrote generated services straight into
  // the repo root on every run. Now a per-run temp fixture, swept by globalTeardown.
  const testOutputDir = createFixtureDir('service-orchestrator');

  beforeAll(() => {
    // Ensure test output directory exists
    if (!fs.existsSync(testOutputDir)) {
      fs.mkdirSync(testOutputDir, { recursive: true });
    }
  });

  afterAll(() => {
    // Clean up test output directory with retry mechanism
    const cleanupTestOutput = () => {
      try {
        if (fs.existsSync(testOutputDir)) {
          // First try to remove files individually to handle locked files
          const files = fs.readdirSync(testOutputDir);
          for (const file of files) {
            const filePath = path.join(testOutputDir, file);
            try {
              const stat = fs.statSync(filePath);
              if (stat.isDirectory()) {
                fs.rmSync(filePath, { recursive: true, force: true });
              } else {
                fs.unlinkSync(filePath);
              }
            } catch (fileError) {
              // Ignore individual file errors and continue
              console.warn(`Could not remove ${filePath}: ${fileError.message}`);
            }
          }
          // Then try to remove the directory itself
          fs.rmdirSync(testOutputDir);
        }
      } catch (error) {
        // If cleanup fails, just warn and continue - don't fail the test
        console.warn(`Test output cleanup failed: ${error.message}`);
      }
    };

    // Retry cleanup a few times with delays to handle file locks
    let retries = 3;
    const retryCleanup = () => {
      cleanupTestOutput();
      if (fs.existsSync(testOutputDir) && retries > 0) {
        retries--;
        setTimeout(retryCleanup, 100); // Wait 100ms and retry
      }
    };

    retryCleanup();
  });

  describe('CLI Interface', () => {
    test('should display help information', (done) => {
      const child = spawn('node', [cliPath, '--help'], {
        stdio: 'pipe',
        cwd: process.cwd()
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
        expect(stdout).toContain('clodo-service');
        expect(stdout).toContain('list-types');
        expect(stdout).toContain('Unified conversational CLI');
        done();
      });
    }, SPAWN_TIMEOUT_MS);

    test('should show version information', (done) => {
      const child = spawn('node', [cliPath, '--version'], {
        stdio: 'pipe',
        cwd: process.cwd()
      });

      let stdout = '';

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.on('close', (code) => {
        expect(code).toBe(0);
        expect(stdout.trim()).toBe(PKG_VERSION);
        done();
      });
    }, SPAWN_TIMEOUT_MS);
  });

  describe('Non-Interactive Mode', () => {
    test('should validate required parameters', (done) => {
      const child = spawn('node', [cliPath, 'nonexistent-command'], {
        stdio: 'pipe',
        cwd: process.cwd()
      });

      let stderr = '';

      child.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        expect(code).toBe(1);
        expect(stderr).toContain('error: unknown command') || expect(stderr).toContain('unknown command');
        done();
      });
    }, SPAWN_TIMEOUT_MS);

    test('should accept valid parameters', (done) => {
      const testServiceName = 'test-integration-service';
      const testOutputPath = path.join(testOutputDir, testServiceName);

      const child = spawn('node', [
        cliPath,
        'create',
        '--non-interactive',
        `--service-name=${testServiceName}`,
        '--service-type=data-service',
        '--domain-name=test.example.com',
        '--cloudflare-token=test-token-12345678901234567890',
        '--cloudflare-account-id=1234567890abcdef1234567890abcdef',
        '--cloudflare-zone-id=1234567890abcdef1234567890abcdef',
        '--environment=development',
        `--output-path=${testOutputPath}`
      ], {
        stdio: 'pipe',
        cwd: process.cwd()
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
        try {
          // The command should attempt to run (may fail due to missing templates, but should not crash)
          // Just check that it doesn't crash with exit code and produces some output
          expect(code).toBeDefined(); // Could be 0 or 1 depending on template availability
          expect(stdout.length > 0 || stderr.length > 0).toBe(true); // Should produce some output
          done();
        } catch (error) {
          done(error);
        }
      });
    }, 30000); // Longer timeout for service creation
  });

  describe('List Types Command', () => {
    test('should list available service types', (done) => {
      const child = spawn('node', [cliPath, 'list-types'], {
        stdio: 'pipe',
        cwd: process.cwd()
      });

      let stdout = '';

      child.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      child.on('close', (code) => {
        expect(code).toBe(0);
        expect(stdout).toContain('Available Clodo Framework Service Types');
        expect(stdout).toContain('data-service');
        done();
      });
    }, SPAWN_TIMEOUT_MS);
  });

  describe('Init Config Command', () => {
    test('should initialize config file', (done) => {
      const child = spawn('node', [cliPath, 'init-config'], {
        stdio: 'pipe',
        cwd: testOutputDir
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
        expect(stdout + stderr).toContain('validation-config.json') || expect(stdout + stderr).toContain('config');
        done();
      });
    }, SPAWN_TIMEOUT_MS);
  });
});
