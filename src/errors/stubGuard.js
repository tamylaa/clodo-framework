/**
 * Stub Guard
 *
 * Several modules on reliability-critical paths are stubs: they accept a call,
 * do nothing, and return a success-shaped value. A rollback that reports
 * `{ success: true, completedActions: 0 }` is strictly worse than no rollback —
 * it converts a recoverable incident into a silent state divergence, because the
 * operator believes the system was restored.
 *
 * This guard makes those paths fail loudly in production and warn (once) in
 * development, so partial implementations cannot masquerade as working ones.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B1, B2].
 */

import { IntegrationError } from './integrationErrors.js';

/**
 * Thrown when a stub implementation is invoked in a production context.
 */
export class ClodoStubError extends IntegrationError {
  /**
   * @param {string} moduleName - Human-readable module identifier
   * @param {Object} [meta] - Additional context
   * @param {string} [meta.taskId] - Tracking task ID from the implementation TODO
   * @param {string} [meta.file] - Source path of the stub
   * @param {string} [meta.replacement] - What a caller should use instead, if anything
   */
  constructor(moduleName, meta = {}) {
    const { taskId, file, replacement } = meta;

    const lines = [
      `${moduleName} is a stub implementation and cannot be used in production.`,
      'It accepts calls and returns success-shaped values without performing the operation.'
    ];
    if (file) lines.push(`Source: ${file}`);
    if (taskId) lines.push(`Tracked as: ${taskId} in docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md`);
    if (replacement) lines.push(`Use instead: ${replacement}`);
    lines.push(
      'To run against this stub deliberately (tests, local development), set NODE_ENV to a ' +
      'non-production value or pass { allowStub: true } to the constructor.'
    );

    super(lines.join('\n  '), 'STUB_IMPLEMENTATION_INVOKED', { moduleName, ...meta });
    this.name = 'ClodoStubError';
    this.moduleName = moduleName;
    this.taskId = taskId;
  }
}

/**
 * Modules whose stub status must block production use.
 * Keep this list in sync with docs/STUB_INVENTORY.md [B8].
 */
export const CRITICAL_PATH_STUBS = Object.freeze([
  'RollbackManager',
  'DeploymentAuditor',
  'DeploymentValidator',
  'DomainDiscovery',
  'ProductionTester',
  'ServiceCreator'
]);

/** @type {Set<string>} */
const warnedModules = new Set();

/**
 * Determine whether the current process is running in a production context.
 *
 * Deliberately conservative: anything other than an explicit non-production
 * NODE_ENV is treated as production, so a missing environment variable fails
 * safe (loudly) rather than silently permitting a stub.
 *
 * @param {Object} [env] - Environment object, defaults to process.env
 * @returns {boolean}
 */
export function isProductionContext(env = (typeof process !== 'undefined' ? process.env : {})) {
  const explicit = env?.CLODO_ALLOW_STUBS;
  if (explicit === 'true' || explicit === '1') return false;
  if (explicit === 'false' || explicit === '0') return true;

  const nodeEnv = (env?.NODE_ENV || '').toLowerCase();
  const nonProduction = ['development', 'dev', 'test', 'local', 'ci'];
  return !nonProduction.includes(nodeEnv);
}

/**
 * Assert that a stub module is not being invoked in production.
 *
 * Throws {@link ClodoStubError} in a production context. In development it warns
 * once per module so the signal is visible without flooding logs.
 *
 * @param {string} moduleName - Human-readable module identifier
 * @param {Object} [options]
 * @param {boolean} [options.allowStub=false] - Caller explicitly opts in to stub behaviour
 * @param {string} [options.taskId] - Tracking task ID
 * @param {string} [options.file] - Source path of the stub
 * @param {string} [options.replacement] - Suggested alternative
 * @param {Object} [options.env] - Environment override, for testing
 * @throws {ClodoStubError}
 */
export function assertNotStub(moduleName, options = {}) {
  const { allowStub = false, env, ...meta } = options;

  if (allowStub) return;

  if (isProductionContext(env)) {
    throw new ClodoStubError(moduleName, meta);
  }

  if (!warnedModules.has(moduleName)) {
    warnedModules.add(moduleName);
    const taskSuffix = meta.taskId ? ` (tracked as ${meta.taskId})` : '';
    console.warn(
      `[clodo] WARNING: ${moduleName} is a stub — it does not perform the operation it reports${taskSuffix}. ` +
      'This call would throw in production.'
    );
  }
}

/**
 * Thrown when a capability is declared by a caller but genuinely does not exist yet.
 *
 * Distinct from {@link ClodoStubError}: a stub *pretends* to work, whereas this marks
 * an honest gap. Always throws, in every environment, because there is no behaviour to
 * fall back to.
 */
export class ClodoNotImplementedError extends IntegrationError {
  /**
   * @param {string} capability - What was requested
   * @param {Object} [meta]
   * @param {string} [meta.taskId] - Tracking task ID
   * @param {string} [meta.alternative] - A supported call that does something similar
   */
  constructor(capability, meta = {}) {
    const lines = [`${capability} is not implemented.`];
    if (meta.alternative) lines.push(`Supported alternative: ${meta.alternative}`);
    if (meta.taskId) {
      lines.push(`Tracked as: ${meta.taskId} in docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md`);
    }
    super(lines.join('\n  '), 'NOT_IMPLEMENTED', { capability, ...meta });
    this.name = 'ClodoNotImplementedError';
    this.capability = capability;
  }
}

/**
 * Throw for a capability that does not exist. Never returns.
 * @param {string} capability
 * @param {Object} [meta] - See {@link ClodoNotImplementedError}
 * @throws {ClodoNotImplementedError}
 */
export function notImplemented(capability, meta = {}) {
  throw new ClodoNotImplementedError(capability, meta);
}

/**
 * Reset the once-per-module warning state. Test helper only.
 * @private
 */
export function _resetStubWarnings() {
  warnedModules.clear();
}
