/**
 * Single source of truth for the framework version.
 *
 * Generated from package.json by `scripts/utilities/sync-version.js`, which runs
 * as part of `prebuild`. Do not edit the constant by hand — `npm run
 * check:version` fails the build when it drifts from package.json.
 *
 * Why a constant rather than reading package.json at runtime:
 *
 * `FrameworkInfo.getVersion()` used to call `readFileSync` to hunt for a
 * package.json in the consuming service and then in the framework itself. That
 * single import is why `@tamyla/clodo-framework/worker` — the entry point the
 * generated templates are told to use — pulled `fs`, `path` and `url` into a
 * Cloudflare Worker bundle, where none of them exist. The version is known at
 * build time, so reading it at runtime bought nothing and cost the Worker
 * target.
 *
 * It had also been wrong twice (see commits 5821c96, f9f11df, which hand-synced
 * `FRAMEWORK_VERSION` in src/index.js), because the value was duplicated.
 *
 * @module version
 */

/** @type {string} Framework version, synced from package.json at build time. */
export const FRAMEWORK_VERSION = '4.7.0';

/** @type {string} Package name as published. */
export const FRAMEWORK_NAME = '@tamyla/clodo-framework';

export default { FRAMEWORK_VERSION, FRAMEWORK_NAME };
