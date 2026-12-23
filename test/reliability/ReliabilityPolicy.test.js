/**
 * ReliabilityPolicy tests [D1]
 *
 * The first describe block encodes the production incident this module exists to
 * prevent, so a regression is caught as a named test rather than as an outage.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md
 */

import { describe, it, expect, jest } from '@jest/globals';
import {
  ReliabilityPolicy,
  CriticalStepError,
  CRITICAL,
  BEST_EFFORT
} from '../../src/reliability/ReliabilityPolicy.js';
import { RetryPolicy } from '../../src/reliability/RetryPolicy.js';

describe('the incident this module encodes', () => {
  it('a failing dedup store must not fail an accepted webhook [D4 precursor]', async () => {
    // Production: the webhook handler returned 500 on events it had already
    // accepted, because the KV dedup write hit a quota limit. The dedup marker is
    // a safety enhancement; the acknowledgement is the contract.
    const op = new ReliabilityPolicy({ name: 'webhook:products/update' });

    const processed = await op.critical('process-event', async () => 'processed');

    const dedup = await op.bestEffort('dedup-marker', async () => {
      throw new Error('KV put() limit exceeded');
    });

    expect(processed).toBe('processed');
    expect(dedup.ok).toBe(false);
    expect(dedup.error.message).toContain('KV put() limit exceeded');

    const summary = op.summary();
    // The operation succeeded — the acknowledgement stands.
    expect(summary.ok).toBe(true);
    // But the degradation is visible, not swallowed.
    expect(summary.degraded).toEqual(['dedup-marker']);
    expect(summary.failed).toEqual([]);
  });

  it('a failing audit write must not fail a completed provision [D8]', async () => {
    const op = new ReliabilityPolicy({ name: 'provision-service' });

    const db = await op.critical('create-d1', async () => ({ uuid: 'db-123' }));
    await op.bestEffort('audit-log', async () => { throw new Error('audit disk full'); });

    expect(db.uuid).toBe('db-123');
    expect(op.summary().ok).toBe(true);
  });
});

describe('critical steps', () => {
  it('returns the resolved value', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await expect(op.critical('step', async () => 42)).resolves.toBe(42);
  });

  it('throws CriticalStepError on failure', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await expect(op.critical('step', async () => { throw new Error('nope'); }))
      .rejects.toThrow(CriticalStepError);
  });

  it('preserves the original error as the cause', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    const original = new Error('underlying');
    try {
      await op.critical('step', async () => { throw original; });
      throw new Error('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(CriticalStepError);
      expect(error.cause).toBe(original);
      expect(error.step).toBe('step');
      expect(error.operation).toBe('op');
      expect(error.code).toBe('CRITICAL_STEP_FAILED');
    }
  });

  it('marks the operation as failed in the summary', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await op.critical('step', async () => { throw new Error('x'); }).catch(() => {});

    const summary = op.summary();
    expect(summary.ok).toBe(false);
    expect(summary.failed).toEqual(['step']);
  });
});

describe('compensation', () => {
  it('runs registered compensations in reverse order on critical failure', async () => {
    const order = [];
    const op = new ReliabilityPolicy({ name: 'provision' });

    await op.critical('create-d1', async () => 'db', { compensate: () => { order.push('undo-d1'); } });
    await op.critical('create-r2', async () => 'bucket', { compensate: () => { order.push('undo-r2'); } });
    await op.critical('create-kv', async () => { throw new Error('kv quota'); }).catch(() => {});

    // Reverse order: the most recent resource is torn down first.
    expect(order).toEqual(['undo-r2', 'undo-d1']);
  });

  it('passes each step result to its own compensation', async () => {
    const deleted = [];
    const op = new ReliabilityPolicy({ name: 'provision' });

    await op.critical('create-d1', async () => ({ uuid: 'db-1' }), {
      compensate: (created) => { deleted.push(created.uuid); }
    });
    await op.critical('fail', async () => { throw new Error('x'); }).catch(() => {});

    expect(deleted).toEqual(['db-1']);
  });

  it('attempts every compensation even when one fails', async () => {
    const attempted = [];
    const op = new ReliabilityPolicy({ name: 'provision' });

    await op.critical('a', async () => 1, { compensate: () => { attempted.push('a'); } });
    await op.critical('b', async () => 2, {
      compensate: () => { attempted.push('b'); throw new Error('undo-b failed'); }
    });
    await op.critical('c', async () => 3, { compensate: () => { attempted.push('c'); } });

    let caught;
    try {
      await op.critical('boom', async () => { throw new Error('x'); });
    } catch (error) {
      caught = error;
    }

    // Stopping early would strand resources a later action could still clean up.
    expect(attempted).toEqual(['c', 'b', 'a']);
    expect(caught.compensation.attempted).toBe(3);
    expect(caught.compensation.succeeded).toEqual(['c', 'a']);
    expect(caught.compensation.failed).toHaveLength(1);
    expect(caught.compensation.failed[0].step).toBe('b');
  });

  it('flags partial compensation as requiring manual intervention', async () => {
    const op = new ReliabilityPolicy({ name: 'provision' });
    await op.critical('a', async () => 1, {
      compensate: () => { throw new Error('cannot undo'); }
    });

    try {
      await op.critical('boom', async () => { throw new Error('x'); });
      throw new Error('expected throw');
    } catch (error) {
      // The difference between an incident and a much worse incident.
      expect(error.requiresManualIntervention).toBe(true);
      expect(error.message).toContain('0/1 compensating action(s) succeeded');
    }
  });

  it('reports cleanly when nothing needed compensating', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    try {
      await op.critical('boom', async () => { throw new Error('x'); });
      throw new Error('expected throw');
    } catch (error) {
      expect(error.requiresManualIntervention).toBe(false);
      expect(error.message).toContain('no compensating actions were registered');
    }
  });

  it('does not register compensation for a step that failed', async () => {
    const compensate = jest.fn();
    const op = new ReliabilityPolicy({ name: 'op' });

    await op.critical('a', async () => { throw new Error('x'); }, { compensate }).catch(() => {});

    // The step never produced a resource, so there is nothing to undo.
    expect(compensate).not.toHaveBeenCalled();
  });

  it('best-effort steps do not register compensations', async () => {
    const compensate = jest.fn();
    const op = new ReliabilityPolicy({ name: 'op' });

    await op.bestEffort('side', async () => 'v', { compensate });
    await op.compensate();

    expect(compensate).not.toHaveBeenCalled();
  });

  it('commit() discards pending compensations', async () => {
    const compensate = jest.fn();
    const op = new ReliabilityPolicy({ name: 'op' });

    await op.critical('a', async () => 1, { compensate });
    op.commit();
    const result = await op.compensate();

    expect(compensate).not.toHaveBeenCalled();
    expect(result.attempted).toBe(0);
    expect(op.summary().pendingCompensations).toBe(0);
  });

  it('addCompensation registers an undo without running a step', async () => {
    const order = [];
    const op = new ReliabilityPolicy({ name: 'op' });

    op.addCompensation('external-resource', () => { order.push('undone'); });
    await op.compensate();

    expect(order).toEqual(['undone']);
  });

  it('does not run the same compensation twice', async () => {
    const compensate = jest.fn();
    const op = new ReliabilityPolicy({ name: 'op' });

    await op.critical('a', async () => 1, { compensate });
    await op.compensate();
    await op.compensate();

    expect(compensate).toHaveBeenCalledTimes(1);
  });
});

describe('best-effort steps', () => {
  it('never throws', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await expect(op.bestEffort('side', async () => { throw new Error('x'); })).resolves.toBeDefined();
  });

  it('returns a fallback value on failure', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    const result = await op.bestEffort('side', async () => { throw new Error('x'); }, { fallback: 'default' });

    expect(result.ok).toBe(false);
    expect(result.value).toBe('default');
  });

  it('returns the real value on success', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    const result = await op.bestEffort('side', async () => 'real');

    expect(result).toMatchObject({ ok: true, value: 'real', error: null });
  });
});

describe('retry integration', () => {
  it('retries a step when asked', async () => {
    let attempts = 0;
    const op = new ReliabilityPolicy({
      name: 'op',
      retryPolicy: new RetryPolicy({ maxAttempts: 3, sleep: async () => {} })
    });

    const value = await op.critical('flaky', async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error('down'), { status: 503 });
      return 'ok';
    }, { retry: true });

    expect(value).toBe('ok');
    expect(attempts).toBe(3);
  });

  it('does not retry unless asked', async () => {
    let attempts = 0;
    const op = new ReliabilityPolicy({ name: 'op' });

    await op.critical('flaky', async () => {
      attempts += 1;
      throw Object.assign(new Error('down'), { status: 503 });
    }).catch(() => {});

    expect(attempts).toBe(1);
  });
});

describe('observability', () => {
  it('emits structured events with a correlation id', async () => {
    const events = [];
    const op = new ReliabilityPolicy({ name: 'provision', correlationId: 'corr-1', onEvent: (e) => events.push(e) });

    await op.critical('a', async () => 1);
    await op.bestEffort('b', async () => { throw new Error('x'); });

    const types = events.map((e) => e.type);
    expect(types).toContain('step:start');
    expect(types).toContain('step:success');
    expect(types).toContain('step:failure');
    expect(events.every((e) => e.correlationId === 'corr-1')).toBe(true);
    expect(events.every((e) => e.operation === 'provision')).toBe(true);
  });

  it('a throwing event sink cannot fail the operation', async () => {
    // The observability sink must never break what it observes — the same
    // principle the whole module enforces.
    const op = new ReliabilityPolicy({
      name: 'op',
      onEvent: () => { throw new Error('sink exploded'); }
    });

    await expect(op.critical('a', async () => 'fine')).resolves.toBe('fine');
  });

  it('generates a correlation id when none is supplied', () => {
    expect(new ReliabilityPolicy({ name: 'op' }).correlationId).toMatch(/^op-\d+-[a-z0-9]+$/);
  });
});

describe('summary', () => {
  it('records step kind, order and duration', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await op.critical('a', async () => 1);
    await op.bestEffort('b', async () => 2);

    const summary = op.summary();
    expect(summary.steps).toHaveLength(2);
    expect(summary.steps[0]).toMatchObject({ step: 'a', kind: CRITICAL, ok: true });
    expect(summary.steps[1]).toMatchObject({ step: 'b', kind: BEST_EFFORT, ok: true });
    expect(typeof summary.durationMs).toBe('number');
  });

  it('serialises errors as messages rather than Error objects', async () => {
    const op = new ReliabilityPolicy({ name: 'op' });
    await op.bestEffort('b', async () => { throw new Error('readable'); });

    expect(op.summary().steps[0].error).toBe('readable');
  });
});
