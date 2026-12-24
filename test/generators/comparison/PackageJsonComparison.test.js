/**
 * PackageJsonGenerator Comparison Tests
 *
 * Validates that new PackageJsonGenerator produces identical output
 * to original GenerationEngine.generatePackageJson() method.
 *
 * Strategy:
 * 1. Run both old and new implementations with same inputs
 * 2. Compare outputs byte-for-byte
 * 3. Flag any discrepancies
 * 4. Document intentional improvements vs bugs
 */

import { jest } from '@jest/globals';
import { mkdirSync, rmSync, readFileSync, existsSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Mock the GenerationEngine since it depends on ES modules
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { GenerationEngine } from '../../../src/service-management/GenerationEngine.js';
import { PackageJsonGenerator } from '../../../src/service-management/generators/core/PackageJsonGenerator.js';
import { createFixtureDir } from '../../helpers/fixtures.js';

describe('PackageJsonGenerator - Comparison Tests', () => {
  let engine;
  let generator;
  let testDir;
  let oldOutputDir;
  let newOutputDir;

  beforeEach(() => {
    // Create temp test directory
    testDir = createFixtureDir('clodo-comparison');
    oldOutputDir = join(testDir, 'old');
    newOutputDir = join(testDir, 'new');

    mkdirSync(oldOutputDir, { recursive: true });
    mkdirSync(newOutputDir, { recursive: true });

    // Initialize old implementation
    engine = new GenerationEngine({
      templatesDir: './templates',
      outputDir: './',
      force: false
    });

    // Initialize new implementation
    generator = new PackageJsonGenerator({
      servicePath: newOutputDir,  // Use servicePath not basePath
      templatesDir: './templates'
    });
  });

  afterEach(() => {
    // Clean up
    if (testDir && existsSync(testDir)) {
      try {
        rmSync(testDir, { recursive: true, force: true });
      } catch (error) {
        // Ignore cleanup errors
      }
    }
  });

  /**
   * Helper: Create test inputs for a service type
   */
  function createTestInputs(serviceType) {
    const coreInputs = {
      serviceName: `test-${serviceType}-service`,
      serviceType: serviceType,
      domainName: 'example.com',
      cloudflareAccountId: 'test-account-123',
      cloudflareZoneId: 'test-zone-abc',
      environment: 'production'
    };

    const confirmedValues = {
      packageName: `@company/test-${serviceType}`,
      version: '1.0.0',
      description: `Test ${serviceType} service`,
      author: 'Test Author <test@example.com>',
      displayName: `Test ${serviceType} Service`,
      gitRepositoryUrl: `https://github.com/company/test-${serviceType}`,
      workerName: `test-${serviceType}-worker`,
      databaseName: `test-${serviceType}-db`,
      apiBasePath: '/api',
      healthCheckPath: '/health',
      productionUrl: `https://${serviceType}.example.com`,
      stagingUrl: `https://${serviceType}-staging.example.com`,
      developmentUrl: `https://test-${serviceType}-dev.workers.dev`,
      features: { caching: true, logging: true }
    };

    return { coreInputs, confirmedValues };
  }

  /**
   * Helper: Read and parse package.json
   */
  function readPackageJson(filePath) {
    const content = readFileSync(filePath, 'utf8');
    return JSON.parse(content);
  }

  /**
   * Helper: Deep compare two package.json objects
   */
  function comparePackageJson(old, newPkg, serviceType) {
    const differences = [];

    // Compare top-level fields
    const fields = ['name', 'version', 'description', 'main', 'type', 'author', 'license'];
    for (const field of fields) {
      if (old[field] !== newPkg[field]) {
        differences.push({
          field,
          old: old[field],
          new: newPkg[field]
        });
      }
    }

    // Compare scripts
    const oldScripts = Object.keys(old.scripts || {}).sort();
    const newScripts = Object.keys(newPkg.scripts || {}).sort();
    
    if (JSON.stringify(oldScripts) !== JSON.stringify(newScripts)) {
      differences.push({
        field: 'scripts.keys',
        old: oldScripts,
        new: newScripts
      });
    }

    // Compare dependencies
    const oldDeps = Object.keys(old.dependencies || {}).sort();
    const newDeps = Object.keys(newPkg.dependencies || {}).sort();
    
    if (JSON.stringify(oldDeps) !== JSON.stringify(newDeps)) {
      differences.push({
        field: 'dependencies',
        old: oldDeps,
        new: newDeps,
        serviceType
      });
    }

    // Compare devDependencies
    const oldDevDeps = Object.keys(old.devDependencies || {}).sort();
    const newDevDeps = Object.keys(newPkg.devDependencies || {}).sort();
    
    if (JSON.stringify(oldDevDeps) !== JSON.stringify(newDevDeps)) {
      differences.push({
        field: 'devDependencies',
        old: oldDevDeps,
        new: newDevDeps
      });
    }

    return differences;
  }

  describe('Service Type Comparison', () => {
    const serviceTypes = ['data', 'auth', 'content', 'api-gateway', 'generic', 'static-site'];

    serviceTypes.forEach(serviceType => {
      describe(`${serviceType} service`, () => {
        it('should produce identical package.json structure', async () => {
          const { coreInputs, confirmedValues } = createTestInputs(serviceType);

          // Generate with OLD implementation (now async after refactoring)
          const oldPath = await engine.generatePackageJson(
            coreInputs,
            confirmedValues,
            oldOutputDir
          );

          // Generate with NEW implementation
          const context = {
            ...coreInputs,
            ...confirmedValues
          };
          await generator.setContext(context);
          await generator.generate(context);

          // Read both outputs
          const oldPkg = readPackageJson(oldPath);
          const newPkg = readPackageJson(join(newOutputDir, 'package.json'));

          // Compare
          const differences = comparePackageJson(oldPkg, newPkg, serviceType);

          // Report differences
          if (differences.length > 0) {
            console.log(`\n⚠️  Differences found for ${serviceType}:`);
            differences.forEach(diff => {
              console.log(`  Field: ${diff.field}`);
              console.log(`  Old:  `, diff.old);
              console.log(`  New:  `, diff.new);
            });
          }

          // Assertions - document expected differences
          const dependencyDiff = differences.find(d => d.field === 'dependencies');
          const scriptsDiff = differences.find(d => d.field === 'scripts.keys');
          const devDepsDiff = differences.find(d => d.field === 'devDependencies');
          
          if (dependencyDiff || scriptsDiff || devDepsDiff) {
            // Document INTENTIONAL IMPROVEMENTS (not bugs)
            const intentionalImprovements = {
              'auth': {
                improvements: ['bcrypt added for password hashing'],
                acceptable: true
              },
              'static-site': {
                improvements: [
                  'mime-types added for MIME type detection',
                  'build:assets and preview scripts added',
                  '@types/mime-types added to devDependencies'
                ],
                acceptable: true
              }
            };

            if (intentionalImprovements[serviceType]?.acceptable) {
              console.log(`\n📝 Known improvements for ${serviceType}:`);
              intentionalImprovements[serviceType].improvements.forEach(imp => {
                console.log(`   ✅ ${imp}`);
              });
              
              // These are improvements, not failures - verify the additions exist
              if (serviceType === 'auth') {
                expect(newPkg.dependencies).toHaveProperty('bcrypt');
                expect(newPkg.dependencies).toHaveProperty('uuid');  // Still has UUID
              } else if (serviceType === 'static-site') {
                expect(newPkg.dependencies).toHaveProperty('mime-types');
                expect(newPkg.dependencies).toHaveProperty('uuid');  // Still has UUID
                expect(newPkg.scripts).toHaveProperty('build:assets');
                expect(newPkg.scripts).toHaveProperty('preview');
                expect(newPkg.devDependencies).toHaveProperty('@types/mime-types');
              }
            } else {
              // For data/content/api-gateway/generic, should be identical
              expect(differences).toEqual([]);
            }
          } else {
            // No differences - perfect match
            expect(differences).toEqual([]);
          }
        });

        it('should produce identical scripts section', async () => {
          const { coreInputs, confirmedValues } = createTestInputs(serviceType);

          // Generate both
          const oldPath = await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
          
          const context = { ...coreInputs, ...confirmedValues };
          await generator.setContext(context);
          await generator.generate(context);

          // Read both
          const oldPkg = readPackageJson(oldPath);
          const newPkg = readPackageJson(join(newOutputDir, 'package.json'));

          // Compare scripts
          if (serviceType === 'static-site') {
            // New implementation adds extra scripts for static-site
            expect(newPkg.scripts).toHaveProperty('build:assets');
            expect(newPkg.scripts).toHaveProperty('preview');
            
            // Old scripts should be subset of new
            Object.keys(oldPkg.scripts).forEach(script => {
              expect(newPkg.scripts).toHaveProperty(script);
              if (script !== 'build:assets' && script !== 'preview') {
                expect(newPkg.scripts[script]).toBe(oldPkg.scripts[script]);
              }
            });
          } else {
            // For other service types, scripts should be identical
            expect(newPkg.scripts).toEqual(oldPkg.scripts);
          }
        });

        it('should produce identical metadata', async () => {
          const { coreInputs, confirmedValues } = createTestInputs(serviceType);

          // Generate both
          const oldPath = await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
          
          const context = { ...coreInputs, ...confirmedValues };
          await generator.setContext(context);
          await generator.generate(context);

          // Read both
          const oldPkg = readPackageJson(oldPath);
          const newPkg = readPackageJson(join(newOutputDir, 'package.json'));

          // Compare metadata
          expect(newPkg.name).toBe(oldPkg.name);
          expect(newPkg.version).toBe(oldPkg.version);
          expect(newPkg.description).toBe(oldPkg.description);
          expect(newPkg.author).toBe(oldPkg.author);
          expect(newPkg.license).toBe(oldPkg.license);
          expect(newPkg.repository).toEqual(oldPkg.repository);
          expect(newPkg.keywords).toEqual(oldPkg.keywords);
          expect(newPkg.engines).toEqual(oldPkg.engines);
        });
      });
    });
  });

  describe('Edge Cases', () => {
    it('should handle missing optional fields', async () => {
      const coreInputs = {
        serviceName: 'minimal-service',
        serviceType: 'generic',
        domainName: 'example.com',
        cloudflareAccountId: 'test-account',
        cloudflareZoneId: 'test-zone',
        environment: 'production'
      };

      const confirmedValues = {
        packageName: '@company/minimal',
        version: '1.0.0',
        description: 'Minimal service',
        author: undefined,  // Missing
        gitRepositoryUrl: undefined,  // Missing
        displayName: 'Minimal'
      };

      // Both should handle gracefully
      const oldPath = await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
      
      const context = { ...coreInputs, ...confirmedValues };
      await generator.setContext(context);
      await generator.generate(context);

      const oldPkg = readPackageJson(oldPath);
      const newPkg = readPackageJson(join(newOutputDir, 'package.json'));

      // Both should have same handling of undefined values
      expect(oldPkg.author).toBe(newPkg.author);
    });

    it('should handle special characters in package name', async () => {
      const { coreInputs, confirmedValues } = createTestInputs('generic');
      confirmedValues.packageName = '@my-org/my-service-v2';

      const oldPath = await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
      
      const context = { ...coreInputs, ...confirmedValues };
      await generator.setContext(context);
      await generator.generate(context);

      const oldPkg = readPackageJson(oldPath);
      const newPkg = readPackageJson(join(newOutputDir, 'package.json'));

      expect(newPkg.name).toBe(oldPkg.name);
      expect(newPkg.name).toBe('@my-org/my-service-v2');
    });
  });

  describe('Performance Comparison', () => {
    // This compared the two implementations against an absolute wall-clock
    // bound of 5 s for 100 iterations. The suite mocked both implementations,
    // so the measured work was the mock's: nothing. Against the real code one
    // write costs ~155 ms (15.3 s / 16.2 s per 100, measured 2026-12-24), and
    // the bound would have failed by 3x the moment the mock came off.
    //
    // An absolute threshold over real disk writes is a flake on shared CI
    // anyway. What this comparison is actually for is that the new generator
    // did not become dramatically slower than the one it replaced, so that is
    // what it now asserts.
    const ITERATIONS = 20;

    it('should not be dramatically slower than the implementation it replaced', async () => {
      const { coreInputs, confirmedValues } = createTestInputs('data');

      // Measure OLD implementation (now async after refactoring)
      const oldStart = Date.now();
      for (let i = 0; i < ITERATIONS; i++) {
        await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
      }
      const oldTime = Date.now() - oldStart;

      // Measure NEW implementation
      const context = { ...coreInputs, ...confirmedValues };
      await generator.setContext(context);

      const newStart = Date.now();
      for (let i = 0; i < ITERATIONS; i++) {
        await generator.generate(context);
      }
      const newTime = Date.now() - newStart;

      console.log(`\n⏱️  package.json generation over ${ITERATIONS} iterations:`);
      console.log(`   old: ${oldTime}ms (${(oldTime / ITERATIONS).toFixed(1)}ms each)`);
      console.log(`   new: ${newTime}ms (${(newTime / ITERATIONS).toFixed(1)}ms each)`);
      console.log(`   ratio: ${(newTime / oldTime).toFixed(2)}x`);

      // The new path adds an atomic write (temp file + rename) and reads the
      // bytes back to verify, so it is expected to be a little slower. 2.5x
      // leaves room for a loaded machine while still catching a real blow-up.
      expect(newTime).toBeLessThan(oldTime * 2.5);
    }, 120000);
  });

  describe('File System Behavior', () => {
    it('should create identical file content', async () => {
      const { coreInputs, confirmedValues } = createTestInputs('data');

      // Generate both
      const oldPath = await engine.generatePackageJson(coreInputs, confirmedValues, oldOutputDir);
      
      const context = { ...coreInputs, ...confirmedValues };
      await generator.setContext(context);
      await generator.generate(context);

      // Read raw file content (not parsed JSON)
      const oldContent = readFileSync(oldPath, 'utf8');
      const newContent = readFileSync(join(newOutputDir, 'package.json'), 'utf8');

      // Parse both to compare structure (whitespace may differ)
      const oldPkg = JSON.parse(oldContent);
      const newPkg = JSON.parse(newContent);

      // Structure should be identical (ignoring known dependency differences)
      const differences = comparePackageJson(oldPkg, newPkg, 'data');
      
      // For 'data' service type, should be identical
      expect(differences).toEqual([]);
    });

    it('should handle concurrent writes safely', async () => {
      const { coreInputs, confirmedValues } = createTestInputs('generic');
      const context = { ...coreInputs, ...confirmedValues };

      await generator.setContext(context);

      // NEW implementation uses atomic writes (temp file + rename)
      // OLD implementation uses direct writeFileSync (not atomic)
      
      // Concurrent writes with NEW should be safe
      const promises = [];
      for (let i = 0; i < 10; i++) {
        promises.push(generator.generate(context));
      }

      await Promise.all(promises);

      // File should exist and be valid
      const pkg = readPackageJson(join(newOutputDir, 'package.json'));
      expect(pkg.name).toBe(confirmedValues.packageName);

      // Note: OLD implementation would have race conditions here
      // This is an IMPROVEMENT in the new implementation
    });
  });
});
