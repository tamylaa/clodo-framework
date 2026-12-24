/**
 * The service types the generators actually support, and what each one turns on.
 *
 * This list existed in four places and they had drifted apart. Measured
 * 2026-12-24:
 *
 *   - `clodo-service list-types` hardcoded five inline: data-service,
 *     auth-service, content-service, api-gateway, generic.
 *   - `service-schema-config.js`, which backs `validateServicePayload`, listed
 *     ten *different* ones, sharing only data-service and generic. So three of
 *     the five types the CLI advertises were rejected by the programmatic API
 *     (`Clodo.createService({ type: 'auth-service' })` failed validation),
 *     while `ai-worker` validated and then met no generator that knew it.
 *   - `config/validation-config.json` listed the CLI's five plus `static-site`.
 *   - `PackageJsonGenerator` branched on `'auth'` and `'static-site'`, neither
 *     of which any caller produces, so those branches had never run.
 *
 * Anything that needs the list reads it from here.
 *
 * @module config/service-types
 */

/**
 * Service type -> the features it advertises. Order is the order `list-types`
 * prints.
 *
 * @type {Readonly<Record<string, string[]>>}
 */
export const SERVICE_TYPE_FEATURES = Object.freeze({
  'data-service': ['Authentication', 'Authorization', 'File Storage', 'Search', 'Filtering', 'Pagination'],
  'auth-service': ['Authentication', 'Authorization', 'User Profiles', 'Email Notifications', 'Magic Link Auth'],
  'content-service': ['File Storage', 'Search', 'Filtering', 'Pagination', 'Caching'],
  'api-gateway': ['Authentication', 'Authorization', 'Rate Limiting', 'Caching', 'Monitoring'],
  'generic': ['Logging', 'Monitoring', 'Error Reporting']
});

/**
 * The type names, in the same order.
 *
 * @type {ReadonlyArray<string>}
 */
export const SERVICE_TYPES = Object.freeze(Object.keys(SERVICE_TYPE_FEATURES));

/**
 * Whether the generators know this type.
 *
 * @param {string} serviceType
 * @returns {boolean}
 */
export function isSupportedServiceType(serviceType) {
  return Object.prototype.hasOwnProperty.call(SERVICE_TYPE_FEATURES, serviceType);
}
