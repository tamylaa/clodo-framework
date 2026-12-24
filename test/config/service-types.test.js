/**
 * The CLI and the programmatic API must agree on what a service type is.
 *
 * Measured 2026-12-24: the list lived in four places and they had drifted.
 * `clodo-service list-types` advertised data-service, auth-service,
 * content-service, api-gateway and generic; `service-schema-config.js`, which
 * backs `validateServicePayload`, listed ten different names sharing only
 * data-service and generic with it. So three of the five types the CLI
 * advertises were rejected by the programmatic API:
 *
 *   validateServicePayload({ serviceType: 'auth-service', ... })
 *   -> Invalid serviceType. Expected one of: api-service, data-service, worker, ...
 *
 * while `ai-worker` validated and then met no generator that knew it.
 */

import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { SERVICE_TYPES, SERVICE_TYPE_FEATURES, isSupportedServiceType } from '../../src/config/service-types.js';
import { validateServicePayload, VALID_SERVICE_TYPES } from '../../src/validation/payloadValidation.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('service types agree across the CLI and the programmatic API', () => {
  it('has at least the five documented types', () => {
    expect(SERVICE_TYPES).toEqual([
      'data-service',
      'auth-service',
      'content-service',
      'api-gateway',
      'generic',
    ]);
  });

  it('accepts every supported type in validateServicePayload', () => {
    const rejected = SERVICE_TYPES.filter((serviceType) => {
      const result = validateServicePayload({
        serviceName: 'probe',
        serviceType,
        domain: 'api.example.com',
      });
      return !result.valid;
    });

    expect(rejected).toEqual([]);
  });

  it('lists every supported type in VALID_SERVICE_TYPES', () => {
    const accepted = new Set(VALID_SERVICE_TYPES());
    const missing = SERVICE_TYPES.filter((t) => !accepted.has(t));

    expect(missing).toEqual([]);
  });

  it('gives every supported type at least one advertised feature', () => {
    for (const serviceType of SERVICE_TYPES) {
      expect(Array.isArray(SERVICE_TYPE_FEATURES[serviceType])).toBe(true);
      expect(SERVICE_TYPE_FEATURES[serviceType].length).toBeGreaterThan(0);
    }
  });

  it('does not claim support for a type the generators do not know', () => {
    expect(isSupportedServiceType('static-site')).toBe(false);
    expect(isSupportedServiceType('ai-worker')).toBe(false);
    expect(isSupportedServiceType('')).toBe(false);
  });

  it('is the only copy of the list in the CLI', () => {
    // list-types hardcoded its own copy; it now reads SERVICE_TYPE_FEATURES.
    const cli = readFileSync(path.join(repoRoot, 'cli', 'clodo-service.js'), 'utf8');

    expect(cli).toContain('SERVICE_TYPE_FEATURES');
    expect(cli).not.toContain("'auth-service': [");
  });
});
