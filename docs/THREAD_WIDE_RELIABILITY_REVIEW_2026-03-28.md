# Thread-Wide Reliability Review and Framework Validation (2026-03-28)

## 1) Why This Document Exists

This review captures lessons from the full chat sequence (not just the latest turns), including:

- prompt clarifications and scope shifts,
- live production debugging,
- concurrency and idempotency failures,
- fail-safe ordering fixes,
- smoke-vs-strict validation strategy,
- E2E flake hardening,
- commit slicing and rollback-safe release discipline.

The goal is to translate those real incidents into reusable framework-level improvements for clodo-framework.

## 2) Review Scope and Method

### Sources reviewed

- Chat-thread progression from initial failures through final deploy verification.
- Runtime behaviors observed on live workers (5xx/timeout/partial-failure patterns).
- Validation and test evolution during the incident response cycle.
- clodo-framework code, workflows, and test gates.

### Validation commands executed in clodo-framework

- npm run ci:validate
- npm run check:templates
- npm run lint
- npm run test:ci-core
- npm run test:integration
- npm run test:ci

## 3) Full Thread Narrative (Condensed)

### Phase A - Infrastructure and flake triage

- Large E2E and smoke instability surfaced.
- Some failures were test-harness fragility, some were real runtime faults.
- Important distinction: transient infra errors must not be treated as deterministic product defects.

### Phase B - Auth rotation failure analysis

- Rotation endpoint behavior showed partial-failure risk:
  - old key could become invalid,
  - rotate endpoint could fail,
  - user could be locked out.
- Core principle proven in production: fail-safe ordering for credential rotation.

### Phase C - Rotation path fix and live verification

- Order changed so new key lifecycle is safer.
- Redundant revocation path was removed.
- Integration tests adapted to updated DB behavior.
- Live checks validated expected contracts:
  - old key rejected after rotate,
  - new key usable,
  - rotate endpoint returns success.

### Phase D - Webhook 500 root cause and idempotency path

- Topic-specific failures persisted (products/update and app/uninstalled).
- Logs proved root cause was KV quota/write limit in dedup path.
- Critical principle established:
  - idempotency/dedup markers are safety enhancements,
  - but webhook ack path must remain non-fatal when dedup storage fails.

### Phase E - Webhook hardening and regression coverage

- Dedup get/put wrapped as best-effort.
- Handler continues to ack request on dedup-store failure.
- Dedicated regression test added for "KV put limit exceeded" behavior.

### Phase F - E2E hardening

- Cockpit navigation/load helper hardened for transient timeout/network-idle variance.
- Progressive-loading assertion made less brittle under non-deterministic render timing.
- Full E2E rerun returned clean fail list after hardening.

### Phase G - Smoke profile maturity

- k6 scenarios moved toward profile-aware behavior:
  - strict profile for deeper SLO validation,
  - smoke profile for safe production-adjacent checks.
- Topic scoping and VU controls reduced false incidents in shared environments.

### Phase H - Release discipline

- Changes split into focused commits by domain:
  - auth rotation,
  - k6/smoke controls,
  - E2E harness hardening,
  - webhook non-fatal dedup behavior.
- Live probes and smoke checks were used as release acceptance gates.

## 4) Reliability Principles Extracted From the Thread

1. Critical-path invariants first, side effects second.
   - Example: auth key insertion and validity contract before migration sync writes.

2. Idempotency should not create an availability cliff.
   - Dedup state storage failure must not force 500 for accepted webhook events.

3. Concurrency must be explicit and stateful.
   - Per-VU key continuity and bounded parallelism avoid test-induced false negatives.

4. Failure classification matters.
   - Distinguish transient infra faults from deterministic app regressions.

5. Verification should include live contract probes.
   - Unit and integration pass is necessary but not sufficient.

6. Rollback-safe change management is a feature.
   - Commit slicing by behavior domain is a reliability control, not a process preference.

## 5) Current Framework Validation Results (This Review Session)

### Gate status

- ci:validate: FAILED
  - Fails on template hygiene check for "example domain" content in edge-proxy template files.
- check:templates: FAILED (exit 1)
- lint: PASSED (exit 0)
- test:ci-core: PASSED
  - 15 suites passed, 201 tests passed.
- test:integration: PASSED
  - 5 suites passed, 26 passed, 2 skipped.
- test:ci: FAILED (exit 1)
  - 20 failed suites, 116 passed suites, 1 skipped.

### Failure classes observed in test:ci

- Missing test dependencies for nested project test suites (jsdom, @playwright/test, axe-core).
- Alias resolution failures in nested test sets (for example @/core/*).
- Generated-file path ENOENT failures in middleware and migration related tests.
- Behavioral regressions around wrangler config manager expectations.
- Programmatic feature parity integration failure for one feature combo.

### Additional quality signals

- Jest is force exiting in major runs.
- Debug logging remains in production code paths used by tests.
- Release workflow currently tolerates test failures with continue-on-error in release jobs.

## 6) Framework Maturity Gaps Mapped To Thread Lessons

### P0 - Release and gate integrity

- Remove continue-on-error from release test jobs.
- Make release depend on all critical validation jobs, not only one test lane.
- Add explicit "must pass" checks for template hygiene, packaged artifact, and ci test matrix.

### P0 - Critical path reliability primitives

- Add first-class "fail-safe ordering" utility for rotate/swap workflows.
- Add side-effect policy helpers:
  - critical operation,
  - best-effort replication,
  - compensating action.
- Add idempotency strategy package:
  - deterministic dedup keying,
  - non-fatal dedup fallback,
  - retry and observability hooks.

### P0 - Concurrency and timeout contracts

- Add shared concurrency guard abstractions for orchestrators and hook systems.
- Add bounded retry with jitter and reason-based retryability classification.
- Add watchdog behavior that reports phase and correlation id for timeouts.

### P1 - Test architecture robustness

- Separate framework tests from nested project tests in CI pipelines.
- Require deterministic fixture generation paths and cleanup policy.
- Add fail-only triage artifact per run.
- Replace force-exit defaults with open-handle detection in at least one required lane.

### P1 - CLI and library boundary enforcement

- Keep process.exit in CLI entry wrappers only.
- Ensure internal modules return typed results/errors for programmatic consumers.
- Introduce standardized framework error codes and remediation hints.

### P1 - Rollback realism

- Replace rollback manager stub with production-grade rollback planning and execution.
- Add rollback simulation tests with partial-failure scenarios.
- Add forward-fix vs rollback decision policy based on failure taxonomy.

### P1 - Feature governance

- Upgrade feature flags from in-memory toggles to environment-backed policy objects.
- Add owner, risk class, expiry date, and migration notes per flag.
- Add stale-flag detection and release-time expiry checks.

### P2 - Observability and operational intelligence

- Standardize structured logs for orchestration phases and retries.
- Emit operation timelines and critical counters for deploy, validate, rollback.
- Add post-deploy probe runner as framework primitive.

## 7) Comprehensive To-Do List (Execution Plan)

### Wave 1 - Safety Baseline (Week 1)

- [ ] Remove continue-on-error in release.yml test and cli-integration jobs.
- [ ] Make release job depend on test and cli-integration jobs.
- [ ] Fix template hygiene failures and enforce check:templates on PR and release.
- [ ] Add a required CI lane with --detectOpenHandles and no force-exit.

### Wave 2 - Reliability Core (Weeks 2-3)

- [ ] Implement a ReliabilityPolicy module with:
  - critical path execution,
  - best-effort side effects,
  - compensation callbacks,
  - structured event emission.
- [ ] Implement IdempotencyPolicy helpers for dedup keying and non-fatal fallback.
- [ ] Add RetryPolicy with backoff+jitter and transient/permanent classification.
- [ ] Integrate policies into deployment orchestration and service-generation paths.

### Wave 3 - Concurrency and rollback (Weeks 3-4)

- [ ] Add shared concurrency guards with queue depth and timeout controls.
- [ ] Replace rollback manager stub with real rollback strategy implementation.
- [ ] Add partial-failure replay tests and cross-domain rollback scenario tests.
- [ ] Add "deployment phase state machine" with explicit transition rules.

### Wave 4 - Validation and triage (Weeks 4-5)

- [ ] Create deterministic fail-only triage report artifact in CI.
- [ ] Split full test matrix:
  - framework core,
  - integration,
  - nested project tests,
  - nightly optional suites.
- [ ] Add pre-release smoke script that runs contract probes post-deploy.

### Wave 5 - Governance and cleanup (Weeks 5-6)

- [ ] Add flag metadata schema and validation.
- [ ] Remove debug console traces from production code paths.
- [ ] Normalize error messages and typo-level quality defects.
- [ ] Publish a reliability playbook aligned with this review.

## 8) Acceptance Criteria For "Top Notch" Reliability

- Release pipeline cannot publish when required test gates fail.
- Critical-path workflows remain available under side-effect store failures.
- Concurrency behavior is deterministic under configured bounds.
- Rollback path is test-validated, not stubbed.
- CI produces actionable fail-only triage artifacts automatically.
- Programmatic API behavior is stable without process-level exits in internal modules.
- Post-deploy live probes are part of the standard release acceptance checklist.

## 9) Suggested Next Validation Pass

Run this sequence after implementing Wave 1 and Wave 2:

1. npm run check:templates
2. npm run lint
3. npm run test:ci-core
4. npm run test:integration
5. npm run test:ci
6. npm run test:packaged-artifact
7. Run post-deploy probe script against a staging target

Expected outcome:

- zero release-gate bypasses,
- deterministic pass/fail output,
- no silent critical-path regressions,
- clear operational triage for any remaining failures.

## 10) V2 Deep-Dive Addendum (Additional Findings Beyond Initial Pass)

This section captures additional issues discovered in a second, slower pass focused on hidden correctness defects, runtime behavior mismatches, and reliability debt that can silently accumulate.

### A) Correctness defects and typo-level reliability erosion

Multiple warning/error paths contain typo defects in error variable names and strings (for example patterns like `error.mmessage`, `error.messsage`, malformed interpolation braces, and malformed path fragments in warnings). These defects reduce observability quality and can mislead triage when incidents happen.

Impact:

- degraded incident diagnostics,
- noisy or misleading logs,
- brittle tests that assert on message quality.

### B) Logging middleware latency calculation bug

Middleware logger sets `request._startTime`, but latency in postprocess reads from `response._startTime`. Unless the response object is manually decorated upstream, latency tends to collapse to near zero.

Impact:

- false latency telemetry,
- incorrect performance baselines,
- poor alert calibration.

### C) ModuleManager timeout lifecycle risk

Hook timeout uses `Promise.race` with `setTimeout`, but the timer is not explicitly cleared after success. At scale this can accumulate unnecessary timer churn. Hook isolation also uses a shallow spread context clone, which does not isolate nested mutable structures.

Impact:

- resource overhead under heavy hook traffic,
- accidental shared-state mutation across modules,
- non-deterministic behavior in concurrent execution paths.

### D) Rate limit guard production mismatch

The rate limiter advertises optional distributed backing but currently relies on in-memory buckets in the factory implementation. In multi-instance edge runtimes this creates best-effort local throttling, not global guarantees.

Impact:

- uneven enforcement across instances,
- burst leakage under scale-out,
- surprise behavior in production.

### E) Stub concentration in critical path modules

Additional explicit stubs exist in modules that are part of reliability-critical surfaces:

- domain discovery,
- deployment validator,
- rollback manager,
- deployment auditor,
- production tester,
- service creator compatibility wrappers.

Impact:

- architecture appears complete while behavior is partial,
- false confidence in failure handling depth,
- difficult root-cause attribution during high-pressure incidents.

### F) Gate masking in build scripts

Bundle check script currently allows a pass-through success path with shell fallback text (`|| echo 'Bundle check passed'`). This can hide real breakage and weaken confidence in prepublish integrity.

Impact:

- latent packaging defects,
- higher postpublish failure probability,
- reduced signal-to-noise in CI.

### G) Release workflow dependency gap

Release workflow tolerates failures in test jobs and release depends on only one lane. This means defect-containing builds can still proceed to publish.

Impact:

- regression escape risk,
- reliability debt externalized to downstream users,
- rollback pressure post-release.

### H) Test matrix contamination and environment coupling

The broad test lane mixes framework and nested project surfaces with different dependencies and aliases, generating many false-failure classes unrelated to core framework health.

Impact:

- unclear quality signals,
- expensive triage cycles,
- lower trust in red/green status.

## 11) Expanded Improvement Ideas (Newly Added)

### P0 Immediate hardening (new)

- [ ] Add a log-message lint/check step for malformed interpolation and known typo patterns.
- [ ] Fix logger latency propagation contract (carry start time via request/context and consume consistently).
- [ ] Convert bundle check to hard-fail semantics with no success-masking fallback.
- [ ] Make release depend on all mandatory quality lanes and remove tolerant test continuation.

### P1 Runtime reliability (new)

- [ ] Add timer cleanup in timeout-wrapped hook execution paths.
- [ ] Add deep-freeze or structured clone option for isolated hook contexts.
- [ ] Add distributed rate-limit strategy abstraction with explicit guarantees per backend (local, KV, DO).
- [ ] Add capability-level readiness checks that fail if critical modules remain stubbed in production mode.

### P1 Test architecture and signal quality (new)

- [ ] Split framework-only required lane from nested project compatibility lane.
- [ ] Add dependency contracts per lane (required vs optional test dependencies).
- [ ] Add "known external lane failures" classification so framework health remains visible.
- [ ] Add CI artifact that classifies failures by root-cause family (missing deps, alias mismatch, logic regression, flaky infra).

### P2 Governance and maintainability (new)

- [ ] Add "no debug traces" enforcement for production source paths.
- [ ] Add stub maturity index and release blocker threshold.
- [ ] Add architecture conformance tests to prevent accidental src/lib divergence.
- [ ] Add reliability scorecard trend in CI (gate integrity, deterministic tests, critical path coverage, observability quality).

## 12) Additional Acceptance Criteria (Deep-Dive)

- No critical-path stubs remain active in production release profiles.
- Logger latency reflects actual request duration (validated by integration tests).
- Hook timeout implementation does not leak timers under sustained parallel load.
- Rate-limiter behavior explicitly documents guarantee level and backend consistency model.
- Build and release scripts cannot convert failures into passing output via fallback echo paths.
- CI quality status distinguishes core framework health from optional downstream compatibility lanes.
