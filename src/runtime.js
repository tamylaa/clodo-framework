/**
 * Clodo Framework — Worker runtime entry point.
 *
 * Import this from code that runs **inside** a Cloudflare Worker:
 *
 *   import { createCorsMiddleware, composeMiddleware } from '@tamyla/clodo-framework/runtime';
 *
 * Why this exists
 * ---------------
 * The main entry (`@tamyla/clodo-framework`) re-exports the whole framework,
 * including the CLI, the service generators and the deployment orchestrators.
 * Those legitimately need `fs`, `path`, `child_process`, `readline` and
 * `inquirer`, so the main entry reaches 161 modules and **cannot be bundled for
 * the Workers runtime at all** — `child_process` has no polyfill, even with
 * `nodejs_compat`. Every shipped template used to import its middleware from
 * that entry, which is why a generated service did not build.
 *
 * This module is the fix: a flat re-export of the subset that is verified to
 * import nothing from Node. `npm run check:worker-safe` bundles it for the
 * Workers target on every build and fails if anything contaminates it, so the
 * guarantee cannot rot the way the templates did.
 *
 * What is deliberately absent
 * ---------------------------
 * Anything that touches a filesystem, spawns a process or prompts a human:
 * `ServiceOrchestrator`, `InputCollector`, the generators, `WranglerDeployer`,
 * `SecurityCLI`, the customer-config manager, the deployment orchestrators.
 * Import those from `@tamyla/clodo-framework` in Node contexts (CI, scripts,
 * your own build) where they work.
 *
 * One contract, not two
 * ---------------------
 * `createCorsMiddleware`, `createErrorHandler`, `createRateLimitGuard`,
 * `composeMiddleware` and `createEnvironmentGuard` each exist in two places in
 * this package with **incompatible signatures** — see the notes in
 * `src/worker/integration.js`. This entry serves exactly one of each: the
 * preprocess/postprocess contract from `middleware/factories.js` and the
 * object-config guard from `validation/environmentGuard.js`, which is what the
 * main entry resolves to and what every template already expects.
 *
 * @module runtime
 */

// ── Middleware (canonical: preprocess/postprocess contract) ─────────────────
export {
  createCorsMiddleware,
  createErrorHandler,
  createLogger,
  createRateLimitGuard,
  createApiKeyAuth,
  createBearerAuth,
  composeMiddleware
} from './middleware/factories.js';

export { MiddlewareRegistry } from './middleware/Registry.js';
export { MiddlewareComposer } from './middleware/Composer.js';

// ── Environment validation (canonical: object-config contract) ──────────────
export { createEnvironmentGuard, EnvironmentGuard } from './validation/environmentGuard.js';

// ── Routing and request handling ────────────────────────────────────────────
export { EnhancedRouter, createEnhancedRouter } from './routing/EnhancedRouter.js';
export { RequestContext, createRequestContext } from './routing/RequestContext.js';
export { GenericRouteHandler, createRouteHandlers } from './handlers/GenericRouteHandler.js';

// ── Data access ─────────────────────────────────────────────────────────────
export { GenericDataService, createDataService } from './services/GenericDataService.js';
export { SchemaManager, schemaManager } from './schema/SchemaManager.js';

// ── Health and domain config (used by the rest-api / generic templates) ─────
export { HealthChecker } from './monitoring/HealthChecker.js';
export {
  createDomainConfigSchema,
  validateDomainConfig,
  createDefaultDomainConfig
} from './utils/domain-config.js';

// ── Modules, features, reliability, errors ──────────────────────────────────
export { ModuleManager, moduleManager } from './modules/ModuleManager.js';
export { FeatureFlagManager } from './config/features.js';
export * from './reliability/index.js';
export * from './errors/index.js';

// ── Cloudflare binding helpers (R2, KV, AI, Vectorize, cache, queues, …) ────
export * from './utilities/index.js';

// ── Framework identity (build-time constant; no filesystem access) ──────────
export { FRAMEWORK_VERSION, FRAMEWORK_NAME } from './version/version.js';
