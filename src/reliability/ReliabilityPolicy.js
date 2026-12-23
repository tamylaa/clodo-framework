/**
 * ReliabilityPolicy — critical paths, best-effort side effects, and compensation.
 *
 * Encodes the lesson from a production incident: a webhook handler returned 500s
 * on events it had already accepted, because a KV deduplication write hit a quota
 * limit. A *best-effort side effect* was allowed to fail a *critical path*. The
 * dedup marker was a safety enhancement; the acknowledgement was the contract.
 *
 * Provisioning has the identical shape. Creating a D1 database is critical.
 * Writing the audit record about having created it is not. Without an explicit
 * distinction, every step is implicitly critical and the whole operation is only
 * as available as its least important part.
 *
 * Usage:
 *
 *   const op = new ReliabilityPolicy({ name: 'provision-service' });
 *   const db = await op.critical('create-d1', () => api.createD1Database(acc, name), {
 *     compensate: (created) => api.deleteD1Database(acc, created.uuid)
 *   });
 *   await op.bestEffort('audit', () => auditor.logAuditEvent('provisioned', name));
 *   return op.summary();
 *
 * A failing `critical` step runs every compensation registered so far, in reverse
 * order, then throws. A failing `bestEffort` step is recorded and execution continues.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [D1, D8].
 */

import { RetryPolicy } from './RetryPolicy.js';

/** Step kinds. */
export const CRITICAL = 'critical';
export const BEST_EFFORT = 'best-effort';

/**
 * Raised when a critical step fails. Carries the compensation outcome so a caller
 * can tell "rolled back cleanly" from "rolled back partially" — the difference
 * between an incident and a much worse incident.
 */
export class CriticalStepError extends Error {
  /**
   * @param {string} operation
   * @param {string} step
   * @param {Error} cause
   * @param {Object} compensation - { attempted, succeeded, failed }
   */
  constructor(operation, step, cause, compensation) {
    const compensationNote = compensation.attempted === 0
      ? 'no compensating actions were registered'
      : `${compensation.succeeded.length}/${compensation.attempted} compensating action(s) succeeded`;

    super(`${operation}: critical step '${step}' failed (${compensationNote}): ${cause?.message ?? 'unknown error'}`);
    this.name = 'CriticalStepError';
    this.code = 'CRITICAL_STEP_FAILED';
    this.operation = operation;
    this.step = step;
    this.cause = cause;
    this.compensation = compensation;
    /**
     * True when compensation was registered but did not fully succeed — the system
     * is in a partially-changed state and needs human attention.
     */
    this.requiresManualIntervention = compensation.failed.length > 0;
  }
}

/**
 * Tracks one logical operation composed of critical and best-effort steps.
 */
export class ReliabilityPolicy {
  /**
   * @param {Object} [options]
   * @param {string} [options.name='operation'] - Operation name, used in errors and events
   * @param {string} [options.correlationId] - Carried on every emitted event
   * @param {(event:Object) => void} [options.onEvent] - Structured event sink
   * @param {RetryPolicy} [options.retryPolicy] - Default retry for steps that opt in
   */
  constructor(options = {}) {
    this.name = options.name ?? 'operation';
    this.correlationId = options.correlationId ?? `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.onEvent = options.onEvent ?? null;
    this.retryPolicy = options.retryPolicy ?? null;

    /** @type {Array<Object>} Ordered record of every step attempted. */
    this.steps = [];
    /** @type {Array<{step:string, fn:Function}>} LIFO stack of compensating actions. */
    this._compensations = [];
    this._startedAt = Date.now();
  }

  /** @private */
  _emit(type, payload) {
    if (!this.onEvent) return;
    try {
      this.onEvent({
        type,
        operation: this.name,
        correlationId: this.correlationId,
        timestamp: new Date().toISOString(),
        ...payload
      });
    } catch {
      // An observability sink must never be able to fail the operation it observes.
      // This is the same principle the whole module exists to enforce.
    }
  }

  /** @private */
  async _run(kind, step, fn, options = {}) {
    const startedAt = Date.now();
    this._emit('step:start', { step, kind });

    const retry = options.retry === true
      ? (this.retryPolicy ?? new RetryPolicy())
      : (options.retry instanceof RetryPolicy ? options.retry : null);

    try {
      const value = retry
        ? await retry.execute(() => fn(), { operation: `${this.name}:${step}` })
        : await fn();

      const record = {
        step,
        kind,
        ok: true,
        value,
        durationMs: Date.now() - startedAt
      };
      this.steps.push(record);
      this._emit('step:success', { step, kind, durationMs: record.durationMs });

      if (kind === CRITICAL && typeof options.compensate === 'function') {
        this._compensations.push({ step, fn: () => options.compensate(value) });
      }

      return value;
    } catch (error) {
      const record = {
        step,
        kind,
        ok: false,
        error,
        durationMs: Date.now() - startedAt
      };
      this.steps.push(record);
      this._emit('step:failure', {
        step,
        kind,
        durationMs: record.durationMs,
        error: error?.message ?? String(error)
      });
      throw error;
    }
  }

  /**
   * Run a step the operation cannot succeed without.
   *
   * On failure: every compensation registered so far runs in reverse order, then a
   * {@link CriticalStepError} is thrown.
   *
   * @param {string} step - Short step name
   * @param {() => Promise<*>} fn
   * @param {Object} [options]
   * @param {(value:*) => Promise<*>} [options.compensate] - Undo action, given this step's result
   * @param {boolean|RetryPolicy} [options.retry] - Retry this step
   * @returns {Promise<*>} The step's resolved value
   * @throws {CriticalStepError}
   */
  async critical(step, fn, options = {}) {
    try {
      return await this._run(CRITICAL, step, fn, options);
    } catch (error) {
      const compensation = await this.compensate();
      throw new CriticalStepError(this.name, step, error, compensation);
    }
  }

  /**
   * Run a side effect whose failure must not fail the operation.
   *
   * Never throws. The failure is recorded, emitted, and returned.
   *
   * @param {string} step
   * @param {() => Promise<*>} fn
   * @param {Object} [options]
   * @param {boolean|RetryPolicy} [options.retry]
   * @param {*} [options.fallback] - Value to return when the step fails
   * @returns {Promise<{ok:boolean, value:*, error:*}>}
   */
  async bestEffort(step, fn, options = {}) {
    try {
      const value = await this._run(BEST_EFFORT, step, fn, options);
      return { ok: true, value, error: null };
    } catch (error) {
      return { ok: false, value: options.fallback ?? null, error };
    }
  }

  /**
   * Register a compensating action without running a step now.
   * Useful when the undo information comes from somewhere other than a step result.
   *
   * @param {string} step
   * @param {() => Promise<*>} fn
   */
  addCompensation(step, fn) {
    this._compensations.push({ step, fn });
  }

  /**
   * Run all registered compensations in reverse order.
   *
   * Every compensation is attempted even if an earlier one fails — stopping early
   * would strand resources that a later action could still have cleaned up.
   *
   * @returns {Promise<{attempted:number, succeeded:string[], failed:Array<{step:string, error:*}>}>}
   */
  async compensate() {
    const pending = this._compensations.splice(0).reverse();
    const succeeded = [];
    const failed = [];

    if (pending.length > 0) {
      this._emit('compensation:start', { count: pending.length });
    }

    for (const { step, fn } of pending) {
      try {
        await fn();
        succeeded.push(step);
        this._emit('compensation:success', { step });
      } catch (error) {
        failed.push({ step, error });
        this._emit('compensation:failure', { step, error: error?.message ?? String(error) });
      }
    }

    return { attempted: pending.length, succeeded, failed };
  }

  /**
   * Discard registered compensations. Call once the operation has committed and
   * undoing it would be wrong.
   */
  commit() {
    this._compensations.length = 0;
    this._emit('operation:commit', { steps: this.steps.length });
  }

  /**
   * Structured result for the whole operation.
   * @returns {Object}
   */
  summary() {
    const failures = this.steps.filter((s) => !s.ok);
    return {
      operation: this.name,
      correlationId: this.correlationId,
      durationMs: Date.now() - this._startedAt,
      // The operation is ok when no *critical* step failed. Best-effort failures are
      // reported but do not change the verdict — that is the entire point.
      ok: failures.every((s) => s.kind === BEST_EFFORT),
      steps: this.steps.map(({ step, kind, ok, durationMs, error }) => ({
        step, kind, ok, durationMs, error: error?.message ?? null
      })),
      degraded: failures.filter((s) => s.kind === BEST_EFFORT).map((s) => s.step),
      failed: failures.filter((s) => s.kind === CRITICAL).map((s) => s.step),
      pendingCompensations: this._compensations.length
    };
  }
}

export default ReliabilityPolicy;
