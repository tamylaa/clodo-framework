import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { ServiceMiddlewareGenerator } from '../../../src/service-management/generators/code/ServiceMiddlewareGenerator.js';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { createFixtureDir } from '../../helpers/fixtures.js';

describe('ServiceMiddlewareGenerator', () => {
  let gen;
  let tmpDir;
  let servicePath;

  beforeEach(async () => {
    tmpDir = createFixtureDir('svc-mw');
    servicePath = path.join(tmpDir, 'services', 'user-service');
    await fs.mkdir(servicePath, { recursive: true });
    gen = new ServiceMiddlewareGenerator();
  });

  afterEach(async () => {
    try { await fs.rm(tmpDir, { recursive: true, force: true }); } catch (e) {}
  });

  it('generates a middleware config that imports from the framework', async () => {
    const coreInputs = { serviceName: 'user-service', serviceType: 'api', environment: 'development' };
    const confirmed = { displayName: 'User Service', version: '1.0.0', packageName: 'user-service' };

    const filePath = await gen.generate({ coreInputs, confirmedValues: confirmed, servicePath });
    expect(filePath).toBeDefined();

    // New generator produces src/middleware/config.js instead of service-middleware.js
    const expectedPath = path.join(servicePath, 'src', 'middleware', 'config.js');
    const exists = await fs.access(expectedPath).then(() => true).catch(() => false);
    expect(exists).toBe(true);

    const content = await fs.readFile(expectedPath, 'utf-8');
    // Must be the /runtime subpath: the package root re-exports the CLI and
    // deployment orchestrators, which import child_process and cannot be
    // bundled for Workers. Asserting the absence of the bare root is the
    // part that catches a regression.
    expect(content).toContain("from '@tamyla/clodo-framework/runtime'");
    expect(content).not.toMatch(/from '@tamyla\/clodo-framework';/);
    expect(content).toContain('middlewareConfig');
    expect(content).toContain('createMiddlewareStack');
  });

  it('generates middleware config regardless of strategy option', async () => {
    const coreInputs = { serviceName: 'legacy-svc', serviceType: 'api', environment: 'development' };
    const confirmed = { displayName: 'Legacy Service', version: '1.0.0', packageName: 'legacy-svc' };

    const filePath = await gen.generate({ coreInputs, confirmedValues: confirmed, servicePath, middlewareStrategy: 'legacy' });
    const expectedPath = path.join(servicePath, 'src', 'middleware', 'config.js');
    const content = await fs.readFile(expectedPath, 'utf-8');

    // Even with legacy option, new generator always produces framework-based config
    // Must be the /runtime subpath: the package root re-exports the CLI and
    // deployment orchestrators, which import child_process and cannot be
    // bundled for Workers. Asserting the absence of the bare root is the
    // part that catches a regression.
    expect(content).toContain("from '@tamyla/clodo-framework/runtime'");
    expect(content).not.toMatch(/from '@tamyla\/clodo-framework';/);
    expect(content).toContain('createMiddlewareStack');
  });
});
