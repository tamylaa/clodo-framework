/**
 * Tests for PackageJsonGenerator
 */
import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { PackageJsonGenerator } from '../../../src/service-management/generators/core/PackageJsonGenerator.js';
import { SERVICE_TYPES } from '../../../src/config/service-types.js';
import { createFixtureDir } from '../../helpers/fixtures.js';

describe('PackageJsonGenerator', () => {
  let tempDir;
  let generator;

  beforeEach(async () => {
    const uniqueId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    tempDir = createFixtureDir('clodo-packagejson-test');

    generator = new PackageJsonGenerator({
      servicePath: tempDir
    });
  });

  afterEach(async () => {
    // Add delay to ensure file operations complete before cleanup
    await new Promise(resolve => setTimeout(resolve, 200));
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  });

  describe('Constructor', () => {
    test('should create instance with default name', () => {
      expect(generator.name).toBe('PackageJsonGenerator');
    });
  });

  describe('generate()', () => {
    test('should generate package.json for generic service', async () => {
      const context = {
        coreInputs: {
          serviceType: 'generic'
        },
        confirmedValues: {
          packageName: 'my-test-service',
          version: '1.0.0',
          description: 'Test service',
          author: 'Test Author',
          gitRepositoryUrl: 'https://github.com/test/repo'
        }
      };

      await generator.generate(context);

      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);

      expect(packageJson.name).toBe('my-test-service');
      expect(packageJson.version).toBe('1.0.0');
      expect(packageJson.description).toBe('Test service');
      expect(packageJson.author).toBe('Test Author');
      expect(packageJson.type).toBe('module');
      expect(packageJson.main).toBe('src/worker/index.js');
    });

    test('should handle missing coreInputs gracefully', async () => {
      // With dual convention support, this should work (uses defaults)
      await generator.generate({ confirmedValues: { packageName: 'test-pkg' } });
      
      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);
      
      expect(packageJson.name).toBe('test-pkg');
      expect(packageJson.dependencies).toBeDefined();
    });

    test('should handle missing confirmedValues gracefully', async () => {
      // With dual convention support, this should work (uses defaults)
      await generator.generate({ coreInputs: { serviceType: 'generic' } });
      
      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);
      
      expect(packageJson.dependencies).toBeDefined();
      expect(packageJson.scripts).toBeDefined();
    });
  });

  describe('buildScripts()', () => {
    test('should include standard scripts', () => {
      const scripts = generator.buildScripts({ serviceType: 'generic' });

      expect(scripts).toHaveProperty('dev', 'wrangler dev');
      expect(scripts).toHaveProperty('test', 'jest');
      expect(scripts).toHaveProperty('deploy', 'clodo-service deploy');
      expect(scripts).toHaveProperty('lint', 'eslint src/ test/');
      expect(scripts).toHaveProperty('validate', 'clodo-service validate .');
    });

    test('should add static-site specific scripts', () => {
      const scripts = generator.buildScripts({ serviceType: 'static-site' });

      expect(scripts).toHaveProperty('build:assets');
      expect(scripts).toHaveProperty('preview', 'wrangler dev --local');
    });

    test('should not add static scripts for other service types', () => {
      const scripts = generator.buildScripts({ serviceType: 'data' });

      expect(scripts).not.toHaveProperty('build:assets');
      expect(scripts).not.toHaveProperty('preview');
    });
  });

  describe('buildDependencies()', () => {
    // These asserted uuid and wrangler in `dependencies`, and bcrypt for
    // serviceType 'auth' / mime-types for 'static-site'. Measured against a
    // generated service on 2026-12-24: no generated file has ever imported uuid,
    // bcrypt or mime-types; wrangler is the build tool, not something the Worker
    // loads; and 'auth' and 'data' are not service types any caller produces, so
    // those branches had never run. The assertions encoded the defect, which is
    // why they passed. The contract is now: declare what the generated code
    // imports, and nothing else.
    test('declares the framework and zod, which the generated code imports', () => {
      const deps = generator.buildDependencies({ serviceType: 'generic' });

      expect(deps).toHaveProperty('@tamyla/clodo-framework');
      // src/schemas/service-schema.js imports zod.
      expect(deps).toHaveProperty('zod');
    });

    test('keeps build-time and unused packages out of dependencies', () => {
      for (const serviceType of SERVICE_TYPES) {
        const deps = generator.buildDependencies({ serviceType });

        // wrangler builds and deploys the Worker; it never runs inside one.
        expect(Object.keys(deps)).not.toContain('wrangler');
        // Never imported by anything the generators emit.
        expect(Object.keys(deps)).not.toContain('uuid');
        expect(Object.keys(deps)).not.toContain('mime-types');
        // A native addon; it cannot run in a Worker at all.
        expect(Object.keys(deps)).not.toContain('bcrypt');
      }
    });

    test('declares the same set for every supported service type', () => {
      const sets = SERVICE_TYPES.map((serviceType) =>
        Object.keys(generator.buildDependencies({ serviceType })).sort().join(',')
      );

      // No generator emits a type-specific import today, so a type-specific
      // dependency would be one nothing uses.
      expect(new Set(sets).size).toBe(1);
      expect(sets[0]).toBe('@tamyla/clodo-framework,zod');
    });
  });

  describe('buildDevDependencies()', () => {
    test('should include standard dev dependencies', () => {
      const devDeps = generator.buildDevDependencies({ serviceType: 'generic' });

      expect(devDeps).toHaveProperty('@types/jest');
      expect(devDeps).toHaveProperty('@types/node');
      expect(devDeps).toHaveProperty('eslint');
      expect(devDeps).toHaveProperty('jest');
      expect(devDeps).toHaveProperty('prettier');
      expect(devDeps).toHaveProperty('rimraf');
      // The generated tests import @jest/globals; wrangler builds and deploys.
      expect(devDeps).toHaveProperty('@jest/globals');
      expect(devDeps).toHaveProperty('wrangler');
    });

    // There was a pair here asserting @types/mime-types for 'static-site' and
    // not for 'data'. The types it declared belonged to a `mime-types`
    // dependency nothing imports, so the branch went with it.
    test('declares no type-specific dev dependencies', () => {
      const sets = SERVICE_TYPES.map((serviceType) =>
        Object.keys(generator.buildDevDependencies({ serviceType })).sort().join(',')
      );

      expect(new Set(sets).size).toBe(1);
      expect(sets[0]).not.toContain('@types/mime-types');
    });
  });

  describe('buildRepository()', () => {
    test('should create repository object if URL provided', () => {
      const repo = generator.buildRepository({
        gitRepositoryUrl: 'https://github.com/test/repo'
      });

      expect(repo).toEqual({
        type: 'git',
        url: 'https://github.com/test/repo'
      });
    });

    test('should return undefined if no URL provided', () => {
      const repo = generator.buildRepository({});
      expect(repo).toBeUndefined();
    });
  });

  describe('buildKeywords()', () => {
    test('should include standard keywords', () => {
      const keywords = generator.buildKeywords(
        { serviceType: 'data' },
        {}
      );

      expect(keywords).toContain('clodo-framework');
      expect(keywords).toContain('data');
      expect(keywords).toContain('cloudflare');
      expect(keywords).toContain('serverless');
      // Note: 'workers' removed to match original GenerationEngine
      expect(keywords.length).toBe(4);
    });

    test('should include custom keywords if provided', () => {
      const keywords = generator.buildKeywords(
        { serviceType: 'auth' },
        { keywords: ['authentication', 'jwt', 'oauth'] }
      );

      expect(keywords).toContain('authentication');
      expect(keywords).toContain('jwt');
      expect(keywords).toContain('oauth');
    });

    test('should handle empty custom keywords', () => {
      const keywords = generator.buildKeywords(
        { serviceType: 'generic' },
        { keywords: [] }
      );

      expect(keywords.length).toBe(4); // Just standard keywords (no 'workers')
    });
  });

  describe('shouldGenerate()', () => {
    test('should always return true', () => {
      expect(generator.shouldGenerate({})).toBe(true);
      expect(generator.shouldGenerate({ coreInputs: { serviceType: 'data' } })).toBe(true);
    });
  });

  describe('Integration', () => {
    test('should generate complete package.json for auth service', async () => {
      const context = {
        coreInputs: {
          serviceType: 'auth'
        },
        confirmedValues: {
          packageName: 'auth-service',
          version: '2.0.0',
          description: 'Authentication service',
          author: 'Clodo Team',
          license: 'Apache-2.0',
          gitRepositoryUrl: 'https://github.com/clodo/auth-service',
          keywords: ['jwt', 'oauth']
        }
      };

      await generator.generate(context);

      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);

      // Verify structure
      expect(packageJson.name).toBe('auth-service');
      expect(packageJson.version).toBe('2.0.0');
      expect(packageJson.license).toBe('Apache-2.0');
      expect(packageJson.type).toBe('module');
      expect(packageJson.engines.node).toBe('>=18.0.0');

      // Verify dependencies match what the generated code imports
      expect(packageJson.dependencies['@tamyla/clodo-framework']).toBeDefined();
      expect(packageJson.dependencies.zod).toBeDefined();
      expect(packageJson.devDependencies.wrangler).toBeDefined();

      // Verify scripts
      expect(packageJson.scripts.test).toBe('jest');
      expect(packageJson.scripts.deploy).toBe('clodo-service deploy');

      // Verify repository
      expect(packageJson.repository.url).toBe('https://github.com/clodo/auth-service');

      // Verify keywords
      expect(packageJson.keywords).toContain('auth');
      expect(packageJson.keywords).toContain('jwt');
      expect(packageJson.keywords).toContain('oauth');
    });

    test('should generate complete package.json for static-site', async () => {
      const context = {
        coreInputs: {
          serviceType: 'static-site'
        },
        confirmedValues: {
          packageName: 'my-static-site',
          version: '1.0.0',
          description: 'Static website'
        }
      };

      await generator.generate(context);

      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);

      // The scripts branch for this type survives; the dependency branches did
      // not, because nothing generated imports mime-types.
      expect(packageJson.scripts['build:assets']).toBeDefined();
      expect(packageJson.scripts.preview).toBe('wrangler dev --local');
      expect(packageJson.dependencies['mime-types']).toBeUndefined();
      expect(packageJson.devDependencies['@types/mime-types']).toBeUndefined();
    });

    test('should handle minimal input gracefully', async () => {
      const context = {
        coreInputs: {
          serviceType: 'generic'
        },
        confirmedValues: {
          packageName: 'minimal-service'
        }
      };

      await generator.generate(context);

      const packageJsonPath = path.join(tempDir, 'package.json');
      const content = await fs.readFile(packageJsonPath, 'utf8');
      const packageJson = JSON.parse(content);

      // Should have defaults
      expect(packageJson.version).toBe('1.0.0');
      expect(packageJson.description).toContain('Clodo Framework');
      expect(packageJson.license).toBe('MIT');
      expect(packageJson.author).toBeUndefined(); // Match original - can be undefined
      expect(packageJson.repository).toBeUndefined();
    });
  });
});
