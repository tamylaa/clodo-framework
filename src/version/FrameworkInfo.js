/**
 * Framework Info Module
 * Provides version detection and framework information.
 *
 * Worker-safe: this module imports nothing from Node. It previously imported
 * `fs`, `path` and `url` to locate a package.json at runtime, which made
 * `@tamyla/clodo-framework/worker` — the entry point the generated templates
 * import — impossible to bundle for Cloudflare Workers. The version is a
 * build-time constant now (see ./version.js), so nothing needs to be read from
 * disk.
 *
 * `FrameworkInfo.getVersion()` reports the version of the *framework*. If you
 * need the version a consuming service declares in its own package.json, read
 * it in your own build or CLI code, where a filesystem exists.
 */

import { FRAMEWORK_VERSION, FRAMEWORK_NAME } from './version.js';

/**
 * Describe the host without assuming Node. In a Worker there is no `process`,
 * so every field is reported as 'unknown' rather than throwing.
 *
 * @returns {{runtime: string, node: string, platform: string, arch: string}}
 */
function describeRuntime() {
  const hasProcess = typeof process !== 'undefined' && process?.versions != null;
  if (!hasProcess) {
    return { runtime: 'worker', node: 'unknown', platform: 'unknown', arch: 'unknown' };
  }
  return {
    runtime: 'node',
    node: process.version ?? 'unknown',
    platform: process.platform ?? 'unknown',
    arch: process.arch ?? 'unknown'
  };
}

/**
 * Framework Information and Version Detection
 */
export class FrameworkInfo {

  /**
   * Get the framework version.
   *
   * @param {string} [_serviceRoot] - Accepted for backwards compatibility and
   *   ignored. Version resolution no longer touches the filesystem.
   * @returns {string} Framework version
   */
  static getVersion(_serviceRoot = null) {
    return FRAMEWORK_VERSION;
  }

  /**
   * Get detailed framework information
   * @param {string} [serviceRoot] - Accepted for backwards compatibility; ignored
   * @returns {Object} Framework information object
   */
  static getInfo(serviceRoot = null) {
    const version = this.getVersion(serviceRoot);

    return {
      name: FRAMEWORK_NAME,
      version: version,
      detected: version !== 'unknown',
      timestamp: new Date().toISOString(),
      environment: describeRuntime()
    };
  }

  /**
   * Check if the current version meets minimum requirements
   * @param {string} minVersion - Minimum required version
   * @param {string} [serviceRoot] - Accepted for backwards compatibility; ignored
   * @returns {boolean} True if version meets requirements
   */
  static meetsMinimumVersion(minVersion, serviceRoot = null) {
    const currentVersion = this.getVersion(serviceRoot);

    if (currentVersion === 'unknown') {
      return false;
    }

    try {
      const current = currentVersion.split('.').map(Number);
      const minimum = String(minVersion).split('.').map(Number);

      for (let i = 0; i < Math.max(current.length, minimum.length); i++) {
        const currentPart = current[i] || 0;
        const minimumPart = minimum[i] || 0;

        if (currentPart > minimumPart) return true;
        if (currentPart < minimumPart) return false;
      }

      return true; // versions are equal
    } catch {
      // No console here: this module loads inside a Worker, where a warning on
      // a comparison failure is noise the caller cannot act on.
      return false;
    }
  }
}
