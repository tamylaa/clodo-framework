/**
 * Rollback Manager — STUB (guarded)
 *
 * There is no rollback implementation anywhere in this repository.
 * `lib/shared/deployment/rollback-manager.js` appears to be the "full" version but
 * re-exports `@tamyla/clodo-framework/deployment`, which resolves back to this file —
 * a circular re-export that made the gap look filled.
 *
 * Until [B3] lands, every method here refuses to run in a production context rather
 * than returning `{ success: true, completedActions: 0 }` as it previously did. A
 * rollback that falsely reports success is worse than no rollback: it tells an
 * operator the system was restored when nothing was touched, converting a
 * recoverable incident into a silent state divergence.
 *
 * Set `CLODO_ALLOW_STUBS=true`, or pass `{ allowStub: true }`, to exercise the
 * placeholder behaviour deliberately in tests.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B3].
 */

import { assertNotStub } from '../errors/stubGuard.js';

const STUB_META = {
  taskId: 'B3',
  file: 'src/deployment/rollback-manager.js',
  replacement: 'None yet — capture pre-deploy state with DeploymentAuditor and roll back manually.'
};

export class RollbackManager {
  constructor(options = {}) {
    this.environment = options.environment || 'production';
    this.dryRun = options.dryRun || false;
    this.allowStub = options.allowStub === true;
    this.rollbackPlan = [];
  }

  /** @private */
  _guard(operation) {
    assertNotStub(`RollbackManager.${operation}`, { allowStub: this.allowStub, ...STUB_META });
  }

  /**
   * @param {Array} domains - Domains to include in the plan
   * @returns {Promise<Object>} Placeholder plan with no actions
   */
  async createRollbackPlan(domains) {
    this._guard('createRollbackPlan');
    return {
      id: `rollback-${Date.now()}`,
      domains,
      createdAt: new Date(),
      actions: [],
      stub: true
    };
  }

  /**
   * @param {Object} plan - Plan produced by createRollbackPlan
   * @returns {Promise<Object>} Result explicitly marked as having performed nothing
   */
  async executeRollback(plan) {
    this._guard('executeRollback');
    return {
      success: false,
      stub: true,
      rollbackId: plan?.id ?? null,
      completedActions: 0,
      reason: 'RollbackManager is a stub; no rollback actions were performed.'
    };
  }

  addRollbackAction(domain, action) {
    this.rollbackPlan.push({ domain, action, timestamp: new Date() });
  }
}

export default RollbackManager;
