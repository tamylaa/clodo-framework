/**
 * Deployment Validator
 *
 * Re-exports the full implementation from lib/shared/deployment/validator.js.
 *
 * This module was previously a stub whose `validate()` returned `{ valid: true }`
 * for every configuration — an affirmative lie on a pre-deployment gate. It also
 * lacked `validateDeploymentReadiness()`, the method CrossDomainCoordinator
 * actually calls, so that path threw a TypeError rather than validating anything.
 *
 * Import path note: `../../lib/shared/` resolves correctly from src/<dir>/<file>.js
 * during development and tests, and postbuild (scripts/utilities/fix-dist-imports.js)
 * rewrites it to `../lib/shared/` for the corresponding depth-2 file in dist/.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B4].
 */

export { DeploymentValidator } from '../../lib/shared/deployment/validator.js';

export { DeploymentValidator as default } from '../../lib/shared/deployment/validator.js';
