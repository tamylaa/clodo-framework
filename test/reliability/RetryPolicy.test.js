/**
 * RetryPolicy tests [D2]
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md
 */

import { describe, it, expect, jest } from '@jest/globals';
import {
  RetryPolicy,
  RetryExhaustedError,
  classifyRetryability,
  computeBackoff,
  withRetry,
  TRANSIENT,
  PERMANENT
} from '../../src/reliability/RetryPolicy.js';

/** A policy that never actually waits, so tests stay fast and deterministic. */
const instant = (overrides = {}) => new RetryPolicy({
  sleep: async () => {},
  random: () => 0.5,
  ...overrides
});

describe('classifyRetryability', () => {
  it.each([
    ['429 rate limited', { status: 429 }, TRANSIENT],
    ['500 server error', { status: 500 }, TRANSIENT],
    ['502 bad gateway', { status: 502 }, TRANSIENT],
    ['503 unavailable', { status: 503 }, TRANSIENT],
    ['504 gateway timeout', { status: 504 }, TRANSIENT],
    ['408 request timeout', { status: 408 }, TRANSIENT],
    ['400 bad request', { status: 400 }, PERMANENT],
    ['401 unauthorized', { status: 401 }, PERMANENT],
    ['403 forbidden', { status: 403 }, PERMANENT],
    ['404 not found', { status: 404 }, PERMANENT],
    ['409 conflict', { status: 409 }, PERMANENT],
    ['422 unprocessable', { status: 422 }, PERMANENT]
  ])('classifies %s as %s', (_label, error, expected) => {
    expect(classifyRetryability(error)).toBe(expected);
  });

  it('reads the status out of a Cloudflare-style stringified message', () => {
    // src/utils/cloudflare/api.js throws `Cloudflare API error: ... (403)`
    const error = new Error('Cloudflare API permission denied (403). Your API token lacks D1 permissions.');
    expect(classifyRetryability(error)).toBe(PERMANENT);
  });

  it('treats a 429 embedded in a message as transient', () => {
    expect(classifyRetryability(new Error('Cloudflare API error: rate limited (429)'))).toBe(TRANSIENT);
  });

  it.each([
    ['ECONNRESET', TRANSIENT],
    ['ETIMEDOUT', TRANSIENT],
    ['EAI_AGAIN', TRANSIENT],
    ['UND_ERR_CONNECT_TIMEOUT', TRANSIENT]
  ])('classifies network code %s as %s', (code, expected) => {
    expect(classifyRetryability(Object.assign(new Error('net'), { code }))).toBe(expected);
  });

  it('classifies abort and timeout errors as transient', () => {
    expect(classifyRetryability(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(TRANSIENT);
    expect(classifyRetryability(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe(TRANSIENT);
  });

  it('prefers a permanent verdict when a message mixes signals', () => {
    // "authentication ... timed out" must not be read as a retryable timeout.
    expect(classifyRetryability(new Error('authentication failed: request timed out'))).toBe(PERMANENT);
  });

  it('defaults unrecognised errors to permanent', () => {
    // Retrying something nobody understands wastes time and can duplicate side effects.
    expect(classifyRetryability(new Error('something entirely novel'))).toBe(PERMANENT);
    expect(classifyRetryability(null)).toBe(PERMANENT);
  });

  it('honours "already exists" as permanent', () => {
    expect(classifyRetryability(new Error('A database with that name already exists'))).toBe(PERMANENT);
  });
});

describe('computeBackoff', () => {
  it('grows exponentially when jitter is disabled', () => {
    const opts = { baseDelayMs: 100, maxDelayMs: 10000, jitter: false };
    expect(computeBackoff(1, opts)).toBe(100);
    expect(computeBackoff(2, opts)).toBe(200);
    expect(computeBackoff(3, opts)).toBe(400);
    expect(computeBackoff(4, opts)).toBe(800);
  });

  it('caps at maxDelayMs', () => {
    const opts = { baseDelayMs: 1000, maxDelayMs: 3000, jitter: false };
    expect(computeBackoff(10, opts)).toBe(3000);
  });

  it('applies full jitter within [0, exponential]', () => {
    const opts = { baseDelayMs: 100, maxDelayMs: 10000, jitter: true };
    expect(computeBackoff(3, { ...opts, random: () => 0 })).toBe(0);
    expect(computeBackoff(3, { ...opts, random: () => 0.999 })).toBeLessThanOrEqual(400);
    expect(computeBackoff(3, { ...opts, random: () => 0.5 })).toBe(200);
  });

  it('spreads concurrent retries rather than aligning them', () => {
    // Lockstep retries reproduce the overload that caused the failure.
    const opts = { baseDelayMs: 100, maxDelayMs: 10000, jitter: true };
    const delays = new Set(Array.from({ length: 50 }, () => computeBackoff(4, opts)));
    expect(delays.size).toBeGreaterThan(5);
  });
});

describe('RetryPolicy.execute', () => {
  it('returns the value on first success without sleeping', async () => {
    const sleep = jest.fn(async () => {});
    const policy = instant({ sleep });
    const result = await policy.execute(async () => 'ok');

    expect(result).toBe('ok');
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries a transient failure and then succeeds', async () => {
    let attempts = 0;
    const result = await instant({ maxAttempts: 3 }).execute(async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error('boom'), { status: 503 });
      return 'recovered';
    });

    expect(result).toBe('recovered');
    expect(attempts).toBe(3);
  });

  it('does NOT retry a permanent failure', async () => {
    let attempts = 0;
    const permission = Object.assign(new Error('permission denied'), { status: 403 });

    await expect(instant({ maxAttempts: 5 }).execute(async () => {
      attempts += 1;
      throw permission;
    })).rejects.toThrow('permission denied');

    // The specific defect this replaces: ad-hoc loops retried 403s three times,
    // turning an instant actionable failure into a slow confusing one.
    expect(attempts).toBe(1);
  });

  it('rethrows the ORIGINAL error for permanent failures', async () => {
    const original = Object.assign(new Error('permission denied'), { status: 403, code: 'CF_FORBIDDEN' });
    // Callers must keep the original type, code and remediation text.
    await expect(instant().execute(async () => { throw original; })).rejects.toBe(original);
  });

  it('throws RetryExhaustedError after exhausting attempts', async () => {
    const policy = instant({ maxAttempts: 3 });
    let attempts = 0;

    const promise = policy.execute(async () => {
      attempts += 1;
      throw Object.assign(new Error('still down'), { status: 503 });
    }, { operation: 'create-d1' });

    await expect(promise).rejects.toThrow(RetryExhaustedError);
    expect(attempts).toBe(3);

    await policy.execute(async () => 'x').catch(() => {});
    try {
      await instant({ maxAttempts: 2 }).execute(async () => {
        throw Object.assign(new Error('still down'), { status: 503 });
      }, { operation: 'create-d1' });
    } catch (error) {
      expect(error.code).toBe('RETRY_EXHAUSTED');
      expect(error.operation).toBe('create-d1');
      expect(error.attempts).toBe(2);
      expect(error.lastError.message).toBe('still down');
    }
  });

  it('sleeps between attempts with growing backoff', async () => {
    const delays = [];
    const policy = new RetryPolicy({
      maxAttempts: 4,
      baseDelayMs: 100,
      jitter: false,
      sleep: async (ms) => { delays.push(ms); }
    });

    await policy.execute(async () => {
      throw Object.assign(new Error('down'), { status: 503 });
    }).catch(() => {});

    expect(delays).toEqual([100, 200, 400]);
  });

  it('does not sleep after the final attempt', async () => {
    const delays = [];
    const policy = new RetryPolicy({
      maxAttempts: 2,
      baseDelayMs: 50,
      jitter: false,
      sleep: async (ms) => { delays.push(ms); }
    });

    await policy.execute(async () => {
      throw Object.assign(new Error('down'), { status: 503 });
    }).catch(() => {});

    expect(delays).toHaveLength(1);
  });

  it('emits observability events for each decision', async () => {
    const events = [];
    const policy = instant({ maxAttempts: 2, onRetry: (e) => events.push(e) });

    await policy.execute(async () => {
      throw Object.assign(new Error('down'), { status: 503 });
    }, { operation: 'provision' }).catch(() => {});

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ operation: 'provision', attempt: 1, classification: TRANSIENT, willRetry: true });
    expect(events[1]).toMatchObject({ attempt: 2, willRetry: false });
  });

  it('accepts a custom classifier', async () => {
    let attempts = 0;
    const policy = instant({
      maxAttempts: 3,
      classify: () => TRANSIENT // treat everything as retryable
    });

    await policy.execute(async () => {
      attempts += 1;
      throw new Error('normally permanent');
    }).catch(() => {});

    expect(attempts).toBe(3);
  });

  it('passes the attempt number to the callback', async () => {
    const seen = [];
    await instant({ maxAttempts: 3 }).execute(async (attempt) => {
      seen.push(attempt);
      if (attempt < 3) throw Object.assign(new Error('x'), { status: 503 });
      return 'done';
    });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('treats maxAttempts below 1 as a single attempt', async () => {
    let attempts = 0;
    await instant({ maxAttempts: 0 }).execute(async () => {
      attempts += 1;
      throw Object.assign(new Error('x'), { status: 503 });
    }).catch(() => {});
    expect(attempts).toBe(1);
  });
});

describe('withRetry', () => {
  it('wraps a one-off call', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts += 1;
      if (attempts < 2) throw Object.assign(new Error('x'), { status: 503 });
      return 'ok';
    }, { operation: 'one-off', sleep: async () => {} });

    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });
});
