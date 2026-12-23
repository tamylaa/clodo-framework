/**
 * Reliability primitives.
 *
 * Extracted from a live production incident sequence rather than designed in the
 * abstract. See docs/RELIABILITY_PLAYBOOK.md for when to reach for each one, and
 * docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [D1-D9] for status.
 */

export {
  ReliabilityPolicy,
  CriticalStepError,
  CRITICAL,
  BEST_EFFORT
} from './ReliabilityPolicy.js';

export {
  RetryPolicy,
  RetryExhaustedError,
  classifyRetryability,
  computeBackoff,
  withRetry,
  TRANSIENT,
  PERMANENT
} from './RetryPolicy.js';
