import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { createServiceProgrammatic } from '../src/programmatic/createService.js';
import { createFixtureDir } from './helpers/fixtures.js';

describe('ServiceOrchestrator - Programmatic', () => {
  let tmpDir;

  beforeEach(async () => {
    tmpDir = createFixtureDir('prog-create');
  });

  afterEach(async () => {
    try { await fs.rm(tmpDir, { recursive: true, force: true }); } catch (e) {}
  });

  it('creates service programmatically (dry-run)', async () => {
    const payload = {
      serviceName: 'test-service-1',
      serviceType: 'generic',
      domain: 'example.com',
      features: ['metrics']
    };

    const result = await createServiceProgrammatic(payload, { dryRun: true, outputDir: tmpDir });

    expect(result).toBeDefined();
    expect(result.success).toBe(true);
    expect(result.servicePath).toBeDefined();
    expect(result.generatedFiles).toBeInstanceOf(Array);
  });
});