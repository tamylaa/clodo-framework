/**
 * RetryPolicy — bounded retry with exponential backoff and jitter.
 *
 * Replaces five independent ad-hoc retry loops (database-orchestrator,
 * multi-domain-orchestrator, ModuleManager, BaseGenerator, wrangler-deployer),
 * none of which jittered and several of which retried errors that could never
 * succeed — a 403 from a token missing a permission was retried three times,
 * turning an instant, actionable failure into a slow, confusing one.
 *
 * The classifier is table-driven so callers can extend it for their own error
 * shapes without forking the retry loop.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [D2, D3].
 */

/** Outcome classifications. */
export const TRANSIENT = 'transient';
export const PERMANENT = 'permanent';

/**
 * HTTP status codes worth retrying.
 * 429 (rate limited) and 5xx (server-side) can succeed on a later attempt.
 * Everything else — 400, 401, 403, 404, 409, 422 — describes a request that will
 * fail identically forever.
 */
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 507, 522, 524]);

/**
 * Node/undici network error codes that indicate a transient condition.
 */
const RETRYABLE_ERROR_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
  'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'
]);

/**
 * Message fragments that indicate a transient condition when no status or code
 * is available (several tools only surface a string).
 */
const RETRYABLE_MESSAGE_PATTERNS = [
  /\brate limit(ed)?\b/i,
  /\btoo many requests\b/i,
  /\btemporarily unavailable\b/i,
  /\bservice unavailable\b/i,
  /\btimed? ?out\b/i,
  /\bconnection reset\b/i,
  /\binternal server error\b/i,
  /\btry again\b/i
];

/**
 * Message fragments that are definitively permanent, checked before the
 * transient patterns so "authentication timed out" is not misread as transient.
 */
const PERMANENT_MESSAGE_PATTERNS = [
  /\bauthentication failed\b/i,
  /\bpermission denied\b/i,
  /\bunauthorized\b/i,
  /\bforbidden\b/i,
  /\binvalid (api )?token\b/i,
  /\balready exists\b/i,
  /\bnot found\b/i,
  /\bvalidation (failed|error)\b/i,
  /\bmalformed\b/i
];

/**
 * Extract an HTTP status code from the many shapes errors arrive in.
 * @param {*} error
 * @returns {number|null}
 */
function extractStatus(error) {
  if (!error || typeof error !== 'object') return null;
  const candidates = [error.status, error.statusCode, error.response?.status, error.cause?.status];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && candidate >= 100 && candidate < 600) return candidate;
  }
  // Cloudflare API errors are often stringified as "... (403)"
  if (typeof error.message === 'string') {
    const match = /\((\d{3})\)/.exec(error.message);
    if (match) {
      const parsed = Number(match[1]);
      if (parsed >= 100 && parsed < 600) return parsed;
    }
  }
  return null;
}

/**
 * Classify an error as transient (worth retrying) or permanent.
 *
 * Defaults to PERMANENT for anything unrecognised: retrying an error nobody
 * understands wastes the caller's time and can duplicate side effects. A caller
 * that knows better can pass its own classifier.
 *
 * @param {*} error
 * @returns {'transient'|'permanent'}
 */
export function classifyRetryability(error) {
  if (!error) return PERMANENT;

  if (error.name === 'AbortError' || error.name === 'TimeoutError') return TRANSIENT;

  const status = extractStatus(error);
  if (status !== null) {
    return RETRYABLE_STATUS.has(status) ? TRANSIENT : PERMANENT;
  }

  const code = error.code ?? error.cause?.code;
  if (typeof code === 'string') {
    if (RETRYABLE_ERROR_CODES.has(code)) return TRANSIENT;
    // A recognised-but-not-retryable code is a decision, not a fallthrough.
    if (code.startsWith('UND_ERR_') || code.startsWith('E')) return PERMANENT;
  }

  const message = typeof error.message === 'string' ? error.message : String(error ?? '');
  if (PERMANENT_MESSAGE_PATTERNS.some((re) => re.test(message))) return PERMANENT;
  if (RETRYABLE_MESSAGE_PATTERNS.some((re) => re.test(message))) return TRANSIENT;

  return PERMANENT;
}

/**
 * Compute the delay before a given attempt, with full jitter.
 *
 * Full jitter (random between 0 and the capped exponential value) rather than
 * fixed backoff: when several domains fail together — the common case in
 * portfolio deploys — fixed backoff makes them retry in lockstep and reproduce
 * the same overload that caused the failure.
 *
 * @param {number} attempt - 1-based attempt number that just failed
 * @param {Object} options
 * @param {number} options.baseDelayMs
 * @param {number} options.maxDelayMs
 * @param {boolean} options.jitter
 * @param {() => number} [options.random] - Injectable for deterministic tests
 * @returns {number} Delay in milliseconds
 */
export function computeBackoff(attempt, options = {}) {
  const {
    baseDelayMs = 250,
    maxDelayMs = 30000,
    jitter = true,
    random = Math.random
  } = options;

  const exponential = Math.min(baseDelayMs * Math.pow(2, Math.max(0, attempt - 1)), maxDelayMs);
  if (!jitter) return exponential;
  return Math.floor(random() * exponential);
}

/**
 * Error raised when every attempt has been exhausted.
 */
export class RetryExhaustedError extends Error {
  /**
   * @param {string} operation
   * @param {number} attempts
   * @param {Error} lastError
   */
  constructor(operation, attempts, lastError) {
    super(`${operation} failed after ${attempts} attempt(s): ${lastError?.message ?? 'unknown error'}`);
    this.name = 'RetryExhaustedError';
    this.code = 'RETRY_EXHAUSTED';
    this.operation = operation;
    this.attempts = attempts;
    this.cause = lastError;
    this.lastError = lastError;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A reusable retry configuration.
 */
export class RetryPolicy {
  /**
   * @param {Object} [options]
   * @param {number} [options.maxAttempts=3] - Total attempts, including the first
   * @param {number} [options.baseDelayMs=250]
   * @param {number} [options.maxDelayMs=30000]
   * @param {boolean} [options.jitter=true]
   * @param {(error:*) => string} [options.classify] - Custom classifier
   * @param {(event:Object) => void} [options.onRetry] - Observability hook
   * @param {(ms:number) => Promise<void>} [options.sleep] - Injectable for tests
   * @param {() => number} [options.random] - Injectable for tests
   */
  constructor(options = {}) {
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
    this.baseDelayMs = options.baseDelayMs ?? 250;
    this.maxDelayMs = options.maxDelayMs ?? 30000;
    this.jitter = options.jitter !== false;
    this.classify = options.classify ?? classifyRetryability;
    this.onRetry = options.onRetry ?? null;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
  }

  /**
   * Execute `fn`, retrying transient failures.
   *
   * @param {(attempt:number) => Promise<*>} fn
   * @param {Object} [context]
   * @param {string} [context.operation='operation'] - Name used in errors and events
   * @returns {Promise<*>} Whatever `fn` resolves to
   * @throws {RetryExhaustedError} when attempts are exhausted
   * @throws {*} the original error when classified permanent
   */
  async execute(fn, context = {}) {
    const operation = context.operation ?? 'operation';
    let lastError;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      try {
        return await fn(attempt);
      } catch (error) {
        lastError = error;
        const classification = this.classify(error);

        // A permanent error is surfaced immediately and unwrapped, so callers keep
        // the original error's type, code and remediation text.
        if (classification === PERMANENT) {
          if (this.onRetry) {
            this.onRetry({ operation, attempt, classification, error, willRetry: false, delayMs: 0 });
          }
          throw error;
        }

        const isLastAttempt = attempt === this.maxAttempts;
        const delayMs = isLastAttempt
          ? 0
          : computeBackoff(attempt, {
            baseDelayMs: this.baseDelayMs,
            maxDelayMs: this.maxDelayMs,
            jitter: this.jitter,
            random: this.random
          });

        if (this.onRetry) {
          this.onRetry({
            operation,
            attempt,
            classification,
            error,
            willRetry: !isLastAttempt,
            delayMs
          });
        }

        if (isLastAttempt) break;
        await this.sleep(delayMs);
      }
    }

    throw new RetryExhaustedError(operation, this.maxAttempts, lastError);
  }
}

/**
 * Convenience wrapper for a one-off retry without constructing a policy.
 * @param {Function} fn
 * @param {Object} [options] - RetryPolicy options plus `operation`
 * @returns {Promise<*>}
 */
export function withRetry(fn, options = {}) {
  const { operation, ...policyOptions } = options;
  return new RetryPolicy(policyOptions).execute(fn, { operation });
}

export default RetryPolicy;
