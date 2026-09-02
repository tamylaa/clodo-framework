/**
 * Domain Discovery
 *
 * Re-exports the full implementation from lib/shared/cloudflare/domain-discovery.js.
 *
 * This module was previously a stub: `validateDomain()` reported every domain as
 * `{ valid: true, found: true }`, `checkDomainExists()` always returned true, and
 * `discoverDomains()` always returned an empty list. It also lacked
 * `discoverDomainConfig()`, the method CrossDomainCoordinator actually calls.
 *
 * Import path note: `../../lib/shared/` resolves correctly from src/<dir>/<file>.js
 * during development and tests, and postbuild (scripts/utilities/fix-dist-imports.js)
 * rewrites it to `../lib/shared/` for the corresponding depth-2 file in dist/.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B4].
 */

export { DomainDiscovery } from '../../lib/shared/cloudflare/domain-discovery.js';

export { DomainDiscovery as default } from '../../lib/shared/cloudflare/domain-discovery.js';
