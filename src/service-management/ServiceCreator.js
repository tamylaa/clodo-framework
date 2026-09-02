/**
 * Service Creator — STUB (guarded)
 *
 * This module has never created a service. `createService()` returned
 * `{ type, config, created: true }` without writing a single file, while being
 * exported publicly from both `src/index.js` and `src/service-management/index.js`.
 *
 * Real service generation lives in `GenerationEngine` and its generator registry
 * (`src/service-management/generators/`), reached through `ServiceOrchestrator`.
 * Callers should use that path.
 *
 * Until [B7] decides between a real implementation and removal, this refuses to run
 * in a production context rather than reporting a creation that did not happen.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [B2, B7].
 */

import { assertNotStub } from '../errors/stubGuard.js';

const STUB_META = {
  taskId: 'B7',
  file: 'src/service-management/ServiceCreator.js',
  replacement: 'ServiceOrchestrator.createService() — src/service-management/ServiceOrchestrator.js'
};

export class ServiceCreator {
  constructor(options = {}) {
    this.options = options;
    this.allowStub = options.allowStub === true;
  }

  /**
   * @param {string} type - Service type
   * @param {Object} config - Service configuration
   * @returns {Promise<Object>} Result explicitly marked as having created nothing
   */
  async createService(type, config) {
    assertNotStub('ServiceCreator.createService', { allowStub: this.allowStub, ...STUB_META });
    return {
      type,
      config,
      created: false,
      stub: true,
      reason: 'ServiceCreator is a stub; no files were generated.'
    };
  }
}

export const createService = (type, config) => {
  const creator = new ServiceCreator();
  return creator.createService(type, config);
};

export default ServiceCreator;
