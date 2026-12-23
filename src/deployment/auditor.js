/**
 * Deployment Auditor
 *
 * Re-exports the full implementation from lib/shared/deployment/auditor.js.
 *
 * This module was previously a stub whose methods (`recordDeployment`, `audit`,
 * `getAuditReport`, `validateCompliance`) returned success-shaped values without
 * recording anything — and, critically, did not include the methods its only
 * consumer actually calls. CrossDomainCoordinator invokes `logAuditEvent()`,
 * which the stub did not define, so every audited path threw a TypeError.
 *
 * Import path note: `../../lib/shared/` resolves correctly from src/<dir>/<file>.js
 * during development and tests, and postbuild (scripts/utilities/fix-dist-imports.js)
 * rewrites it to `../lib/shared/` for the corresponding depth-2 file in dist/.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B4].
 */

export { DeploymentAuditor, createAuditLogger, logDeployment } from '../../lib/shared/deployment/auditor.js';

export { DeploymentAuditor as default } from '../../lib/shared/deployment/auditor.js';
