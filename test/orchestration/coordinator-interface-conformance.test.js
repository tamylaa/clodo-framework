/**
 * Interface conformance for CrossDomainCoordinator.
 *
 * The framework's flagship multi-domain feature never worked, and the reason was
 * always the same shape: the coordinator called methods its modules do not
 * define, so the first real use threw `TypeError: ... is not a function`.
 *
 * Found on this path, across two passes:
 *
 *   productionTester.runProductionTests()   did not exist anywhere
 *   productionTester.quickHealthCheck()     module function, not a method —
 *                                           and the caller read `.failed`,
 *                                           which it never returns
 *   orchestrator.deployDomain()             method is deploySingleDomain()
 *   databaseOrchestrator
 *     .coordinateSharedDatabase()           genuine capability gap
 *
 * Unit tests did not catch any of it, because each module was tested alone and
 * the coordinator was tested with hand-written fakes that implemented whatever
 * the coordinator happened to call. The contract between them was never
 * checked against the real modules.
 *
 * This test reads the coordinator's source for `this.modules.<mod>.<method>(`
 * and asserts each one resolves on the real class or module. It is static on
 * purpose: it needs no Cloudflare account, no network and no fixtures, so it
 * can run on every lane.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B6], and
 * Finding 2 in the Wave 1 completion report.
 */

import { describe, test, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const coordinatorPath = resolve(repoRoot, 'src/orchestration/cross-domain-coordinator.js');
const source = readFileSync(coordinatorPath, 'utf8');

/**
 * Module key as assigned in initializeEnterpriseModules() -> the file that
 * provides it. Keep in step with that method.
 */
const MODULE_SOURCES = {
  orchestrator: 'src/orchestration/multi-domain-orchestrator.js',
  validator: 'lib/shared/deployment/validator.js',
  rollbackManager: 'src/deployment/rollback-manager.js',
  domainDiscovery: 'lib/shared/cloudflare/domain-discovery.js',
  databaseOrchestrator: 'src/database/database-orchestrator.js',
  secretManager: 'src/utils/deployment/secret-generator.js',
  productionTester: 'lib/shared/production-tester/core.js',
  auditor: 'lib/shared/deployment/auditor.js',
  configCache: 'src/utils/deployment/config-cache.js'
};

/**
 * Strip comments so prose describing a historical call does not register as a
 * call. (An earlier version of this check reported a false positive for exactly
 * that reason.)
 *
 * @param {string} code
 * @returns {string}
 */
function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * @returns {Map<string, Set<string>>} module key -> methods called on it
 */
function collectModuleCalls() {
  const calls = new Map();
  const re = /this\.modules\.(\w+)\.(\w+)\s*\(/g;
  let match;
  while ((match = re.exec(stripComments(source))) !== null) {
    const [, moduleKey, method] = match;
    if (!calls.has(moduleKey)) calls.set(moduleKey, new Set());
    calls.get(moduleKey).add(method);
  }
  return calls;
}

/**
 * Whether `file` declares `method` as a class method or an exported function.
 *
 * @param {string} file repo-relative
 * @param {string} method
 * @returns {boolean}
 */
function declaresMethod(file, method) {
  const body = readFileSync(resolve(repoRoot, file), 'utf8');
  const asMethod = new RegExp(`^\\s*(static\\s+)?(async\\s+)?${method}\\s*\\(`, 'm');
  const asExport = new RegExp(`export\\s+(async\\s+)?function\\s+${method}\\s*\\(`);
  const asExportedConst = new RegExp(`export\\s+const\\s+${method}\\s*=`);
  return asMethod.test(body) || asExport.test(body) || asExportedConst.test(body);
}

describe('CrossDomainCoordinator interface conformance', () => {
  const calls = collectModuleCalls();

  test('the coordinator actually calls into its modules', () => {
    // Guards the regex itself: if this file stops matching, the suite below
    // would vacuously pass.
    expect(calls.size).toBeGreaterThan(3);
  });

  test('every module key used is one the coordinator constructs', () => {
    const unknown = [...calls.keys()].filter((key) => !(key in MODULE_SOURCES));
    expect(unknown).toEqual([]);
  });

  const cases = [...calls.entries()].flatMap(([moduleKey, methods]) =>
    [...methods].map((method) => [moduleKey, method])
  );

  test.each(cases)('this.modules.%s.%s() resolves on the real module', (moduleKey, method) => {
    const file = MODULE_SOURCES[moduleKey];
    expect(file).toBeDefined();
    expect(declaresMethod(file, method)).toBe(true);
  });
});
