/**
 * Production Tester
 *
 * Re-exports the real implementations rather than the previous stub, whose
 * `runTests()`, `testEndpoint()` and `healthCheck()` reported success for any
 * input — including URLs that do not resolve.
 *
 * Two distinct capabilities live here:
 *
 *  - `ProductionTester` (lib/shared/production-tester/core.js) runs an
 *    *environment*-scoped suite: `runFullTestSuite(environment)` and
 *    `runHealthChecks(environment)`.
 *  - The URL-scoped probes (`quickHealthCheck`, `comprehensiveHealthCheck`,
 *    `checkHealth`, `waitForDeployment`, `validateEndpoints`) come from
 *    lib/shared/monitoring/health-checker.js and take a deployed base URL.
 *
 * Note for callers migrating off the stub: there is no URL-scoped *full suite*
 * runner. `runProductionTests(url, options)` does not exist; use
 * `comprehensiveHealthCheck(url)` for URL probing or
 * `new ProductionTester().runFullTestSuite(environment)` for the environment
 * suite. A unified post-deploy probe runner is tracked as [B6]/[F7].
 *
 * Import path note: `../../lib/shared/` resolves correctly from src/<dir>/<file>.js
 * during development and tests, and postbuild (scripts/utilities/fix-dist-imports.js)
 * rewrites it to `../lib/shared/` for the corresponding depth-2 file in dist/.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B4, B6].
 */

// Environment-scoped suite runner
export { ProductionTester } from '../../lib/shared/production-tester/core.js';
export { ProductionTester as default } from '../../lib/shared/production-tester/core.js';

// Granular testers, for callers that want one dimension only
export { ApiTester } from '../../lib/shared/production-tester/api-tester.js';
export { AuthTester } from '../../lib/shared/production-tester/auth-tester.js';
export { DatabaseTester } from '../../lib/shared/production-tester/database-tester.js';
export { PerformanceTester } from '../../lib/shared/production-tester/performance-tester.js';
export { LoadTester } from '../../lib/shared/production-tester/load-tester.js';

// URL-scoped probes for post-deploy verification
export {
  checkHealth,
  quickHealthCheck,
  comprehensiveHealthCheck,
  waitForDeployment,
  validateEndpoints,
  healthCheckWithBackoff,
  verifyWorkerDeployment
} from '../../lib/shared/monitoring/health-checker.js';
