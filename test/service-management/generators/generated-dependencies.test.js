/**
 * Every package a generated service imports must be declared in its own
 * package.json.
 *
 * Checked against the published 4.7.2 on 2026-12-24: the generated
 * `src/schemas/service-schema.js` imports `zod`, which appeared nowhere in the
 * generated dependencies. It resolved anyway, because npm hoists the
 * framework's own copy of zod into the service's `node_modules` — a phantom
 * dependency that works until the installer stops hoisting or the framework
 * drops the package. `uuid` was declared and never imported, and `wrangler`,
 * a build tool, sat in `dependencies` rather than `devDependencies`.
 *
 * The existing suites assert what each generator writes into a single file.
 * None of them compared the files against each other, which is where this
 * class of defect lives.
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import fs from 'fs/promises';
import path from 'path';

import { PackageJsonGenerator } from '../../../src/service-management/generators/core/PackageJsonGenerator.js';
import { WorkerIndexGenerator } from '../../../src/service-management/generators/code/WorkerIndexGenerator.js';
import { ServiceMiddlewareGenerator } from '../../../src/service-management/generators/code/ServiceMiddlewareGenerator.js';
import { ServiceHandlersGenerator } from '../../../src/service-management/generators/code/ServiceHandlersGenerator.js';
import { ServiceUtilsGenerator } from '../../../src/service-management/generators/code/ServiceUtilsGenerator.js';
import { ServiceSchemaGenerator } from '../../../src/service-management/generators/schemas/ServiceSchemaGenerator.js';
import { UnitTestsGenerator } from '../../../src/service-management/generators/testing/UnitTestsGenerator.js';
import { createFixtureDir } from '../../helpers/fixtures.js';

const ALL_FEATURES = {
  d1: true, database: true, kv: true, r2: true, ai: true, vectorize: true,
  queues: true, email: true, durableObjects: true, rateLimiting: true,
  authentication: true, logging: true, monitoring: true, caching: true,
  scheduled: true, search: true, filtering: true, pagination: true,
  metrics: true, healthChecks: true, errorReporting: true,
};

/**
 * Bare import specifiers in a source file, reduced to package names.
 * 'zod' -> 'zod'; '@tamyla/clodo-framework/runtime' -> '@tamyla/clodo-framework';
 * './x.js' -> skipped.
 */
function importedPackages(source) {
  const found = new Set();
  const re = /(?:from|import)\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) continue;
    const parts = spec.split('/');
    found.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
  return found;
}

async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

describe('a generated service declares every package it imports', () => {
  let servicePath;

  beforeEach(async () => {
    servicePath = path.join(createFixtureDir('generated-deps'), 'svc');
    await fs.mkdir(servicePath, { recursive: true });
  });

  async function generate(serviceType) {
    const context = {
      coreInputs: {
        serviceName: 'probe',
        serviceType,
        domainName: 'api.example.com',
        environment: 'development',
      },
      confirmedValues: {
        displayName: 'Probe',
        packageName: 'probe',
        version: '1.0.0',
        description: 'probe',
        features: ALL_FEATURES,
      },
      servicePath,
    };

    for (const Generator of [
      PackageJsonGenerator,
      WorkerIndexGenerator,
      ServiceMiddlewareGenerator,
      ServiceHandlersGenerator,
      ServiceUtilsGenerator,
      ServiceSchemaGenerator,
      UnitTestsGenerator,
    ]) {
      await new Generator().generate(context);
    }

    const pkg = JSON.parse(await fs.readFile(path.join(servicePath, 'package.json'), 'utf8'));
    const declared = new Set([
      ...Object.keys(pkg.dependencies || {}),
      ...Object.keys(pkg.devDependencies || {}),
      ...Object.keys(pkg.peerDependencies || {}),
    ]);

    const imported = new Set();
    for (const file of await walk(servicePath)) {
      if (path.basename(file) === 'package.json') continue;
      for (const name of importedPackages(await fs.readFile(file, 'utf8'))) imported.add(name);
    }

    return { declared, imported, dependencies: pkg.dependencies || {} };
  }

  for (const serviceType of ['generic', 'data-service', 'auth-service', 'content-service', 'api-gateway']) {
    it(`${serviceType}: nothing is imported without being declared`, async () => {
      const { declared, imported } = await generate(serviceType);

      const undeclared = [...imported].filter((name) => !declared.has(name)).sort();
      expect(undeclared).toEqual([]);

      // Guard against passing because nothing was parsed.
      expect(imported.size).toBeGreaterThan(1);
    });
  }

  it('does not declare runtime dependencies the service never imports', async () => {
    const { imported, dependencies } = await generate('data-service');

    const unused = Object.keys(dependencies)
      .filter((name) => !imported.has(name))
      .sort();
    expect(unused).toEqual([]);
  });

  it('keeps wrangler out of runtime dependencies', async () => {
    const { dependencies } = await generate('data-service');

    // wrangler builds and deploys the Worker; it is never loaded by it.
    expect(Object.keys(dependencies)).not.toContain('wrangler');
  });
});
