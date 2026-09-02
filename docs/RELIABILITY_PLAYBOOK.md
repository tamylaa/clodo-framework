# Reliability Playbook

**Status:** partial — covers the primitives shipped so far ([D1], [D2]).
Idempotency ([D4]), safe rotation ([D5]) and concurrency guards ([D6]) are pending.

Every rule here comes from a production incident, not from theory. Each section
names the incident so the rule can be re-examined if the situation changes.

Import from `@tamyla/clodo-framework/reliability`.

---

## 1. Classify every step: critical or best-effort

**Incident.** A webhook handler returned 500s on events it had already accepted,
because a KV deduplication write hit a quota limit. The dedup marker was a safety
enhancement; the acknowledgement was the contract. A best-effort side effect was
allowed to fail a critical path.

**Rule.** Every step in an operation is explicitly one or the other. Without the
distinction, every step is implicitly critical, and the operation is only as
available as its least important part.

```js
import { ReliabilityPolicy } from '@tamyla/clodo-framework/reliability';

const op = new ReliabilityPolicy({ name: 'provision-service', onEvent: logEvent });

// The operation cannot succeed without this.
const db = await op.critical('create-d1', () => api.createD1Database(accountId, name), {
  compensate: (created) => api.deleteD1Database(accountId, created.uuid)
});

// Useful, but its failure must not fail the provision.
await op.bestEffort('audit-log', () => auditor.logAuditEvent('provisioned', name));

op.commit();          // Success — discard the undo actions.
return op.summary();  // { ok, steps, degraded, failed, durationMs, correlationId }
```

`summary().ok` is true when no *critical* step failed. Best-effort failures appear
in `summary().degraded` — reported, never silently swallowed.

### Which is which?

| Critical | Best-effort |
| --- | --- |
| Creating the resource the caller asked for | Writing the audit record about it |
| Applying a database migration | Emitting a metric |
| Returning the acknowledgement a webhook contract promises | Storing the dedup marker |
| Uploading the worker script | Posting a deployment notification |

If you cannot say what breaks for the user when a step fails, it is best-effort.

---

## 2. Register compensation at the point of creation

**Rule.** A `critical` step that creates something registers its undo action in the
same call. Compensations run in reverse order when a later critical step fails.

Every compensation is attempted even if an earlier one throws — stopping early
strands resources that a later action could still have cleaned up.

```js
try {
  await op.critical('create-kv', () => api.createKVNamespace(accountId, name), {
    compensate: (ns) => api.deleteKVNamespace(accountId, ns.id)
  });
} catch (error) {
  // CriticalStepError
  if (error.requiresManualIntervention) {
    // Compensation was registered but did not fully succeed. The account is in a
    // partially-changed state — escalate rather than retry blindly.
  }
}
```

`error.compensation` carries `{ attempted, succeeded, failed }`. The difference
between "rolled back cleanly" and "rolled back partially" is the difference
between an incident and a much worse one — do not collapse it into a boolean.

Call `op.commit()` once the operation has succeeded and undoing it would be wrong.

---

## 3. Retry transient failures only, and jitter the backoff

**Incident.** Five independent ad-hoc retry loops existed across the codebase.
None jittered. Several retried a 403 from a token missing a permission three
times, turning an instant, actionable failure into a slow, confusing one.

**Rule.** Use `RetryPolicy`. Do not write a retry loop.

```js
import { RetryPolicy } from '@tamyla/clodo-framework/reliability';

const retry = new RetryPolicy({ maxAttempts: 3, baseDelayMs: 250 });
await retry.execute(() => api.createD1Database(accountId, name), { operation: 'create-d1' });
```

- **Transient** (retried): 408, 425, 429, 5xx, network codes (`ECONNRESET`,
  `ETIMEDOUT`, …), `AbortError`, `TimeoutError`.
- **Permanent** (never retried): 400, 401, 403, 404, 409, 422, and messages
  matching "permission denied", "already exists", "invalid token", "not found".

Unrecognised errors default to **permanent**. Retrying something nobody
understands wastes the caller's time and can duplicate side effects.

Permanent errors are rethrown **unwrapped**, so callers keep the original type,
code and remediation text. Only exhaustion produces `RetryExhaustedError`.

### Why full jitter

Delay is `random() * min(base * 2^(n-1), max)`. When several domains fail together
— the common case in a portfolio deploy — fixed backoff makes them retry in
lockstep and reproduce the overload that caused the failure.

### Retrying inside a policy step

```js
await op.critical('create-d1', () => api.createD1Database(accountId, name), {
  retry: true,           // uses the policy's retryPolicy, or a default
  compensate: (db) => api.deleteD1Database(accountId, db.uuid)
});
```

---

## 4. Observability must never fail the thing it observes

`ReliabilityPolicy` swallows exceptions thrown by its own `onEvent` sink. This is
the same principle as §1, applied to the module itself: a logging failure is not
a provisioning failure.

Events carry `{ type, operation, correlationId, timestamp, step, kind, durationMs }`.
Types: `step:start`, `step:success`, `step:failure`, `compensation:start`,
`compensation:success`, `compensation:failure`, `operation:commit`.

Pass a `correlationId` so one operation's events can be reassembled from logs.

---

## 5. Anti-patterns

| Do not | Because |
| --- | --- |
| Return `{ success: true }` from something that did nothing | See `docs/STUB_INVENTORY.md`. This is the defect the stub guard exists to prevent. |
| Write a bespoke retry loop | It will not jitter and will retry permanent errors. Use `RetryPolicy`. |
| Let a metric, log or audit write throw on a critical path | Wrap it in `bestEffort`. |
| Catch a critical failure and continue | If it is safe to continue, it was not critical. |
| Report `0ms` latency because a timer was missing | Report `unknown`. A confident wrong number is worse than an admitted gap ([F1]). |
| Leave a `setTimeout` uncleared after a `Promise.race` | Timers accumulate under load ([F3], [F4]). |

---

## 6. Reference

- Tasks and status: `docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md`
- Stub policy: `docs/STUB_INVENTORY.md`
- Release gates: `docs/CI_VALIDATION.md`
- Source: `src/reliability/`
