/**
 * Stub Guard Tests
 *
 * Covers [B1] (the guard itself) and [B2] (every remaining critical-path stub
 * refuses to run in a production context instead of reporting false success).
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

import {
  assertNotStub,
  notImplemented,
  isProductionContext,
  ClodoStubError,
  ClodoNotImplementedError,
  CRITICAL_PATH_STUBS,
  _resetStubWarnings
} from '../../src/errors/stubGuard.js';
import { IntegrationError } from '../../src/errors/integrationErrors.js';

import { RollbackManager } from '../../src/deployment/rollback-manager.js';
import { ServiceCreator } from '../../src/service-management/ServiceCreator.js';

describe('isProductionContext', () => {
  it.each([
    ['production', true],
    ['', true],
    [undefined, true],
    ['staging', true],
    ['development', false],
    ['dev', false],
    ['test', false],
    ['local', false],
    ['ci', false],
    ['TEST', false]
  ])('NODE_ENV=%s -> production=%s', (nodeEnv, expected) => {
    expect(isProductionContext({ NODE_ENV: nodeEnv })).toBe(expected);
  });

  it('fails safe when NODE_ENV is absent entirely', () => {
    // A missing environment must be treated as production so a stub cannot slip
    // through in an environment nobody configured.
    expect(isProductionContext({})).toBe(true);
  });

  it('honours the CLODO_ALLOW_STUBS escape hatch in both directions', () => {
    expect(isProductionContext({ NODE_ENV: 'production', CLODO_ALLOW_STUBS: 'true' })).toBe(false);
    expect(isProductionContext({ NODE_ENV: 'production', CLODO_ALLOW_STUBS: '1' })).toBe(false);
    expect(isProductionContext({ NODE_ENV: 'test', CLODO_ALLOW_STUBS: 'false' })).toBe(true);
  });
});

describe('assertNotStub', () => {
  beforeEach(() => _resetStubWarnings());

  it('throws ClodoStubError in a production context', () => {
    expect(() => assertNotStub('Thing.method', { env: { NODE_ENV: 'production' } }))
      .toThrow(ClodoStubError);
  });

  it('carries a machine-readable code and the module name', () => {
    try {
      assertNotStub('Thing.method', { env: { NODE_ENV: 'production' }, taskId: 'B3' });
      throw new Error('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ClodoStubError);
      expect(error).toBeInstanceOf(IntegrationError);
      expect(error.code).toBe('STUB_IMPLEMENTATION_INVOKED');
      expect(error.moduleName).toBe('Thing.method');
      expect(error.taskId).toBe('B3');
      expect(error.message).toContain('B3');
    }
  });

  it('warns once per module in a development context instead of throwing', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => assertNotStub('Thing.method', { env: { NODE_ENV: 'test' } })).not.toThrow();
      expect(() => assertNotStub('Thing.method', { env: { NODE_ENV: 'test' } })).not.toThrow();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it('returns silently when the caller explicitly opts in', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => assertNotStub('Thing.method', {
        allowStub: true,
        env: { NODE_ENV: 'production' }
      })).not.toThrow();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('notImplemented', () => {
  it('always throws, regardless of environment', () => {
    expect(() => notImplemented('Thing.capability')).toThrow(ClodoNotImplementedError);
  });

  it('reports the tracking task and a supported alternative', () => {
    try {
      notImplemented('ProductionTester.runProductionTests', {
        taskId: 'B6',
        alternative: 'comprehensiveHealthCheck(url)'
      });
      throw new Error('expected throw');
    } catch (error) {
      expect(error.code).toBe('NOT_IMPLEMENTED');
      expect(error.message).toContain('B6');
      expect(error.message).toContain('comprehensiveHealthCheck(url)');
    }
  });
});

describe('critical-path stubs refuse to run in production [B2]', () => {
  const withProductionEnv = async (fn) => {
    const previous = process.env.NODE_ENV;
    const previousAllow = process.env.CLODO_ALLOW_STUBS;
    process.env.NODE_ENV = 'production';
    delete process.env.CLODO_ALLOW_STUBS;
    try {
      await fn();
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
      if (previousAllow !== undefined) process.env.CLODO_ALLOW_STUBS = previousAllow;
    }
  };

  it('RollbackManager.createRollbackPlan throws', async () => {
    await withProductionEnv(async () => {
      await expect(new RollbackManager().createRollbackPlan([])).rejects.toThrow(ClodoStubError);
    });
  });

  it('RollbackManager.executeRollback throws rather than reporting success', async () => {
    await withProductionEnv(async () => {
      await expect(new RollbackManager().executeRollback({ id: 'x' })).rejects.toThrow(ClodoStubError);
    });
  });

  it('ServiceCreator.createService throws', async () => {
    await withProductionEnv(async () => {
      await expect(new ServiceCreator().createService('generic', {})).rejects.toThrow(ClodoStubError);
    });
  });

  it('stubs never report success, even when explicitly allowed', async () => {
    // The previous implementations returned { success: true, completedActions: 0 } and
    // { created: true }. Reporting success for work that did not happen is the specific
    // failure mode this guard exists to prevent.
    const rollback = await new RollbackManager({ allowStub: true }).executeRollback({ id: 'x' });
    expect(rollback.success).toBe(false);
    expect(rollback.stub).toBe(true);

    const created = await new ServiceCreator({ allowStub: true }).createService('generic', {});
    expect(created.created).toBe(false);
    expect(created.stub).toBe(true);
  });
});

describe('CRITICAL_PATH_STUBS inventory', () => {
  it('is frozen so the allowlist cannot be mutated at runtime', () => {
    expect(Object.isFrozen(CRITICAL_PATH_STUBS)).toBe(true);
  });

  it('still lists the modules that remain stubbed', () => {
    expect(CRITICAL_PATH_STUBS).toEqual(expect.arrayContaining(['RollbackManager', 'ServiceCreator']));
  });
});

describe('previously-stubbed modules now expose their real implementations [B4]', () => {
  // Each of these was a stub that returned affirmative results for any input, and
  // lacked the very methods CrossDomainCoordinator calls on it.
  it('DeploymentValidator provides validateDeploymentReadiness', async () => {
    const { DeploymentValidator } = await import('../../src/deployment/validator.js');
    expect(typeof DeploymentValidator.prototype.validateDeploymentReadiness).toBe('function');
  });

  it('DeploymentAuditor provides logAuditEvent', async () => {
    const { DeploymentAuditor } = await import('../../src/deployment/auditor.js');
    expect(typeof DeploymentAuditor.prototype.logAuditEvent).toBe('function');
  });

  it('DomainDiscovery provides discoverDomainConfig', async () => {
    const { DomainDiscovery } = await import('../../src/cloudflare/domain-discovery.js');
    expect(typeof DomainDiscovery.prototype.discoverDomainConfig).toBe('function');
  });

  it('production-tester exposes both the suite runner and URL-scoped probes', async () => {
    const mod = await import('../../src/production-tester/index.js');
    expect(typeof mod.ProductionTester.prototype.runFullTestSuite).toBe('function');
    expect(typeof mod.quickHealthCheck).toBe('function');
    expect(typeof mod.comprehensiveHealthCheck).toBe('function');
  });
});
