/**
 * Every name a generated service imports must actually be exported.
 *
 * WorkerIndexGenerator emits an import list into src/worker/index.js, and the
 * existing WorkerIndexGenerator suite asserts the generated text *contains*
 * those names. That is not the same claim, and the difference shipped: for
 * every release up to 4.7.0 the generator emitted `createEnhancedRouter` from
 * `@tamyla/clodo-framework/runtime`, where only the `EnhancedRouter` class was
 * re-exported, so all five service types failed to bundle on
 *
 *   No matching export in ".../dist/runtime.js" for import "createEnhancedRouter"
 *
 * `deleteKV`, `putR2Object` and `getR2Object` were emitted from
 * `@tamyla/clodo-framework/utilities` and had never been written at all.
 *
 * This suite generates with every feature flag on, then resolves each named
 * import against the module the subpath actually points at. It asserts the
 * export exists, not that the generator mentioned it.
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import { readFileSync } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

import { WorkerIndexGenerator } from '../../../src/service-management/generators/code/WorkerIndexGenerator.js';
import { ServiceMiddlewareGenerator } from '../../../src/service-management/generators/code/ServiceMiddlewareGenerator.js';
import { createFixtureDir } from '../../helpers/fixtures.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PKG = '@tamyla/clodo-framework';

/** Every feature the generators branch on, so the widest import set is emitted. */
const ALL_FEATURES = {
  d1: true, database: true, kv: true, upstash: true, r2: true, ai: true,
  vectorize: true, queues: true, email: true, hyperdrive: true,
  durableObject: true, durableObjects: true, rateLimiting: true,
  authentication: true, authorization: true, logging: true, monitoring: true,
  caching: true, cron: true, scheduled: true, search: true, filtering: true,
  pagination: true, metrics: true, healthChecks: true, errorReporting: true,
};

/**
 * Map a published subpath to the source module it is built from, by reading
 * the exports map. Going through package.json rather than hardcoding the pair
 * keeps this correct when a subpath is added or retargeted.
 */
function sourceFileForSubpath(spec) {
  const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const sub = spec === PKG ? '.' : `.${spec.slice(PKG.length)}`;
  const entry = pkg.exports?.[sub];
  if (!entry) return null;
  const target = typeof entry === 'string' ? entry : entry.default;
  if (typeof target !== 'string') return null;
  return path.join(repoRoot, target.replace(/^\.\/dist\//, 'src/'));
}

/** Named imports in a source file, as [{ spec, names }]. */
function namedImports(source) {
  const out = [];
  const re = /import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const names = m[1]
      .split(',')
      .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
      .filter(Boolean);
    if (names.length > 0) out.push({ spec: m[2], names });
  }
  return out;
}

/**
 * Read a generated file, tolerating a brief lag between BaseGenerator's write
 * returning and the file becoming readable, which has been observed on Windows
 * against a cold fixture directory. Returns null if it never appears, so the
 * caller can fail with a message that says so rather than silently checking
 * nothing.
 */
async function readGenerated(file, attempts = 20, delayMs = 100) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fs.readFile(file, 'utf8');
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return null;
}

describe('generated services import only names that exist', () => {
  let servicePath;

  beforeEach(async () => {
    servicePath = path.join(createFixtureDir('generated-imports'), 'svc');
    await fs.mkdir(path.join(servicePath, 'src', 'worker'), { recursive: true });
    await fs.mkdir(path.join(servicePath, 'src', 'middleware'), { recursive: true });
  });

  /**
   * Generate with every feature on, then check each framework import against
   * the module its subpath resolves to.
   */
  async function collectUnresolvable(serviceType) {
    const context = {
      coreInputs: { serviceName: 'probe', serviceType, environment: 'development' },
      confirmedValues: { displayName: 'Probe', version: '1.0.0', features: ALL_FEATURES },
      servicePath,
    };

    await new WorkerIndexGenerator().generate(context);
    await new ServiceMiddlewareGenerator().generate(context);

    const generated = [
      [path.join(servicePath, 'src', 'worker', 'index.js'), true],
      [path.join(servicePath, 'src', 'middleware', 'config.js'), false],
    ];

    const problems = [];
    let checked = 0;

    for (const [file, required] of generated) {
      const source = await readGenerated(file);
      if (source === null) {
        // Only the worker index is mandatory; a generator may skip the other.
        if (required) problems.push(`${path.basename(file)}: generator did not produce it`);
        continue;
      }

      for (const { spec, names } of namedImports(source)) {
        if (!spec.startsWith(PKG)) continue;

        const sourceFile = sourceFileForSubpath(spec);
        if (!sourceFile) {
          problems.push(`${path.basename(file)}: subpath "${spec}" is not in package.json exports`);
          continue;
        }

        const mod = await import(pathToFileURL(sourceFile).href);
        const exported = new Set(Object.keys(mod));
        for (const name of names) {
          checked += 1;
          if (!exported.has(name)) {
            problems.push(`${path.basename(file)}: "${name}" is imported from ${spec} but not exported by ${path.relative(repoRoot, sourceFile)}`);
          }
        }
      }
    }

    return { problems, checked };
  }

  for (const serviceType of ['generic', 'data-service', 'auth-service', 'content-service', 'api-gateway']) {
    it(`${serviceType}: every imported name is exported`, async () => {
      const { problems, checked } = await collectUnresolvable(serviceType);
      expect(problems).toEqual([]);
      // Guard against the check silently passing because nothing was parsed.
      expect(checked).toBeGreaterThan(5);
    });
  }

  it('names the regression explicitly: createEnhancedRouter is exported from /runtime', async () => {
    const mod = await import(pathToFileURL(sourceFileForSubpath(`${PKG}/runtime`)).href);
    expect(typeof mod.createEnhancedRouter).toBe('function');
    expect(typeof mod.createRequestContext).toBe('function');
  });

  it('names the regression explicitly: the KV and R2 helpers exist', async () => {
    const mod = await import(pathToFileURL(sourceFileForSubpath(`${PKG}/utilities`)).href);
    for (const name of ['getKV', 'putKV', 'listKV', 'deleteKV', 'putR2Object', 'getR2Object']) {
      expect(typeof mod[name]).toBe('function');
    }
  });
});
