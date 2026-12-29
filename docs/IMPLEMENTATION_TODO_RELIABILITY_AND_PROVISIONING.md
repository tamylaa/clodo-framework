# Clodo Framework — Implementation TODO: Reliability Hardening & Remote Provisioning

**Created:** 2026-09-02
**Framework version at time of writing:** 4.6.1
**Status:** Ready for execution
**Owner:** _unassigned_

---

## 0. How To Use This Document

Every task below has:

- **ID** — stable reference (`A1`, `C4`, …) for commits and PRs. Use `feat(provisioning): ... [C4]`.
- **P** — priority. `P0` = blocks release integrity or a committed customer outcome. `P1` = material reliability/capability. `P2` = quality debt.
- **Effort** — S (< 0.5 day), M (0.5–2 days), L (2–5 days), XL (> 5 days). Estimates, not commitments.
- **Files** — verified paths and line anchors as of 4.6.1.
- **Acceptance** — the observable condition that closes the task. If it isn't observable, it isn't done.
- **Depends** — hard prerequisites only.

Do not start a workstream before its `Depends` are green. Waves are in §10.

---

## 1. Provenance — Where These Tasks Come From

| Source | Type | Contribution |
| --- | --- | --- |
| `docs/THREAD_WIDE_RELIABILITY_REVIEW_2026-03-28.md` | Incident-derived review from a live production debugging thread | Workstreams A, D, E, F |
| External consumer critique (Klaros self-hosted deployment, Sep 2026) | Adversarial review from a consumer with a real deadline | Workstream C |
| `RECOMMENDATIONS_REVIEW_5FEB2026.md`, `REAL_VS_THEORETICAL_ANALYSIS.md`, `ACTIONABLE_SUMMARY.md` | Consumer-request triage (clodo-application) | §13 re-ranking, Workstream G |
| `i-docs/FINAL_HONEST_VERDICT.md`, `HONEST_WRAPPER_ANALYSIS.md`, `ENTERPRISE_REFACTORING_GAP_ANALYSIS.md` | Recurring internal self-critique | Workstream B |
| `docs/strategic/CLODO_COMPREHENSIVE_STRATEGIC_OUTLOOK.md` | Strategy (Phase 1 generator → Phase 2 orchestrator) | Workstream C framing |
| Direct code verification, 2026-09-02 | Ground truth | All line anchors in §2 |

### 1.1 The through-line

Three independent reviews across five months (Feb, Mar, Sep 2026) converge on one finding:
**the architecture presents as complete while several reliability-critical paths are stubs.**
The Klaros critique is the first time that gap has a customer cost attached to it. This
document treats the two as one problem: *make the critical paths real, starting with the one
a customer is waiting on.*

---

## 2. Verified Baseline (2026-09-02)

Recorded so progress is measurable and so nobody re-litigates the premises.

| Signal | Measured state | Evidence |
| --- | --- | --- |
| Release gate | Bypassable — publish proceeds on red tests | `.github/workflows/release.yml:41`, `:65` (`continue-on-error: true`); `release` job declares `needs: test` only |
| Bundle check | Self-masking — failure prints success | `package.json` → `"check:bundle": "... || echo 'Bundle check passed'"`. The script itself correctly `process.exit(1)`s; only the npm script masks it |
| Template hygiene | **Currently failing** | `npm run check:templates` → `example domain` in `templates/edge-proxy/src/index.js` and `templates/edge-proxy/wrangler.toml` |
| Rollback | Stub that reports success without acting | `src/deployment/rollback-manager.js` — 35 lines, returns `{success:true, completedActions:0}` |
| Other critical-path stubs | 5 more | `src/deployment/auditor.js`, `src/deployment/validator.js`, `src/cloudflare/domain-discovery.js`, `src/production-tester/index.js`, `src/service-management/ServiceCreator.js` (23 lines) |
| Silent config extractors | 6 hardcoded returns on update/diagnose paths | `src/service-management/ServiceOrchestrator.js:761-766` — return `'generic'`, `'unknown'`, `'development'`, `null`, `null`, `[]` regardless of input |
| Provisioning via API | D1 + worker secrets only | `src/utils/cloudflare/api.js` has `createD1Database` (:292), `listD1Databases` (:265), `d1DatabaseExists` (:312), `getD1Database` (:327), `putWorkerSecret` (:251), `checkD1Permissions` (:91). **No** R2 / KV / Queues / script upload / D1 query / routes |
| Provisioning via instructions | R2, KV, D1 tell the human to run wrangler | `cli/commands/add.js:251-253`; `src/service-management/generators/config/WranglerTomlGenerator.js:130,141,150` |
| Deploy execution | Shells out — unusable in a Worker/web context | `src/deployment/wrangler-deployer.js:164` — `spawn('npx', …, {shell:true})` |
| Retry logic | 5+ independent ad-hoc implementations | `database-orchestrator.js:823`, `multi-domain-orchestrator.js:731`, `ModuleManager.js:165`, `BaseGenerator.js:207`, `wrangler-deployer.js:18` |
| Logger latency | Always ~0 | `src/middleware/factories.js:268` writes `request._startTime`; `:274` reads `response._startTime` |
| Rate limiting | In-memory only, advertised as pluggable | `src/middleware/factories.js:150` |
| Hook timeouts | Timer never cleared on success | `src/modules/ModuleManager.js:231,239` |
| Wrangler timeouts | Same defect class | `src/deployment/wrangler-deployer.js:203-208` |
| Debug output in `src/` | ~700 `console.log` / `console.debug` calls | `grep -rc` over `src/**/*.js` |
| Test isolation | Root-level generated services and `.tmp/` are collected by the default jest run | `jest.config.js` `testPathIgnorePatterns` omits `.tmp/`, `test-service/`, `test-api-service/`, `test-integration-service/` |
| Jest lifecycle | `forceExit: true` globally — open handles invisible | `jest.config.js` |
| Framework test suite | 122 test files under `test/` | `find test -name '*.test.js' -o -name '*.spec.js'` |

### 2.1 Correction to the external critique

The Klaros review states Clodo "doesn't manage D1 migrations" and has "no concept of deploy
this existing app to that account." **Both are partly wrong, and the wrong part is the
valuable part:**

- `src/database/database-orchestrator.js` (~900 lines) already performs cross-environment
  migrations with pre-migration backups, retry, dangerous-operation confirmation, and audit
  logging.
- `lib/shared/cloudflare/ops.js:318` already implements the exact pattern needed:
  *if `apiToken` + `accountId` are supplied, use the Cloudflare REST API; otherwise fall back
  to shelling out to wrangler.*

The remote-provisioning engine is **not missing — it is half-built and D1-only.**
Workstream C finishes it rather than starting it, which materially lowers the cost of the
single-click self-hosted outcome.

---

## 3. Workstream A — Release Gate Integrity (P0)

**Goal:** it becomes impossible to publish a known-broken artifact.
**Why first:** every other workstream's verification is worthless while the gate is advisory.

- [x] **A1** — Remove `continue-on-error: true` from the `test` job.
  **P0 · S ·** `.github/workflows/release.yml:41`
  **Acceptance:** a deliberately failing test on a scratch branch fails the `test` job.

- [x] **A2** — Remove `continue-on-error: true` from the `cli-integration-tests` job.
  **P0 · S ·** `.github/workflows/release.yml:65`
  **Acceptance:** as A1, for the CLI lane.

- [x] **A3** — Make `release` depend on every mandatory lane.
  **P0 · S ·** `.github/workflows/release.yml` — change `needs: test` to
  `needs: [test, cli-integration-tests, template-hygiene, packaged-artifact]`.
  **Acceptance:** the `release` job is skipped when any listed job fails.
  **Depends:** A1, A2, A5, A6.

- [x] **A4** — Convert `check:bundle` to hard-fail.
  **P0 · S ·** `package.json` — delete `|| echo 'Bundle check passed'`.
  **Acceptance:** `rm -rf dist && npm run check:bundle` exits non-zero.

- [x] **A5** — Fix the two template-hygiene failures and promote the check to a required job.
  **P0 · S ·** `templates/edge-proxy/src/index.js`, `templates/edge-proxy/wrangler.toml`;
  add a `template-hygiene` job to `release.yml`.
  **Acceptance:** `npm run check:templates` exits 0 and the job is required for release.

- [x] **A6** — Promote `test:packaged-artifact` from an inline release-job step to its own
  required job.
  **P0 · S ·** `.github/workflows/release.yml`
  **Acceptance:** packaged-artifact validation runs independently and can block release on its own.

- [x] **A7** — Audit every npm script for `|| echo` / `|| true` masking.
  **P0 · S ·** `package.json`
  **Acceptance:** `grep -E '\|\| (echo|true)' package.json` returns only intentional, commented
  cases. `analyze:bundle` and `docs` are known placeholder echoes — implement or delete them;
  do not leave them looking like checks.

- [x] **A8** — Add a `reliability-gates` fan-in job summarising all required lanes.
  **P1 · S ·** `.github/workflows/release.yml`
  **Acceptance:** one branch-protection rule (`reliability-gates`) suffices to guard `main`.

- [x] **A9** — Document the gate contract.
  **P1 · S ·** `docs/CI_VALIDATION.md`
  **Acceptance:** the doc lists each required lane, what it proves, and who may waive it (nobody).

---

## 4. Workstream B — De-Stub The Critical Path (P0)

**Goal:** no module in a reliability-critical position may silently succeed.
**Why:** a rollback returning `{success:true, completedActions:0}` is strictly worse than no
rollback — it turns a recoverable incident into a silent state divergence.

- [x] **B1** — Add a stub guard: `assertNotStub(moduleName)` that throws in production mode and
  warns in development.
  **P0 · M ·** new `src/errors/stubGuard.js`; export from `src/errors/index.js`
  **Acceptance:** invoking any remaining stub with `NODE_ENV=production` throws a typed
  `ClodoStubError` naming the module and its tracking task ID.

- [x] **B2** — Apply the guard to all six known stubs.
  **P0 · S ·** `src/deployment/rollback-manager.js`, `src/deployment/auditor.js`,
  `src/deployment/validator.js`, `src/cloudflare/domain-discovery.js`,
  `src/production-tester/index.js`, `src/service-management/ServiceCreator.js`
  **Acceptance:** a test asserts each throws under production mode.
  **Ship this before B3–B6** — it converts silent failure into loud failure in hours, whereas
  real implementations take weeks.
  **Depends:** B1.

- [ ] **B3** — Implement a real `RollbackManager`.
  **P0 · L ·** `src/deployment/rollback-manager.js`
  Scope: capture pre-deploy state (worker version id, D1 migration cursor, secret name set,
  binding manifest); build an ordered inverse-action plan; execute with per-action tracking;
  return partial-failure detail rather than a boolean.
  **Acceptance:** `executeRollback` returns `{ succeeded[], failed[], unrecoverable[] }`; a
  simulated mid-plan failure produces an accurate report and does not claim success.
  **Depends:** B1, D1, B4 (see risk R8 — state capture must exist before rollback can use it).

- [~] **B4** (partially done — see Progress Log) — Implement a real `DeploymentValidator` (pre-flight) and `DeploymentAuditor`
  (post-flight record).
  **P0 · L ·** `src/deployment/validator.js`, `src/deployment/auditor.js`
  **Acceptance:** the validator returns structured findings with severity + remediation hints;
  the auditor persists an immutable per-deployment record including phase timings and the
  rollback plan id.

- [ ] **B5** — Replace the six hardcoded config extractors.
  **P0 · M ·** `src/service-management/ServiceOrchestrator.js:761-766`
  **Acceptance:** each extractor reads real config; a round-trip test (generate → extract)
  recovers the original values. Where a value is genuinely absent, return `undefined` and let
  the caller decide — never a plausible-looking default.

- [ ] **B6** — Implement `production-tester` as a real post-deploy contract prober.
  **P1 · M ·** `src/production-tester/index.js`
  **Acceptance:** given a deployed URL it runs health, auth-contract and binding-reachability
  probes and returns pass/fail per probe.
  **Depends:** B1.

- [ ] **B7** — Implement or delete `ServiceCreator`.
  **P1 · M ·** `src/service-management/ServiceCreator.js`
  It is a 23-line stub reachable from `ServiceOrchestrator.generateWithLegacyCreator()` (:729).
  **Acceptance:** no code path can reach a stub creator.

- [x] **B8** — Publish a stub inventory with a release-blocking threshold.
  **P2 · S ·** new `docs/STUB_INVENTORY.md` + a CI check
  **Acceptance:** CI fails if a module on the critical-path allowlist regains stub status.
  **Depends:** B1.

---

## 5. Workstream C — Remote Provisioning Engine (P0, strategic)

**Goal:** Clodo can provision and deploy an **existing** service into a **third party's**
Cloudflare account, programmatically, without a shell.

**Why this is the high-value workstream:** it is simultaneously (a) the blocker for a named
consumer's single-click self-hosted feature, (b) Phase 2 of the strategic outlook pulled
forward, and (c) genuinely underserved — any SaaS doing per-customer Cloudflare deploys needs
it. The existing D1 + secrets API path proves the pattern; this generalizes it.

### 5.1 Complete the API surface

- [ ] **C1** — Add R2 operations: `createR2Bucket`, `listR2Buckets`, `r2BucketExists`, `getR2Bucket`.
  **P0 · M ·** `src/utils/cloudflare/api.js`
  **Acceptance:** unit tests against a mocked API; idempotent create (existing bucket → return
  it, do not error).

- [ ] **C2** — Add KV operations: `createKVNamespace`, `listKVNamespaces`, `kvNamespaceExists`,
  `getKVNamespace`.
  **P0 · M ·** same file · **Acceptance:** as C1.

- [ ] **C3** — Add Queues operations: `createQueue`, `listQueues`, `queueExists`, plus
  producer/consumer binding association.
  **P0 · M ·** same file
  **Acceptance:** as C1, including consumer attachment to a script.

- [ ] **C4** — Add worker script upload (multipart module upload with a binding manifest) plus
  `getWorkerScript` / `deleteWorkerScript`.
  **P0 · L ·** same file
  This is the piece that removes the `npx wrangler deploy` shell dependency.
  **Acceptance:** a built bundle + bindings manifest deploys via the API alone; integration test
  against a scratch account behind an env-var-gated lane.

- [ ] **C5** — Add D1 query execution (`d1Query`) so migrations can run over the API.
  **P0 · M ·** same file
  **Acceptance:** a multi-statement migration file applies via the API; errors surface the failing
  statement index.

- [ ] **C6** — Add routes / custom-domain operations: `createWorkerRoute`, `listWorkerRoutes`,
  `attachCustomDomain`.
  **P1 · M ·** same file
  **Acceptance:** route creation is idempotent and validates the zone belongs to the account.

- [ ] **C7** — Add Durable Object migration support (new / rename / delete class tags in the
  script upload manifest).
  **P1 · M ·** same file, coupled to C4
  **Acceptance:** a script with a new DO class deploys; a rename applies as a migration, not a
  drop-and-recreate.

- [ ] **C8** — Extend `checkD1Permissions` into a general `checkTokenCapabilities(required[])`
  preflight.
  **P0 · M ·** `src/utils/cloudflare/api.js:91`
  **Acceptance:** given a required-capability list (D1:Edit, R2:Edit, KV:Edit, Queues:Edit,
  Workers Scripts:Edit, Zone:Read) it returns a per-capability verdict with exact dashboard
  remediation text. This is what makes a customer's "paste your token" flow humane.

### 5.2 Separate *generate* from *provision + deploy*

The two are fused in the create flow, which is precisely why "deploy an existing app to a new
account" has no home in the CLI.

- [ ] **C9** — Define a `ProvisioningPlan` type: the declarative set of resources a service needs
  (D1 dbs, R2 buckets, KV namespaces, queues, DO classes, secrets, routes), derived from
  `wrangler.toml` / the service manifest.
  **P0 · M ·** new `src/provisioning/ProvisioningPlan.js`
  **Acceptance:** an existing mature service's config produces a complete, diffable plan.

- [ ] **C10** — Implement `Provisioner.plan(config, target)` → plan + diff against what already
  exists in the target account.
  **P0 · L ·** new `src/provisioning/Provisioner.js`
  **Acceptance:** re-running against a provisioned account yields an empty diff (idempotency).

- [ ] **C11** — Implement `Provisioner.apply(plan, { apiToken, accountId })` with per-resource
  status, using `ReliabilityPolicy` and `RetryPolicy`.
  **P0 · L ·** same file
  **Acceptance:** partial failure returns per-resource state plus a rollback plan; no
  `process.exit`, no discarded context.
  **Depends:** C1–C5, D1, D2, B3.

- [ ] **C12** — Add a `clodo-service provision` CLI command (plan / apply / `--dry-run`).
  **P0 · M ·** new `cli/commands/provision.js`; register in `cli/clodo-service.js`
  **Acceptance:** `--dry-run` prints the plan diff without mutating anything.
  **Depends:** C10.

- [ ] **C13** — Add `provisionServiceProgrammatic()` to the programmatic API.
  **P0 · S ·** new `src/programmatic/provisionService.js`; export from
  `src/programmatic/index.js`; add a `./provisioning` entry to `package.json` `exports`.
  **Acceptance:** a consumer can `import { provisionService } from '@tamyla/clodo-framework/provisioning'`
  and run the whole flow with no CLI and no shell.
  **Depends:** C11.

- [ ] **C14** — Replace the "print a wrangler command" instruction paths with real calls when
  credentials are present; keep the instruction as the no-credentials fallback.
  **P1 · M ·** `cli/commands/add.js:251-253`;
  `src/service-management/generators/config/WranglerTomlGenerator.js:130,141,150`
  **Acceptance:** with `apiToken` + `accountId` present, `clodo-service add kv` creates the
  namespace and writes the real id into config. Without them, behaviour is unchanged.
  **Depends:** C1–C3.

### 5.3 De-shell the execution path

- [ ] **C15** — Introduce an `ExecutionBackend` interface with two implementations:
  `WranglerCliBackend` (today's `spawn`) and `CloudflareApiBackend` (C1–C7).
  **P0 · L ·** new `src/deployment/backends/`; refactor `src/deployment/wrangler-deployer.js`
  **Acceptance:** the same deployment succeeds through either backend; backend selection is
  driven by credential availability and runtime capability, not by platform.

- [ ] **C16** — Make `MultiDomainOrchestrator` and `DatabaseOrchestrator` backend-agnostic.
  **P1 · L ·** `src/orchestration/multi-domain-orchestrator.js:885`,
  `src/database/database-orchestrator.js:759-795` (command builders)
  **Acceptance:** migrations run over the API backend with no `execSync` / `spawn` on the path.
  **Depends:** C5, C15.

- [ ] **C17** — Remove platform-conditional PowerShell command construction.
  **P1 · S ·** `lib/shared/cloudflare/ops.js` (`process.platform === 'win32'` branches)
  **Acceptance:** no `powershell -Command` string-building remains in provisioning paths;
  credentials pass via environment or API, never interpolated into a shell string.
  **Security note:** the current form interpolates an API token into a shell command string.
  Treat as **P0** if it survives past C15.

- [ ] **C18** — Fix the self-referential package import inside `lib/`.
  **P1 · S ·** `lib/shared/cloudflare/ops.js:319` imports `@tamyla/clodo-framework/utils/cloudflare`
  — a package importing itself by name, which breaks in unlinked / dist-only contexts.
  **Acceptance:** relative import; `npm run test:downstream` passes.

- [ ] **C19** — Add a worker-runtime compatibility lane for the provisioning module.
  **P1 · M ·** new CI job + import audit over `src/provisioning/`
  **Acceptance:** `src/provisioning/**` imports nothing unavailable in `workerd`
  (no `node:child_process`, no `fs` on the hot path).
  **Depends:** C11.

### 5.4 Preflight for third-party accounts

- [ ] **C20** — Add account-preflight checks to the existing check registry.
  **P0 · M ·** `src/service-management/handlers/ValidationHandler.js:405-438`
  Checks: token validity, capability coverage (C8), account id resolution, name collisions for
  every planned resource, subdomain availability, plan-tier limits.
  **Acceptance:** `clodo-service doctor --target-account <id>` reports readiness before any
  mutation occurs.
  **Depends:** C8, C9.

- [ ] **C21** — Add secret scanning to the provisioning input path.
  **P1 · S ·** `src/security/`, `cli/commands/secrets.js`
  **Acceptance:** a customer-supplied config containing a live token is rejected with a clear
  message before it is written to disk or transmitted.

- [ ] **C22** — Write the end-to-end guide: "Deploy an existing service to a customer's account."
  **P0 · M ·** new `docs/REMOTE_PROVISIONING_GUIDE.md`
  **Acceptance:** a reader goes from an existing repo + a customer token to a live deployment
  without reading source. Include the minimum token scope list.
  **Depends:** C12, C13.

---

## 6. Workstream D — Reliability Primitives (P1)

**Goal:** extract patterns proven in a live incident into reusable modules, then adopt them.

**Incident basis:** a webhook handler returned 500s on accepted events because a KV
deduplication write hit a quota limit — a *best-effort side effect* was allowed to fail a
*critical path*. Provisioning has the identical shape: creating D1 is critical; writing the
audit record is not.

- [x] **D1** — Implement `ReliabilityPolicy`: `critical()`, `bestEffort()`, `compensating()`,
  with structured event emission.
  **P1 · L ·** new `src/reliability/ReliabilityPolicy.js`
  **Acceptance:** a best-effort step throwing does not fail the operation but is reported in the
  result; a critical step throwing triggers registered compensating actions in reverse order.

- [x] **D2** — Implement `RetryPolicy`: bounded retry, exponential backoff **with jitter**,
  transient-vs-permanent classification.
  **P1 · M ·** new `src/reliability/RetryPolicy.js`
  **Acceptance:** a 4xx permission error is classified permanent and not retried; 429/5xx are
  retried with jitter; the classifier is table-driven and testable.

- [ ] **D3** — Migrate the 5 ad-hoc retry implementations onto `RetryPolicy`.
  **P1 · M ·** `database-orchestrator.js:823`, `multi-domain-orchestrator.js:731`,
  `ModuleManager.js:165`, `BaseGenerator.js:207`, `wrangler-deployer.js:18`
  **Acceptance:** one retry implementation remains in `src/`; existing behaviour preserved by tests.
  **Depends:** D2.

- [ ] **D4** — Implement `IdempotencyPolicy`: deterministic dedup keying, **non-fatal**
  dedup-store fallback, observability hook.
  **P1 · M ·** new `src/reliability/IdempotencyPolicy.js`
  **Acceptance:** a regression test proves a dedup-store write failure (quota exceeded) does not
  fail the wrapped operation — the production incident, encoded.

- [ ] **D5** — Implement fail-safe ordering for rotate/swap workflows.
  **P1 · M ·** new `src/reliability/SafeRotation.js`; adopt in
  `src/utils/deployment/secret-generator.js:132-160`
  **Acceptance:** the new credential is created and verified usable **before** the old one is
  invalidated; an interrupted rotation never leaves zero valid credentials. Test the interrupted
  case explicitly.

- [ ] **D6** — Add concurrency guards: bounded parallelism, queue depth, per-operation timeout.
  **P1 · M ·** new `src/reliability/ConcurrencyGuard.js`; adopt in `MultiDomainOrchestrator`
  **Acceptance:** portfolio deploys respect a configured max-parallel; exceeding queue depth
  rejects deterministically rather than degrading.

- [ ] **D7** — Add a deployment phase state machine with explicit legal transitions and a
  correlation id carried through every phase.
  **P1 · L ·** new `src/deployment/DeploymentStateMachine.js`
  **Acceptance:** every deployment emits an ordered phase timeline; illegal transitions throw;
  timeouts report the phase they occurred in.
  **Depends:** D1.

- [ ] **D8** — Adopt the policies in the provisioning path.
  **P0 · M ·** `src/provisioning/Provisioner.js`
  **Acceptance:** resource creation is critical; audit/telemetry writes are best-effort; every
  partial failure has a compensating action registered.
  **Depends:** C11, D1, D2.

- [x] **D9** — Publish the reliability playbook.
  **P2 · M ·** new `docs/RELIABILITY_PLAYBOOK.md`
  **Acceptance:** documents each policy, when to use it, and the incident that motivated it.

---

## 7. Workstream E — Test Architecture & Signal Quality (P1)

**Goal:** red means broken. Today it frequently means "a generated fixture directory is missing
`jsdom`."

- [x] **E1** — Exclude generated / scratch directories from the default jest run.
  **P1 · S ·** `jest.config.js` `testPathIgnorePatterns` — add `/.tmp/`, `/test-service/`,
  `/test-api-service/`, `/test-integration-service/`, `/tmp/`
  **Acceptance:** `npm test` collects only `test/` and `src/`.
  **Verified cause:** these root-level directories carry their own `test/unit` and
  `test/integration` suites with unmet dependencies (`jsdom`, `@playwright/test`, `axe-core`)
  and unresolvable aliases (`@/core/*`). `clodo-dev-site` is already excluded; these are not.

- [ ] **E2** — Split the CI matrix into named lanes: `framework-core` (required),
  `cli-integration` (required), `nested-project-compat` (advisory), `nightly` (optional).
  **P1 · M ·** `.github/workflows/`, `package.json` scripts
  **Acceptance:** a nested-project dependency gap can never redden a required lane.
  **Depends:** E1.

- [ ] **E3** — Declare per-lane dependency contracts (required vs optional test deps).
  **P1 · S ·** `docs/FULL_TESTS.md`, lane configs
  **Acceptance:** each lane documents its prerequisites; a missing optional dep skips with a
  reason instead of failing.

- [x] **E4** — Remove global `forceExit` and add a required lane running `--detectOpenHandles`.
  **P1 · M ·** `jest.config.js`, new CI job
  **Acceptance:** at least one required lane passes without force-exit; open handles are fixed,
  not suppressed. Expect this to surface real leaks — land F3 and F4 first.
  **Depends:** E1, F3, F4.

- [ ] **E5** — Emit a fail-only triage artifact per CI run, classified by root-cause family
  (missing dep / alias mismatch / logic regression / flaky infra).
  **P1 · M ·** new `scripts/utilities/triage-report.js` + CI upload
  **Acceptance:** a failing run uploads JSON + markdown listing only failures, each classified.
  `analyze-test-failures.js` at repo root is a starting point.

- [x] **E6** — Add deterministic fixture generation with guaranteed cleanup.
  **P1 · M ·** `test/` helpers
  **Acceptance:** no test writes outside a per-run temp dir; a crashed run leaves no residue.
  This is the root cause of E1's contamination — fix the cause, not only the symptom.

- [ ] **E7** — Add partial-failure and replay tests for rollback.
  **P0 · M ·** new `test/deployment/rollback-partial-failure.test.js`
  **Acceptance:** covers mid-plan failure, unrecoverable action, and re-run idempotency.
  **Depends:** B3.

- [ ] **E8** — Add provisioning integration tests against a scratch Cloudflare account,
  env-var gated.
  **P0 · L ·** new `test/provisioning/`
  **Acceptance:** the lane runs when `CLODO_TEST_CF_TOKEN` is present, skips cleanly otherwise,
  and tears down every resource it creates.
  **Depends:** C11.

- [ ] **E9** — Add architecture conformance tests preventing `src/` ↔ `lib/` divergence.
  **P2 · M ·** new `test/architecture/`
  **Acceptance:** a re-export wrapper that drifts from its implementation fails CI.

- [x] **E10** — Stop suites from mocking the module they are testing.
  **P1 · M ·** six suites, measured 2026-12-24
  **Acceptance:** each suite imports the real class; the mock classes are deleted.
  **Verified cause:** six suites called
  `jest.unstable_mockModule('<subject>', () => ({ <Subject>: class Mock<Subject> { … } }))`
  and then imported `<Subject>` from that same path, so every assertion ran against a
  hand-written imitation sitting in the test file. Each carried a comment of the form
  "Mock the X since it depends on ES modules"; none of them does — this repo runs jest
  with `--experimental-vm-modules` and the real classes import fine.

  | Suite | Tests | Lines deleted |
  | --- | --- | --- |
  | `test/service-management/routing/RouteGenerator.test.js` | 18 | 94 |
  | `test/service-management/routing/DomainRouteMapper.test.js` | 20 | 102 |
  | `test/generators/comparison/PackageJsonComparison.test.js` | 23 | 131 (includes E11) |
  | `test/generators/comparison/SiteConfigComparison.test.js` | 23 | 68 |
  | `test/service-management/workers-sites-config.test.js` | 25 | 65 |
  | `test/utils/config/unified-config-manager.test.js` | 14 | 69 |

  **Measured:** deleting the mock and keeping every assertion as written, 122 of those
  123 tests pass against the real implementations with no change to `src/` — the mocks
  were not standing in for anything that does not work. The single failure is E11.
  Note what this cost: `RouteGenerator.test.js` and `DomainRouteMapper.test.js` are the
  two suites that should have caught R1, R2 and R3 below, and both were green throughout.
  `test/migration/MigrationAdapters.test.js` also mocks, but mocks `FeatureManager`,
  a dependency rather than its subject; it is left alone.

- [x] **E11** — Replace the absolute wall-clock bound in the package.json generator
  benchmark with a ratio.
  **P1 · S ·** `test/generators/comparison/PackageJsonComparison.test.js:367`
  **Acceptance:** the comparison fails on a real slowdown, not on a loaded machine.
  **Verified cause:** the benchmark asserted `newTime < 5000` for 100 iterations while
  both implementations were mocked, so it measured the mock doing nothing. Against the
  real code one `package.json` write costs ~155 ms on an idle machine and ~300 ms under
  load (measured 2026-12-24: 15,313 ms / 16,199 ms, then 5,915 ms / 6,851 ms over 20),
  so the bound was wrong by 3x the moment the mock came off. Now 20 iterations and
  `newTime < oldTime * 2.5`, which is what the old-vs-new comparison is actually for.
  **Note:** ~155 ms to write one small file is itself slow and is not explained by the
  atomic-write path, since the pre-refactor implementation, which does not use
  `BaseGenerator`, measures the same. Not chased; recorded here.

- [x] **E12** — Stop `test/doctor/doctor.unit.test.js` calling the Cloudflare API, and give
  the process-spawning tests a budget that matches what they do.
  **P1 · S ·** `test/doctor/doctor.unit.test.js`, `test/service-orchestrator.test.js`,
  `src/service-management/handlers/ValidationHandler.js`
  **Acceptance:** no unit test reaches the network; a loaded machine does not redden the
  run.
  **Verified cause:** `runDoctor` validates the token by calling
  `https://api.cloudflare.com/client/v4/accounts` and `/zones`
  (`ValidationHandler.js:629,646`). One test in the unit suite sets
  `CLOUDFLARE_API_TOKEN = 'test-token'` and calls `runDoctor`, so the suite made two live
  HTTPS requests carrying a bogus token on every run, and timed out against jest's 5 s
  default when the network was slow. `globalThis.fetch` is now stubbed for the suite and
  restored in `afterEach` — `maxWorkers: 1` means a global left mocked becomes every later
  suite's problem.
  Separately, the product code had no timeout on either request, so `clodo doctor` could
  hang for as long as the OS kept the socket. Both now carry
  `AbortSignal.timeout(TOKEN_CHECK_TIMEOUT_MS)`, 10 s.
  Five tests in `service-orchestrator.test.js` spawn a real `node` process that loads the
  CLI's whole command tree: ~600 ms idle, several seconds loaded. All five timed out in a
  full run on 2026-12-24 (which took 494 s against a documented clean 213 s) and passed in
  0.6–0.8 s when the suite ran alone. They now get 30 s, matching the sixth, which already
  had it.

---

## 8. Workstream F — Observability & Correctness Debt (P1/P2)

- [x] **F1** — Fix the logger latency contract.
  **P1 · S ·** `src/middleware/factories.js:268,274`
  **Acceptance:** an integration test asserts a >50ms handler reports >50ms latency.

- [ ] **F2** — Add a log-message lint step for malformed interpolation and known typo patterns
  (`error.mmessage`, `error.messsage`, unbalanced `${`).
  **P1 · M ·** new `scripts/utilities/check-log-messages.js` + CI step
  **Acceptance:** the check fails on a seeded typo; all existing occurrences are fixed.

- [x] **F3** — Clear the hook timeout timer after settlement.
  **P1 · S ·** `src/modules/ModuleManager.js:231,239` — `Promise.race` with `setTimeout`,
  never `clearTimeout`.
  **Acceptance:** a sustained-hook-traffic test shows no timer accumulation.

- [x] **F4** — Clear the wrangler command timeout timer on close.
  **P1 · S ·** `src/deployment/wrangler-deployer.js:203-208` — same defect class.
  **Acceptance:** as F3.

- [ ] **F5** — Replace shallow-spread hook context isolation with `structuredClone` (or an
  explicit deep-freeze option).
  **P1 · M ·** `src/modules/ModuleManager.js`
  **Acceptance:** a module mutating a nested object in its context cannot affect another module.

- [ ] **F6** — Introduce a rate-limit strategy abstraction with documented guarantees per backend
  (local / KV / Durable Object).
  **P1 · L ·** `src/middleware/factories.js:150`
  **Acceptance:** `createRateLimitGuard` accepts a backend; the in-memory backend documents
  "per-isolate, best-effort" explicitly. Today it advertises distributed capability it lacks.

- [ ] **F7** — Add a post-deploy probe runner as a framework primitive and a release gate.
  **P1 · M ·** `src/production-tester/index.js` + release checklist
  **Acceptance:** release acceptance includes live contract probes, not only unit/integration green.
  **Depends:** B6.

- [ ] **F8** — Standardize structured logs for orchestration phases, retries and compensations.
  **P2 · M ·** `src/monitoring/`, adopted across orchestrators
  **Acceptance:** every phase emits `{ correlationId, phase, outcome, durationMs }`.
  **Depends:** D7.

- [ ] **F9** — Remove debug traces from production code paths.
  **P2 · L ·** ~700 `console.log` / `console.debug` across `src/`
  **Acceptance:** a lint rule bans bare `console.*` in `src/` (CLI entry wrappers exempt); all
  remaining output goes through the logger.

- [ ] **F10** — Standardize framework error codes with remediation hints.
  **P1 · M ·** `src/errors/index.js`
  **Acceptance:** every thrown framework error carries a stable code and a remediation string,
  documented in `docs/errors.md`.

---

## 9. Workstream G — Boundaries & Governance (P1/P2)

- [ ] **G1** — Confine `process.exit` to CLI entry wrappers.
  **P1 · M ·** audit `src/**`; internal modules must return typed results/errors
  **Acceptance:** `grep -rn 'process.exit' src/` returns nothing outside an approved allowlist.
  **Why now:** a library that can exit the host process is unusable from a web "Deploy" flow —
  this directly blocks Workstream C's programmatic consumers.

- [ ] **G2** — Upgrade feature flags from in-memory toggles to policy objects carrying owner,
  risk class, expiry and migration notes.
  **P2 · M ·** `src/config/`
  **Acceptance:** flag metadata schema validated in CI.

- [ ] **G3** — Add stale-flag detection at release time.
  **P2 · S ·** CI step · **Acceptance:** an expired flag fails the release lane.
  **Depends:** G2.

- [ ] **G4** — Add a reliability scorecard trend to CI (gate integrity, stub count, critical-path
  coverage, open-handle count, observability quality).
  **P2 · M ·** `scripts/utilities/`
  **Acceptance:** each run publishes the scorecard; regressions are visible as a trend.

- [ ] **G5** — Re-rank the February 2026 recommendation backlog against current evidence.
  **P1 · S ·** `RECOMMENDATIONS_QUICK_REFERENCE.md`, `docs/TODO.md`
  Those documents put RPC entrypoints (#4) on the v4.5.0 critical path while their own companion
  analysis records that no consumer requested it. A named consumer is now asking for provisioning
  instead.
  **Acceptance:** a single current backlog exists; superseded documents are marked as such with a
  pointer here.

- [ ] **G6** — Consolidate the overlapping status/analysis documents at repo root and in `i-docs/`.
  **P2 · M ·**
  **Acceptance:** one authoritative roadmap; the rest archived with dates. The recurrence of the
  same findings across five months is partly a documentation-discoverability failure.

---

## 10. Execution Waves

Ordered for risk reduction. Each wave ends with a verifiable state change.

### Wave 1 — Stop the bleeding (Week 1)
`A1 A2 A4 A5 A6 A7 A3 · B1 B2 · E1`

**Exit criteria:** the release gate is real; template hygiene passes; every stub fails loudly in
production; the default test run collects only framework tests.
**Ordering note:** B2 before B3 is deliberate — converting silent failure into loud failure takes
hours and removes the worst risk immediately.

### Wave 2 — Reliability core (Weeks 2–3)
`D1 D2 D3 D4 D5 · F1 F3 F4 · E6 E4`

**Exit criteria:** one retry implementation; policies exist and are adopted in at least one
orchestrator; the incident behind D4 has a regression test; latency telemetry is real.

### Wave 3 — Provisioning engine (Weeks 3–6) ← the customer-visible one
`C1 C2 C3 C5 C8 · C9 C10 C11 C4 · C12 C13 C20 · D8 · E8`

**Exit criteria:** `provisionServiceProgrammatic()` provisions D1 + R2 + KV + queues + secrets and
deploys a worker into a third-party account, with no shell, returning per-resource status.
**This is the wave that unblocks single-click self-hosted.**

### Wave 4 — Rollback realism & de-shelling (Weeks 5–7)
`B4 B3 B6 B5 · D6 D7 · C15 C16 C17 C18 C19 · E7 · G1`

**Exit criteria:** rollback is implemented and tested against partial failure; both execution
backends work; no `process.exit` outside CLI wrappers.

### Wave 5 — Signal, docs, governance (Weeks 7–9)
`E2 E3 E5 E9 · C6 C7 C14 C21 C22 · F2 F5 F6 F7 F10 · A8 A9 · B7 B8 · G5`

**Exit criteria:** CI lanes are separated and self-describing; the remote-provisioning guide
ships; the backlog is re-ranked and single-sourced.

### Wave 6 — Debt paydown (Weeks 9–11)
`F8 F9 · D9 · G2 G3 G4 G6`

---

## 11. Definition of Done (programme level)

- [ ] The release pipeline cannot publish when any required gate fails.
- [ ] No module on a reliability-critical path is a stub, and none can silently become one again.
- [ ] Rollback is implemented, and its partial-failure behaviour is test-validated.
- [ ] Critical paths stay available when best-effort side-effect stores fail.
- [ ] Clodo can provision and deploy an existing service into a third-party Cloudflare account
      programmatically, with no shell and no `process.exit`.
- [ ] Concurrency behaviour is deterministic within configured bounds.
- [ ] CI distinguishes core framework health from downstream compatibility, and emits an
      actionable fail-only triage artifact.
- [ ] Logger latency, error codes and orchestration phase logs are accurate enough to run an
      incident from.
- [ ] Post-deploy live probes are part of standard release acceptance.

---

## 12. Risk Register

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Wave 1 turns CI red and stays red, tempting a revert of the gates | **High** | High | Expect red. Timebox a triage sprint immediately after A1–A3. Land E1 first — it removes most of the noise. Never re-add `continue-on-error`. |
| R2 | Cloudflare API behaviour differs from wrangler's in edge cases (DO migrations, script upload manifests) | Medium | High | C15's dual backend keeps the CLI path as fallback. Do not delete `WranglerCliBackend`. |
| R3 | Provisioning integration tests leak billable resources in a scratch account | Medium | Medium | E8 mandates teardown; dedicated account with a budget alert; name every resource with a run id and add a sweeper. |
| R4 | Handling third-party Cloudflare tokens becomes a security liability | Medium | **High** | C17 (no shell interpolation) and C21 (secret scanning) are non-negotiable. Tokens never touch disk unencrypted, never enter a command string, never appear in logs. Add a redaction test. |
| R5 | Scope creep — Workstream C becomes a general Cloudflare SDK | Medium | Medium | `ProvisioningPlan` is the boundary. If an API method isn't in a plan, it isn't in scope. |
| R6 | E4 surfaces more open-handle leaks than budgeted | Medium | Medium | Land on one lane first; F3/F4 fix the two known ones before E4 becomes required. |
| R7 | The consumer ships its own CLI before Wave 3 lands, orphaning the capability | Medium | Medium | Ship C1–C3 + C8 early and standalone — they are immediately useful to a hand-rolled CLI, keeping the consumer on the framework path. |
| R8 | B3 rollback requires pre-deploy state the current deploy path never records | **High** | High | B4's auditor must land alongside B3 — without a state record there is nothing to roll back to. Treat them as one deliverable (reflected in the Wave 4 ordering). |

---

## 13. Explicitly Out Of Scope

Recorded so they are not silently re-added:

- **RPC entrypoint support** (`#4` in the Feb 2026 backlog) — no consumer has requested it; it was
  ranked on projected rather than observed demand. Revisit after Wave 5 with evidence (G5).
- **JSON config format**, **centralized compatibility dates**, **queue consumer config sugar**,
  **`.dev.vars.example` generation** — same reasoning.
- **Becoming a runtime framework.** Clodo does not replace the consumer's router, business logic
  or request handling. Workstream C extends *provisioning and deployment* reach, not runtime surface.
- **Rewriting the generator system.** It was refactored recently (2,729 → 294 lines) and is not
  implicated in any finding here.

---

## 14. Progress Log

| Date | Wave | Tasks closed | Notes |
| --- | --- | --- | --- |
| 2026-09-02 | 1 | A1–A9, B1, B2, B8, E1; B4 partial | Wave 1 complete. Details in §15. |
| 2026-09-02 | 2 | D1, D2, D9, F1, F3, F4 | Reliability primitives shipped. Details in §16. |
| 2026-09-03 | 2 | E6 | Flakiness root-caused and fixed. Details in §17. |
| 2026-12-23 | 2/3 | E4, B6 (partial); new: W1, W2, S1 | Worker-bundle defect found and fixed; SQL identifier allowlisting; coordinator interface conformance. Details in §18. |
| 2026-12-24 | 3 | new: E10, E11, E12, R1, R2, R3 | Generated services get routes for the first time; self-mocking suites removed. Details in §20. |
| 2026-12-24 | 3 | new: R4, R5 | Generated package.json matched to the generated code; service-type lists unified. Details in §21. |
| 2026-12-24 | 3 | new: R6, R7 | Runtime declarations checked by type-checking them; stale-dist guard. Details in §22. |
| 2026-12-29 | 3 | new: R8–R14 | D1 fleet migration made reachable and safe: credential leak, shell injection, a backup gate that backed up nothing. Details in §23. |
| 2026-12-29 | 3 | new: R15 | `--dry-run` genuinely touches nothing; found in published 4.8.0 by running it on a clean directory. Details in §23. |
| 2026-12-30 | 3 | new: R16 | Invalid database names rejected before the API call, and on dry runs; found in published 4.8.1. Details in §23. |

---

## 15. Wave 1 Completion Report (2026-09-02)

### Delivered

| Task | Change |
| --- | --- |
| A1, A2 | Removed both `continue-on-error: true` from `release.yml`. |
| A3 | `release` now declares `needs: [test, cli-integration-tests, template-hygiene, packaged-artifact]`. |
| A4 | Removed `|| echo 'Bundle check passed'` from `check:bundle`. The script already exited non-zero correctly; only the npm script masked it. |
| A5 | Replaced `example.com` in `templates/edge-proxy/` with the RFC 6761 reserved `.example` TLD (`api.upstream.example`). Added a required `template-hygiene` job. `npm run check:templates` now exits 0. |
| A6 | `packaged-artifact` promoted from an inline release step to its own required job. |
| A7 | Audited `package.json`; deleted `analyze:bundle` and `docs`, which were `echo`-only placeholders masquerading as checks. No other masking patterns remain. |
| A8 | Added the `reliability-gates` fan-in job. Point branch protection at this single check. |
| A9 | Rewrote `docs/CI_VALIDATION.md` with the explicit gate contract. |
| B1 | New `src/errors/stubGuard.js`: `assertNotStub()`, `ClodoStubError`, `notImplemented()`, `ClodoNotImplementedError`, `isProductionContext()`, `CRITICAL_PATH_STUBS`. Fails safe — an absent `NODE_ENV` counts as production. |
| B2 | Guards applied. See the finding below: only two of six modules needed one. |
| B8 | New `docs/STUB_INVENTORY.md`. |
| E1 | Added `.tmp/`, `tmp/`, `test-service/`, `test-api-service/`, `test-integration-service/` to `jest.config.js` ignore patterns. |

### Verification

- `npm run check:templates` — passes (was failing).
- `npm run lint` — passes.
- `npm run build` — passes; **all 44 exports validated**; `check:dist-imports` confirms every relative import resolves inside `dist/`.
- Full jest suite — **122 suites passed, 1 skipped, 0 failed; 2312 tests passed**.
- New `test/errors/stubGuard.test.js` — 33 tests covering the guard and each remaining stub.

### Finding 1 — four of six "stubs" already had complete implementations

`src/deployment/auditor.js`, `src/deployment/validator.js`,
`src/cloudflare/domain-discovery.js` and `src/production-tester/index.js` were stubs in
`src/` while complete implementations sat in `lib/` (969, 807, 636 lines respectively).
Each stub's own header comment said so. They now re-export the real code.

**This substantially reduces B4.** The remaining work there is `DeploymentValidator` /
`DeploymentAuditor` *integration* into the deploy path, not authoring them.

### Finding 2 — the stubs did not satisfy their own consumer's interface

Worse than returning fake success: `CrossDomainCoordinator` calls
`validator.validateDeploymentReadiness()`, `domainDiscovery.discoverDomainConfig()`,
`auditor.logAuditEvent()` and `productionTester.runProductionTests()` — **none of which
existed on the stubs**. Every cross-domain coordination path threw
`TypeError: ... is not a function` on first use. The framework's flagship multi-domain
feature has never worked.

Three of those four now resolve. The fourth is a genuine API gap, tracked as B6.

### Finding 3 — the rollback gap was concealed by a circular re-export

`lib/shared/deployment/rollback-manager.js` presents as the full implementation but
re-exports `@tamyla/clodo-framework/deployment`, resolving back to the `src/` stub. The gap
looked filled from either direction. **There is no rollback implementation anywhere.**
B3 stands as originally scoped, and risk R8 is confirmed.

### Finding 4 — the test suite is flaky, not just contaminated

Two consecutive full runs on identical code gave 5 failures then 0
(`service-orchestrator-programmatic.test.js` asserting `result.success === true`). E1
removed the contamination; this is a separate ordering/residue problem and is direct
evidence for **E6** (deterministic fixtures with guaranteed cleanup). Raise E6's priority
accordingly — a suite that disagrees with itself cannot gate a release, which undermines
Workstream A.

### Behaviour changes worth noting

- `RollbackManager.executeRollback()` now returns `success: false` (was `true`) when
  explicitly allowed to run as a stub, and throws in production.
- `ServiceCreator.createService()` now returns `created: false` (was `true`), and throws
  in production.
- `ServiceOrchestrator.generateWithLegacyCreator()` is guarded. It has no callers and
  fabricated a `generatedFiles` list without writing files.

### Recommended next step

Wave 2 as planned, but promote **E6** to run alongside D1/D2 rather than after — Finding 4
makes fixture determinism a prerequisite for trusting every other gate.

---

## 16. Wave 2 Progress Report (2026-09-02)

### Delivered

| Task | Change |
| --- | --- |
| D2 | New `src/reliability/RetryPolicy.js` — bounded retry, exponential backoff with full jitter, table-driven transient/permanent classification. Permanent errors rethrow unwrapped so callers keep the original type and remediation text. 38 tests. |
| D1 | New `src/reliability/ReliabilityPolicy.js` — `critical()` / `bestEffort()` / `compensate()` / `commit()` / `summary()`, LIFO compensation, structured events. 26 tests. |
| D9 | New `docs/RELIABILITY_PLAYBOOK.md` (written early because the source already referenced it). |
| F1 | Logger read its start time from the *response* while writing it to the *request*; latency was always ~0. Also fixed `composeMiddleware` in `factories.js`, which called `postprocess(response)` without the request while `MiddlewareComposer` passed both. 5 regression tests. |
| F3 | `ModuleManager._executeHookWithTimeout` now clears its timer in a `finally`. |
| F4 | `WranglerDeployer.executeWranglerCommand` now clears its timeout timer on `close` and `error`. |
| — | `src/reliability` exported from `src/index.js` and added to `package.json` exports (45 validated exports, up from 44). |

### Naming note

`classifyError` was already exported from `lib/shared/error-handling/error-classifier.js`,
where it classifies error *domain* (credentials / domain / network / bundle / database)
for recovery suggestions. The retry classifier answers a different question, so it ships as
**`classifyRetryability`**. Both are legitimate; the collision was the problem.

### Verification

- `npm run lint` — passes.
- `npm run build` — passes; **45 exports validated**; dist imports resolve.
- Full suite — **125 suites passed, 1 skipped, 0 failed; 2381 tests passed**
  (up from 2312 at end of Wave 1).

### Finding 5 — flakiness confirmed a third time

`test/e2e/cli/secrets.test.js` failed once in a full run (124s, timeout-shaped) and
passed 19/19 in isolation and on an immediate identical re-run. Combined with Finding 4,
that is three flake instances across five full-suite runs on unchanged code.

**This now blocks Workstream A's value.** Gates that were just made blocking (A1–A3) will
produce false red builds until fixtures are deterministic. **E6 and E4 should be treated
as P0 and scheduled next**, ahead of the rest of Wave 2.

### Remaining in Wave 2

- **D3** — migrate the five ad-hoc retry loops onto `RetryPolicy`. Unblocked; `RetryPolicy`
  is deliberately API-compatible with the shapes they use.
- **D4** — `IdempotencyPolicy`. The incident it encodes is already covered by a
  `ReliabilityPolicy` regression test; D4 generalises the dedup keying.
- **D5** — `SafeRotation`, for `secret-generator.js`.
- **E4, E6** — promoted to next, per Finding 5.

---

## 17. E6 Completion Report (2026-09-03)

### Root cause

The flakiness was not mysterious once measured. Two defects:

**Collisions.** Around twenty call sites built fixture paths as
`join(tmpdir(), 'name-' + Date.now())`. Millisecond resolution means two `beforeEach`
hooks in the same millisecond get the *same* directory; the first test's `afterEach`
then deletes it while the second is still using it. Several unrelated suites also
shared the `clodo-test-` prefix, so collisions crossed file boundaries. The worst
case was `test/cli-integration/test-setup.js`, which deleted one fixed directory
(`<tmpdir>/clodo-cli-tests`) wholesale in both `beforeAll` and `afterAll` while two
suites used it.

**Leakage.** Cleanup lived in `afterEach` blocks that swallowed errors, and on Windows
a locked file makes `rm` throw. **860 leaked fixture directories** were found in OS
temp; the pre-fix purge removed **1,250**. This was also a performance problem —
creating temp directories alongside thousands of stale siblings is slow, which is why
the observed failures were timeout-shaped (one suite took 245s that passes in 4.8s).

### Fix

Structural, not a longer random suffix:

- `test/helpers/fixtures.js` — `createFixtureDir()` uses `mkdtempSync`, atomically
  unique at the OS level. Collision is impossible by construction.
- One per-run root; `globalTeardown` removes it wholesale, so a test that forgets to
  clean up — or crashes first — leaves nothing.
- `globalSetup` sweeps previous runs' roots, age-gated at 2h so a concurrent run is
  not destroyed. A hard crash self-heals on the next run.
- All 38 call sites migrated; `TestEnvironment` no longer defaults to a shared path;
  the destructive wipe in `test-setup.js` removed.
- `test/helpers/fixtures.test.js` — 10 tests, including the collision regression.

### Finding 6 — the blocking CI lane was already failing

`npm run test:ci` passes `--testPathIgnorePatterns` on the command line, which
**replaces** `jest.config.js` rather than extending it. The nested `clodo-dev-site`
project was therefore re-collected and failed on dependencies this repo does not
install — 14 failing suites. That lane became blocking in [A1], so it would have
reddened `main` on the first push. Fixed by making the flag carry the complete list.

This is worth remembering as a category: **a CLI flag that shadows config is invisible
until the config starts mattering.**

### Verification

| Measure | Before | After |
| --- | --- | --- |
| Full-run failures | 3 non-reproducing across 5 runs | 0 across 3 consecutive runs |
| Full-run wall time | ~380s | ~190s |
| Leaked temp directories | 860 (growing) | 0 |
| `npm run test:ci` | 14 failing suites | 123 passed, 0 failed |

### Recommended next

**E4** (remove global `forceExit`, add `--detectOpenHandles` on one required lane).
E6 removed the fixture-driven instability; E4 exposes whatever open handles remain,
which is the other half of why `forceExit: true` was needed at all.

---

## 18. Session Report (2026-12-23)

Entered intending E4 and the rest of Wave 2. A code-level audit found a defect
that outranked the whole backlog, so the order changed.

### Finding 7 — the package could not be bundled for the runtime it targets

`esbuild --platform=browser --conditions=worker` against the package root:

```
Could not resolve "child_process"   orchestration/multi-domain-orchestrator.js:18
Could not resolve "util" / "path"   (same file)
Could not resolve "fs"              config/customers.js:1
```

The root entry re-exports the CLI, the generators and the deployment
orchestrators alongside the runtime, reaching 161 modules. `child_process` has
no polyfill in Workers even with `nodejs_compat`. **All seven shipped templates
imported their middleware from that root entry**, as did the code emitted by
`ServiceMiddlewareGenerator`, `WorkerIndexGenerator` and
`DomainsConfigGenerator`.

So every generated service failed to build, for the entire life of the package.
No issue was ever filed, which is consistent with nobody getting that far.

A single `readFileSync` in `FrameworkInfo.getVersion()` — searching for the
consuming service's `package.json` — was the sole contaminant of the
`./worker` subpath. One file.

Fixed in `[W1]`: new `./runtime` entry exporting only the verified-clean subset;
version moved to a generated constant (`src/version/version.js`, synced by
`prebuild`, verified by `check:version`); templates and generators repointed;
`PackageJsonGenerator`'s hardcoded `'^3.0.15'` dependency pin — while the
framework shipped 4.x — derived from the constant.

New gate `check:worker-safe` walks the import graph from 27 Worker entry points
and fails on any Node builtin, naming the chain. Verified to exit 1 against the
known-bad root entry.

| Measure | Before | After |
| --- | --- | --- |
| `templates/minimal` imports, Workers target | unbundleable | 5.2 KB |
| runtime + AI utilities, Workers target | unbundleable | 113 KB |
| Root entry import | 1393 ms, 3 lines to stdout | 480 ms, silent |
| `/runtime` entry import | n/a | 74 ms |
| Exports validated | 44 | 46 |

### Finding 8 — work at import time

`export const frameworkConfig = new FrameworkConfig()` ran at module scope in
**both** `src/utils/` and `lib/shared/utils/`. Importing the package therefore
searched the filesystem, read and parsed a config file, validated the
environment, wrote to stdout, and on a validation error would throw before the
importer's first statement. That 1,393 ms alone exceeds the Workers startup
budget. Replaced with a lazy `Proxy` preserving the published API.

### Finding 9 — SQL identifiers were interpolated, and the tests said that was correct

Values were parameterised throughout. Identifiers were not:

| Site | Interpolated |
| --- | --- |
| `GenericDataService.findAll` | `where` key; `orderBy` field **and** direction |
| `GenericDataService.count` / `.paginate` | `where` key |
| `SchemaManager.generateSQL` (read) | `where` key; `SELECT ${fields}` |

`GenericRouteHandler._parseQueryCriteria` turns *arbitrary URL query-parameter
names* into criteria keys, and `EnhancedRouter:49` mounts that handler for every
registered model — so the column position was attacker-controlled over HTTP for
anyone following the router documentation. `.toUpperCase()` was the only
treatment the sort direction received. `Object.keys(schema.columns)` was already
in scope at each site and never consulted.

**Why it survived:** `test/services/GenericDataService.test.js` asserted
`stringContaining('WHERE status = ? AND age = ?')` — for a column the test schema
does not declare. The suite encoded the vulnerable behaviour as the expected
behaviour, so fixing it required changing tests, and the area looked covered.

Fixed in `[S1]` with an allowlist (reject undeclared columns; quoting would not
address the point). 20 regression cases added.

### Finding 10 — a documented query feature existed only in the parser

The handler emitted `{ $gt: value }` for `?field_gt=`; `$gt` appeared **once** in
all of `src/`, on the line that created it. `?age_gt=30` became `WHERE age = ?`
bound to an object. Implemented properly rather than removed: a frozen operator
table on the service, matching suffixes on the handler, operand bound, operator
never taken from input.

### Finding 11 — the cross-domain interface gap is wider than Finding 2 recorded

Four call sites, not two:

| Call | Reality |
| --- | --- |
| `productionTester.runProductionTests()` | does not exist anywhere |
| `productionTester.quickHealthCheck()` | module function, not a method — and the caller read `.failed`, which it never returns |
| `orchestrator.deployDomain()` | the method is `deploySingleDomain()` |
| `databaseOrchestrator.coordinateSharedDatabase()` | genuine capability gap |

An earlier estimate of "two method aliases from working" was wrong; one of the
four is a feature. The first three are fixed; the fourth now calls
`notImplemented()` so the gap reads as missing rather than as a caller bug.

New `test/orchestration/coordinator-interface-conformance.test.js` parses the
coordinator for `this.modules.<mod>.<method>(` and asserts each resolves on the
real module. Static — no account, network or fixtures. Unit tests missed all of
this because each module was tested alone and the coordinator against fakes that
implemented whatever it called. Verified by injecting the `deployDomain`
regression: 1 failed, 10 passed.

### Finding 12 — E6 did not hold, and four fixtures still wrote into the repo

A full `test:ci` run at the start of this session: **6 suites failed, 117
passed, 515 s** — against the E6 report's "123 passed, 0 failed, ~190 s" and the
README's "124 suites; 2328/2352". Every failure passed in isolation, including
`service-orchestrator-programmatic.test.js` asserting `result.success`, which is
the identical test named in Findings 4 and 5. Fourth sighting of the same defect.

Two causes addressed in `[W2]`:

- **Repo writes.** `generation-engine.test.js`, `service-orchestrator.test.js`,
  `comprehensive-validation-test.js` and `test-three-tier-process.js` wrote under
  `__dirname` or `process.cwd()`, bypassing the `mkdtempSync` helper. One run left
  38 untracked files in the tree; `test-output` was not in `.gitignore`.
- **Env leakage.** With `maxWorkers: 1` every file shares one process.
  `wrangler-deployer.test.js` deletes `NODE_ENV` in `beforeEach` *and*
  `afterEach` and never restores it. Since `isProductionContext()` treats an
  absent `NODE_ENV` as production, later files silently ran production code
  paths. `jest.setup.js` now snapshots and restores the environment per test.

A hypothesis that the stub guard caused the `service-orchestrator-programmatic`
flake was tested with `CLODO_ALLOW_STUBS=false` and **disproved** — that path
does not reach a guard. The specific trigger is still unidentified; the two
structural causes above are fixed and the measurement below is the current state.

### Finding 13 — the release gate is honest

Worth recording because the opposite was suspected. `forceExit: true` does not
swallow exit codes: a deliberately-planted failing test produced `jest exit code
1`. Workstream A's work holds. (An earlier reading of "exit code 0" on a full run
was an artifact of piping through `tail`, which returns its own status.)

### Finding 14 — only the full suite caught the contract changes

Three suites asserted the behaviour this session replaced, and **every one of
them passed in the targeted runs**. They surfaced only in `test:ci`:

| Suite | What it pinned |
| --- | --- |
| `test/version/framework-info.test.js` | Mocked `fs` so `getVersion()` returned the *consuming service's declared dependency range* — 10 tests built on a filesystem probe that no caller used. All four call sites in `src/` pass no argument (`api/frameworkCapabilities.js:29`, `api/versionCompatibility.js:24,90`, `worker/integration.js:111`), and the last of those runs inside a Worker. The suite was the probe's only consumer. |
| `test/service-management/integration/worker-middleware-integration.test.js:94` | `expect(fileContent).toContain("from '@tamyla/clodo-framework'")` — asserted that generated services import the root, i.e. asserted Finding 7. |
| `test/integration/programmatic-feature-parity.e2e.test.js:96` | Same assertion, as a regex. |

Two of the three *asserted the defect*. The lesson is narrow and practical:
scoping to touched suites is right while iterating, but a contract change to a
module with many callers needs the full lane before it is called done. The
middleware-integration failure was also disguised — in the full run it appeared
as an `ENOENT` on the generated `src/worker/index.js`, an artifact of suite
ordering, and only in isolation did the real assertion failure show.

The rewritten version suite derives its comparisons from `FRAMEWORK_VERSION`
rather than hardcoding `4.0.13`, so it cannot go stale on a release, and adds a
local guard that the module imports nothing from Node — the property whose loss
caused Finding 7.

### Finding 15 — the version guard accepted anything it could not parse

`FrameworkInfo.meetsMinimumVersion` split both versions on `.`, mapped `Number`,
and defaulted each segment with `|| 0`. `NaN || 0` is `0`, so an unparseable
minimum compared as a series of zeroes and every comparison passed. Replicated
against the old implementation with the current version 4.6.3:

```
"^4.0.0"        -> true        "latest"  -> true        null      -> true
"v4.0.0"        -> true        ""        -> true        undefined -> true
"not-a-version" -> true        "   "     -> true        {} / []   -> true
```

`'^4.0.0'` is the form a caller copies out of a package.json. A guard written as
`if (!FrameworkInfo.meetsMinimumVersion(required)) throw ...` would never fire.
Now parsed by a `parseVersion` helper that returns `null` on anything that is not
a dotted integer (a pre-release suffix is stripped), and `meetsMinimumVersion`
fails closed on `null` — consistent with `isProductionContext()` in
`src/errors/stubGuard.js`. All ten inputs above are covered by a test.

### Finding 16 — generated services announced a version from three releases ago

Five hardcoded version literals, found by grepping `src/` after noticing one in
a test failure's output:

| File | Literal | Effect |
| --- | --- | --- |
| `ServiceMiddlewareGenerator.js:42` | `Generated by Clodo Framework v4.4.1` | stamped into every emitted middleware config |
| `WorkerIndexGenerator.js:112` | same | stamped into every emitted worker entry |
| `WranglerTomlGenerator.js:239` | same | stamped into every emitted `wrangler.toml` |
| `ReadmeGenerator.js:182` | `Generated by Clodo Framework v3.0.0` | stamped into every emitted README |
| `simple-api.js:109` | `version: '4.4.1'` | returned from `getInfo()` to every caller |

The package shipped 4.6.3. This is the same defect `[W1]` fixed in
`PackageJsonGenerator` (`'^3.0.15'`) and in `FrameworkInfo`, in four more places
— AGENTS.md's "duplicated in three places" undercounted by five.

`check:version` now scans `src/` for four shapes that assert a current version:
`Clodo Framework v<semver>`, `clodo-framework@<semver>`, a dependency range on
itself, and a self-describing object (`FRAMEWORK_NAME` or the package name
followed within three lines by a literal `version:`). Verified by planting one
of each — a generator literal and the `getInfo()` literal — and confirming the
gate names file and line for both. Historical prose ("as of v4.4.1, middleware
is imported from …") is deliberately not matched: it records when something
changed and does not go stale.

### Measured state at end of session

`npm run test:ci`, clean lane, nothing else touching `dist/`:

```
jest exit code: 0
Test Suites: 1 skipped, 125 passed, 125 of 126 total
Tests:       22 skipped, 2338 passed, 2360 total
Time:        263.434 s
```

Zero failures. This is the measurement Finding 12 points forward to. Two numbers
in this repository's own documentation were wrong and are corrected here: the
"8–20 minutes" full-suite figure in AGENTS.md came from a run contaminated by a
concurrent `npm run build` (1269 s, 12 suites failing on a `rimraf`-ed `dist/`),
and the earlier "exit code 0 with 6 failures" reading was a `tail` artifact
(Finding 13).

Gates, same tree: `lint` clean; `build` with all 27 Worker entry points clean;
`check:version`; `check:templates`; `type-check` (`tsc --noEmit`). No repo
residue and no leaked fixture roots in the OS temp directory after the run.

### Delivered

| Task | Change |
| --- | --- |
| **W1** | `./runtime` entry; FrameworkInfo de-contaminated; generated version constant; templates and generators repointed; dependency pin derived; `check:worker-safe` gate; `check:version` gate. |
| **W2** | Env snapshot/restore in `jest.setup.js`; four fixture call sites migrated; `.gitignore` safety net. |
| **E4** | `npm run test:handles` lane wired to the existing `jest.openhandles.config.js`. |
| **S1** | SQL identifier allowlisting in `GenericDataService` and `SchemaManager`; query operators implemented; 20 regression cases. |
| **B6** (partial) | Three of four coordinator interface mismatches fixed; the fourth guarded; conformance test added. |
| **F10** | Documented rather than resolved — five middleware names exist twice with incompatible contracts, both tested. Removing either is a 5.0 change. |
| **W1** (cont.) | Four more hardcoded version literals removed from the generators and one from `simple-api.js` `getInfo()`; `check:version` extended to scan `src/` for version literals [Finding 16]. |
| — | `FrameworkInfo.meetsMinimumVersion` fails closed on an unparseable minimum [Finding 15]; version suite rewritten against the constant-version contract, 14 tests. |
| — | `AGENTS.md`; README Status section replacing unsupported claims; `types/runtime.d.ts` plus a drift test that pins it to `src/runtime.js`; `.claude/skills/cloudflare-deploy-reliability/`. |

### Still open, unchanged

**B3 — there is still no rollback implementation anywhere.** Unchanged and still
the largest gap. `C1`–`C14` (provisioning beyond D1), `C15` (de-shelling),
`D3`–`D8`, `E2`–`E9` excluding E4/E6, `F2`–`F9`, `G1`–`G5`.

### Recommended next

`B3`. Every other reliability claim is downstream of being able to undo a
deployment, and the gate work in Workstream A is what makes a rollback test
meaningful.

## 19. Packaging Report (2026-12-23)

Continuation of section 18. The question was whether the Worker-safe surface is
good enough to publish on its own. It is now; it was not when the session
started.

### Finding 17 — every published version is unbundlable, not just 4.6.3

Nine tarballs downloaded from the registry and bundled with
`esbuild --platform=browser --conditions=worker`:

| Version | `./worker` | root entry | Node builtins reached from root |
| --- | --- | --- | --- |
| 1.0.0 | fails (15) | fails (167) | `child_process`, `crypto`, `fs`, `fs/promises`, `http`, `https`, `os`, `path`, `readline`, `readline/promises`, `url`, `util` |
| 2.0.0 | fails (15) | fails (167) | same |
| 3.2.5 | fails (20) | fails (149) | same, less `os` |
| 4.0.13 | **bundles** | fails (148) | same |
| 4.3.0 – 4.6.3 | fails (3) | fails (148–153) | same |

`./worker` was clean only at 4.0.13, and only because `FrameworkInfo.js` did not
exist yet; it arrived before 4.3.0 carrying `fs`, `path` and `url`. Even at
4.0.13 every shipped template imported middleware from the root, so every
generated service failed to build. 99 versions published between 2025-10-09 and
2026-02-18 and nobody reported it, which says how far anyone got.

SQL identifier interpolation (`conditions.push(\`${key} = ?\`)`, five sites) is
present in every version back to 1.0.0, with
`GenericRouteHandler.js:56` feeding `url.searchParams` into the column position.

### Finding 18 — eight defects in the binding helpers, found by testing them

The binding utilities had no tests. 87 contract tests now drive each family
against a mock of the binding it wraps. Writing them, and driving the packaged
tarball from a consumer Worker, found eight defects — a hit rate that is the
argument for having written them:

| | Defect |
| --- | --- |
| `kv/storage.js` | `setMany(['a','b'])` wrote one key named `"0"` |
| `vectorize/store.js` | `chunkText` never terminated when `overlap >= chunkSize` |
| `services/` | `GenericDataService` needed a client nothing implemented |
| `schema/SchemaManager.js` | five application tables registered at import |
| `cache/upstash.js` | command arguments interpolated into the REST path unencoded |
| `services/GenericDataService.js` | `findAll` dropped unknown option keys |
| `vectorize/store.js` | `VectorSearch` double-unwrapped an `EmbeddingHelper` |
| `analytics/writer.js` | `error(err)` threw; re-wrapping a writer threw at first write |

Each fix was verified by planting its failure and watching the test fail.

Of the 24 tests written in the second pass, seven failed on first run and five
of those were the tests misusing the API rather than defects: `R2Storage.list`
is positional, `createMessage` returns a builder, `EventTracker.apiRequest`
takes `(method, path, props)`, `ServiceBindingClient` calls
`binding.fetch(url, init)` rather than passing a `Request`, and
`EmbeddingHelper` wants an `AIClient` rather than a raw AI binding. Reading the
signature before writing the assertion is cheaper than diagnosing the failure
afterwards.

### Finding 19 — two of the defects were silent, which is the worse kind

`findAll({ filters: { tenantId } })` ran with no `WHERE` clause and returned
every row in the table. `find()`, `count()` and `paginate()` all take their
criteria positionally while `findAll` takes `{ where }`, so the wrong key is a
fair guess, and nothing said so. `GenericDataService` already refuses an
undeclared *column* rather than quoting it (S1); an undeclared *option* now
gets the same treatment.

`VectorSearch` indexed element 0 of whatever its embedding source returned,
which is right for an `AIClient` and wrong for the `EmbeddingHelper` exported
from the same module — the result was a scalar where Vectorize wants a vector.

Both were found by driving the built tarball from a consumer Worker, not by the
test suite: the tests were written against the same reading of the API as the
implementation.

### Finding 20 — generated declarations would have shipped types worse than `any`

`tsc --allowJs --declaration` over the Worker-safe surface produces 83 `.d.ts`
files. Before any JSDoc was corrected, 18 nested option parameters were
documented as required when the code defaults them, and 16 parent option bags
likewise. A consumer calling `kv.set('k', v)` would have been told to pass
`options`, and passing `{}` would then have been rejected for missing members.
Under `strict` that is worse than no types at all, because it is wrong with
authority. All 34 were bracketed before the first build.

The packaging script therefore carries two gates, each verified by planting its
failure:

- **exports-integrity** — every target named in the exports map must exist in
  the staged package.
- **untyped ratchet** — a subpath with no generated declaration fails the
  build. Added after a deliberately wrong `types` path fell through to the
  `else` branch and shipped untyped without complaint.

`npm run build:runtime`: 68 files, 26 subpaths, zero dependencies, 83 `.d.ts`,
26/26 subpaths typed, all 26 bundling clean for the Workers target. A consumer
Worker exercising KV, Upstash, Vectorize, Workers AI, Analytics Engine and D1
bundles to 25.5 kB minified with no warnings and runs.

### Finding 21 — the rollback gap is a live `TypeError`, not a missing feature

`MultiDomainOrchestrator.executeRollback()` calls
`this.stateManager.executeRollback(...)`. `StateManager` has `addRollbackAction`
and `getRollbackPlan` and no `executeRollback`, so the flagship multi-domain
path throws `TypeError: this.stateManager.executeRollback is not a function` on
first use. Verified by running it.

That is `B3` surfacing as a live error rather than an absence, and it is why the
deployment half was not extracted alongside the runtime: roughly 26,000 lines of
otherwise-real deployment code sit behind an entry point that cannot complete
its headline operation.

### Finding 22 — two test files tested nothing and one of them broke on a free port

`test/test/` held generator output committed in 3341508. The unit file asserted
that object literals hold the values it had just written into them, importing
nothing from the framework. The integration file probed
`http://localhost:8787/health`, treated any answer as "the server is up", then
asserted the answer came from the generated service named `test`. 8787 is
wrangler's default port, so any dev server running on the machine turned the
suite red — which is how it was found. Both removed.

Separately, `clodo doctor --json` reports build detritus as critical secrets
findings: `SecretsManager` skips `node_modules`, `.git` and `dist`
(`src/security/SecretsManager.js:45`) but does not read `.gitignore`, so a
stale fixture under `tmp/` was reported as a leaked Stripe key. Not fixed —
tooling half, out of scope for the runtime extraction.

### State at the end of the session

- `npm run test:ci`: 126 suites, 2414 tests, 22 skipped, 249 s, exit 0.
- `lint`, `check:version`, `check:templates`, `type-check`,
  `check:worker-safe` (30/30 entries): all pass.
- `@tamyla/clodo-runtime` 0.1.0 builds and packs to a 137.8 kB tarball.
- **No registry operation has been run.** Publishing the runtime package and
  deprecating `@tamyla/clodo-framework@<=4.6.3` both remain outstanding.

One caveat on the suite: an earlier run of the same commit failed
`worker-middleware-integration` and `migrate-middleware-legacy-to-contract` with
`ENOENT` reading back a file each had just written into its own fixture
directory. Both pass in isolation and both passed on re-run. The first file has
carried a "flaky on some CI environments due to cross-platform filesystem
timing" note since before this branch. Not reproducible on demand, so recorded
rather than fixed.

### Still open, unchanged

`B3` remains the largest gap and now has a reproduction (Finding 21). The rest
of section 18's open list is unchanged.

---

## 20. Generated-Service Usability Report (2026-12-24)

Everything here was found by generating a service with `clodo-service create` and reading
what came out, then by removing a mock and running the suite that was supposed to cover it.

### R1 — Route generation never ran. Every generated `wrangler.toml` had no routes.

`ConfirmationEngine.js:87` derives `productionUrl` with
`UrlFormatters.buildProductionUrl(serviceName, domainName)`, which returns
`https://<service>.<domain>` — correct, because `PRODUCTION_URL=` in the generated env
files and the base URL in the generated docs both want a URL.

`RouteGenerator.validateDomainConfig` then rejected that same value:

```
⚠️  Could not generate routes: confirmedValues.productionUrl must be a valid domain name.
    Received: "https://quiet-check.quiet.example.com"
   Continuing without automatic routes. You can add them manually later.
```

A Cloudflare route pattern is `host/*`, so the scheme has to come off first. The framework
produced a value its own validator refused, caught the throw, printed a warning, and
carried on — so the failure looked like a configuration problem and every generated
service shipped with an empty routes section. Fixed with
`RouteGenerator._toHostname()`, applied to all three environment URLs before use and
before validation; a full URL is now accepted and the hostname is what reaches the
pattern. Covered by four new tests in
`test/service-management/routing/RouteGenerator.test.js`.

### R2 — The fallback route pointed at a zone the user had not configured.

`DomainRouteMapper._getRootDomain` took the last two labels of the host, so a service at
`quiet-check.quiet.example.com` got a second route `example.com/api/v1/...` carrying the
zone_id of `quiet.example.com`. A route on a zone you may not own is worse than no
fallback route. `_getRootDomain(domain, baseDomain)` now prefers the configured domain
when the host sits inside it; `RouteGenerator` passes `coreInputs.domainName` through as
`baseDomain`.

### R3 — `apiBasePath` turned the first hyphen of the service name into a path separator.

`ConfirmationEngine.js:113` built it as
``/api/v1/${serviceName.replace('-', '/')}``. `String.replace` with a string pattern
replaces the first match only, so `quiet-check` became `/api/v1/quiet/check` and
`my-cool-service` became `/api/v1/my/cool-service` — half converted, and not wanted even
if it had been consistent. Now `/api/v1/${serviceName}`.

### Also in this change

- `clodo-service` and `clodo-simple` reported `--version` as `1.0.0`, hardcoded. Both now
  read `FRAMEWORK_VERSION`. `test/service-orchestrator.test.js:110` asserted the literal
  `1.0.0`; it now compares against `package.json`.
- `output-formatter.js`'s `list(title, items)` was called as `list(items)` by all twelve
  CLI call sites, so `chalk` printed the array comma-joined into the title position and
  then iterated an empty array. The next-steps block after `clodo-service create` came out
  as one run-on line ending in a colon. `list()` now accepts either shape.
- Six leftover `console.error('DEBUG: …')` lines on the `create` path
  (`ConfirmationEngine.js`, `ServiceManifestGenerator.js`), and a `BaseGenerator` that
  logged two lines per file written. Generation output: 60 lines to 37.
- `GenerationEngine` announced "Generating 67+ configuration files" and wrote 27. The
  real count is printed when it finishes.
- `ServiceOrchestrator.runNonInteractive` printed its own success line while the CLI
  printed one from the returned result, so every run reported success twice. Removed —
  library code should not write to stdout at all.
- Three generators logged an absolute path while the rest log a service-relative one, so
  three of the 27 `Generated:` lines appeared with the service directory doubled on.
- `npm run build` and `npm run build:ci` each called their prebuild by hand while npm was
  already running it, and `build` did the same with `postbuild`, so `rimraf dist`,
  `tsc --noEmit` and the entire postbuild validation chain ran twice per build. Measured
  after the fix: 418 s, each hook once.

---

## 21. Generated-Service Dependency and Service-Type Report (2026-12-24)

Found by installing the published 4.7.2 from the registry into an empty project,
generating a service with it, and comparing the files against each other.

### R4 — The generated `package.json` did not match the generated code.

| Package | Declared | Imported | Verdict |
| --- | --- | --- | --- |
| `@tamyla/clodo-framework` | dependencies | `src/worker/index.js`, `src/middleware/config.js`, `src/handlers/service-handlers.js` | correct |
| `zod` | **nowhere** | `src/schemas/service-schema.js` | phantom dependency |
| `uuid` | dependencies | nowhere | dead |
| `wrangler` | dependencies | nowhere (it is the build tool) | wrong section |
| `@jest/globals` | **nowhere** | `test/unit/service.test.js` | phantom dependency |

`zod` resolved in practice, which is why nobody hit it: npm hoists the
framework's own copy into the generated service's `node_modules`. Verified
directly — a standalone `npm install` in the generated service followed by
`import('zod')` succeeds. So this was not a hard break, it was a dependency that
worked by accident and would stop working under an installer that does not
hoist, or the moment the framework drops zod. The same is true of
`@jest/globals`, which arrives with `jest`.

The `uuid` entry carried a comment explaining it was "included for all service
types to match original GenerationEngine behavior… many services use it for
request tracking" — no generated file has ever imported it. The three
`z.string().uuid()` calls in the generated schema are zod's validator, and
`isValidUUID` in the generated utils is a local regex.

**Gate:** `test/service-management/generators/generated-dependencies.test.js`,
7 tests. It generates with every feature flag on across all five service types,
walks every emitted `.js` file for bare import specifiers, reduces them to
package names and compares both ways against the generated `package.json`.
Verified by planting the original three defects back: all 7 fail, each naming
the package — `+ "zod"` five times, `+ "uuid"`, `+ "wrangler"`.

This is the second gate in this area. The first,
`generated-imports-resolve.test.js`, checks that every *name* a generated file
imports is exported by the module it comes from. Neither existed before
2026-12-24, and between them they cover the two ways a generated service fails
on first `npm install`: a name that is not there, and a package that is not
declared.

### R5 — The CLI and the programmatic API disagreed about what a service type is.

The list lived in four places. Measured 2026-12-24:

| Where | Types |
| --- | --- |
| `clodo-service list-types` (hardcoded inline) | data-service, auth-service, content-service, api-gateway, generic |
| `src/config/service-schema-config.js`, backing `validateServicePayload` | api-service, data-service, worker, pages, gateway, generic, ai-worker, queue-processor, cron-worker, edge-proxy |
| `config/validation-config.json` | the CLI's five, plus static-site |
| `PackageJsonGenerator` branches | auth, static-site |

The first two share only `data-service` and `generic`, so **three of the five
types the CLI advertises were rejected by the programmatic API**:

```
true   data-service
false  auth-service      <- Invalid serviceType. Expected one of: api-service, data-service, worker, …
false  content-service   <- Invalid serviceType. …
false  api-gateway       <- Invalid serviceType. …
true   generic
true   ai-worker
```

`clodo-service create --service-type auth-service` works; `Clodo.createService({
type: 'auth-service' })` fails validation. Meanwhile `ai-worker` validates and
then meets no generator that knows it.

The fourth list is why the dead `bcrypt` branch was never noticed: it keys off
`'auth'`, and no caller produces that. Generating an `auth-service` and reading
its `package.json` confirms it — `{"@tamyla/clodo-framework", "zod"}`, no
bcrypt. Which is as well, since bcrypt is a native addon that cannot run in a
Worker at all, so the branch promised something the generated code could not do.

**Fixed:** `src/config/service-types.js` is now the single source.
`list-types` reads it; `service-schema-config.js` defaults to the union of it
and the pre-existing names, which is additive — the legacy names still validate,
so nothing that validates today stops. The dead dependency branches are gone.
`static-site` remains unadvertised and still fails validation, consistent with
`list-types`; its `buildScripts` branch is left in place because
`StaticSiteGenerator` and `SiteConfigGenerator` still key off that name, which
makes it a half-built feature rather than a typo.

**Gate:** `test/config/service-types.test.js`, 6 tests. Verified by removing the
three types from the validator again: 2 of 6 fail, naming `auth-service`,
`content-service` and `api-gateway`.

**Left for a decision:** the eight names that validate but have no generator
(`api-service`, `worker`, `pages`, `gateway`, `ai-worker`, `queue-processor`,
`cron-worker`, `edge-proxy`). Accepting them is a promise the generators do not
keep, but removing them would break any caller still passing one, so it is not a
change to make silently.

### Also: `./package.json` was not an export.

`require('@tamyla/clodo-framework/package.json')` failed with
`ERR_PACKAGE_PATH_NOT_EXPORTED`. Bundlers and version probes read a package's
own manifest routinely, and `exports` blocks anything it does not list. Now
exported. `validate-dist-imports.js` rejected it on a "must be .js" rule and
also skipped the first entry of the exports map by position (`slice(1)`) rather
than by key; both fixed. Exports validated: 48 to 49.

---

## 22. Runtime Package Report (2026-12-24)

### R6 — 0.1.4's declarations omitted the three functions it was published to add.

`@tamyla/clodo-runtime@0.1.4` exported `deleteKV`, `putR2Object` and
`getR2Object` from `dist/utilities/index.js` and declared none of them in
`types/generated/utilities/index.d.ts`. Measured against the published tarball
with `tsc --noEmit` and `@cloudflare/workers-types` installed, as a consumer
would:

```
probe.ts(1,10): error TS2305: Module '"@tamyla/clodo-runtime/utilities"' has no exported member 'deleteKV'.
probe.ts(1,20): error TS2305: ... has no exported member 'putR2Object'.
probe.ts(1,33): error TS2305: ... has no exported member 'getR2Object'.
```

The functions worked. TypeScript said they did not exist. `createEnhancedRouter`
and `createRequestContext` were unaffected: the root subpath resolves to the
hand-written `types/runtime.d.ts`, which the same release updated, so only the
generated declarations for `./utilities` were stale.

**Verified cause:** the build asserted that each subpath has a declaration
*file* and reported "27/27 subpaths typed" without ever reading one. Counting
files is not the same claim as the declarations being right — the same shape as
A-series and R-series gates elsewhere in this document.

**Gate:** `verifyDeclarations()` in `scripts/build-runtime-package.js`. It
stages the built package as a real dependency under `node_modules`, writes one
`.ts` file importing every runtime export of every subpath by name, and runs
`tsc` with the Workers ambient types. Resolution goes through the published
`exports` map, so the subpath wiring is under test too. 370 exported names
across 28 subpaths. Verified by putting 0.1.4's declarations back: the three
TS2305 errors return.

Fixed in 0.1.5, which also added the `./version` subpath. `dist/` is
byte-identical to 0.1.4 — this was a declarations-only defect.

### R7 — 0.1.5 then shipped a stale framework version.

0.1.5 reported `FRAMEWORK_VERSION = '4.7.1'` while the framework was 4.7.3,
because it was built from a `dist/` produced before `git pull` brought 4.7.3 in.
Self-inflicted, during this session, and the same stale-version-literal defect
the framework shipped in 4.6.2 and 4.6.3.

**Verified cause:** the build checked that `dist/` exists, which is not the same
claim as `dist/` being current.

**Gate:** it now reads `FRAMEWORK_VERSION` out of `dist/version/version.js` and
compares it with the framework's `package.json`, stopping with both values if
they differ:

```
build-runtime-package: dist/ is stale.
                       dist/version/version.js says 4.7.1
                       package.json says           4.7.3
                       Run `npm run build` before building the runtime package.
```

That output is from the real stale tree that produced 0.1.5, not a planted one.
Fixed in 0.1.6; verified from the registry — `FRAMEWORK_VERSION = 4.7.3`, 0
TypeScript errors on a consumer probe.

### Published state at the end of this session

| Package | Version | Files | Deps | Shasum matches publish output |
| --- | --- | --- | --- | --- |
| `@tamyla/clodo-framework` | 4.7.3 | 446 | 7 | `e425f51c…` yes |
| `@tamyla/clodo-runtime` | 0.1.6 | 156 | 0 | yes |

---

## 23. D1 Fleet Migration Report (2026-12-29)

`DatabaseOrchestrator.applyMigrationsAcrossEnvironments` is the one capability
in this package with no first-party equivalent: `wrangler d1 migrations apply`
takes a single database name, and D1's per-database cap of 10 GB
(<https://developers.cloudflare.com/d1/platform/limits/>, not raisable) pushes a
growing multi-tenant service into a database per tenant.

Before this session it had **no command-line entry point**, so nothing had ever
run it end to end. Every finding below was produced by running it, not by
reading it. R8 and R9 are security defects.

### R8 — The Cloudflare API token was printed to stdout on every migration.

`buildMigrationCommand` prefixed the command with the token
(`src/database/database-orchestrator.js:778` at 4.7.4):

```js
command = `CLOUDFLARE_API_TOKEN=${this.cloudflareToken} ${command}`;
```

and `applyDatabaseMigrations:474` logged that exact string:

```js
console.log(`     📋 Migration command: ${command}`);
```

Any CI log of a fleet migration therefore contained the account's D1 token in
clear text, once per database. The same prefix syntax is POSIX-only, so on
Windows — where `exec` runs through `cmd.exe` — it was also simply broken.

**Fix:** `buildCommandEnv()` passes the token through the child process
environment; the command string no longer contains it.

**Gate:** `test/database/fleet-migration.test.js`, 'the Cloudflare API token'.
Reverting the fix fails 2 tests.

### R9 — Database and environment names were interpolated into a shell command unchecked.

`buildMigrationCommand`, `buildBackupCommand` and `buildDatabaseCommand` all
interpolate `databaseName` and `environment` into a string passed to
`child_process.exec`, which runs it through a shell. A fleet entry named
``acme`whoami` `` or `acme; rm -rf /` executed. Names come from a configuration
file rather than from HTTP, so this is not remotely reachable — but the fleet
file is exactly the kind of artefact generated by another tool.

**Fix:** `_assertWranglerName()` rejects anything not matching
`/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`, applied in all three builders. Rejection,
not escaping — the same stance `GenericDataService` takes for SQL identifiers.

**Gate:** same file, 'database and environment names', 9 cases. Removing the
assertions fails 9 tests.

### R10 — `continueOnError` never reached the loop it was written for.

`applyMigrationsAcrossEnvironments:301` called
`this.applyEnvironmentMigrations(env, domainConfigs, options)` with three
arguments. The callee was declared with two (`:355`), so `options` was dropped,
and the per-database `catch` rethrew unconditionally. One failing tenant
aborted every tenant after it, and the documented flag could not change that.

Measured: with a 3-tenant fleet failing on the second,
`applyDatabaseMigrations` was called twice.

**Fix:** the parameter is declared and destructured; the rethrow is conditional.
`databasesSucceeded` / `databasesFailed` are now counted per environment and
rolled into the summary.

**Gate:** 'continueOnError', 4 tests. Reverting either half fails 2.

### R11 — `--dry-run` wrote to the filesystem, and the backup path had never run.

The first end-to-end run of `clodo-service db migrate --dry-run` failed with:

```
ENOENT: no such file or directory, open
  'backups/database/production/backup-production-…/backup-manifest.json'
```

Two causes. `createEnvironmentBackup:561` called `this.ensureDirectory(backupDir)`
without awaiting it — `ensureDirectory` is `async`, so the `mkdir` raced the
manifest write 38 lines later and lost on a cold path. And the function had no
dry-run guard at all, unlike `createDatabaseBackup`, so a dry run created
directories and wrote a manifest.

**Fix:** the call is awaited; a dry run returns `{ status: 'dry-run' }` having
touched nothing.

**Gate:** 'createEnvironmentBackup › writes nothing in dry-run mode'.

### R12 — The production backup gate backed up nothing for most fleets.

Production is the one environment with `requiresBackup: true`, and the migration
is gated on the backup succeeding. The loop that chose what to back up was:

```js
if (dbConfig && dbConfig.id) {   // :575
```

The migration itself only needs `dbConfig.name`. A fleet file that named its
databases without ids — which is what the CLI and the documented format produce —
backed up **zero** databases and still printed `✅ Environment backup completed`
and returned a success-shaped result. This is the stub-returning-success shape
recorded elsewhere in this document, in the one place where it guards data loss.

**Fix:** keyed on `dbConfig.name`; a domain with no database for the environment
is reported and collected in `skipped` rather than silently passed over.

**Gate:** 'backs up databases that have a name but no id' — 3 backups where
there were 0.

### R13 — Permanent failures were retried three times.

`executeWithRetry` retried every failure. `src/reliability/RetryPolicy.js` was
written in wave 2 specifically to end this, and its own docblock claims it
"replaces five independent ad-hoc retry loops (database-orchestrator, …)" — but
the database orchestrator still had its own. An authentication error or a
missing-permission 403 was retried, turning an instant, actionable failure into
a slow one.

**Fix:** `classifyRetryability(error) === PERMANENT` rethrows before sleeping.

**Gate:** the two retry tests count real child processes by having each attempt
append to a file: a permanent failure starts 1, a transient one starts 3.

Note the classifier reads the error's status, code and message. An `exec`
timeout surfaces as a bare `Command failed:` with no status or string code, so
it classifies permanent and is not retried. That is the conservative choice for
a migration — a timed-out migration may have partly applied — but it is not the
same statement as "timeouts are transient", and the README does not make it.

### R14 — The capability had no command-line entry point.

None of the three published bins reached `DatabaseOrchestrator`. It was
reachable only by importing the class from `@tamyla/clodo-framework/database`,
which is why it had no users and why R8–R13 survived.

**Fix:** `cli/commands/db.js` registers `clodo-service db migrate`, with
`--config`, `--env`, `--dry-run`, `--continue-on-error`, `--skip-backup`,
`--project-root` and `--json`. It exits non-zero if any database failed, even
under `--continue-on-error`.

Note the loader in `cli/clodo-service.js` swallows import errors by design, so a
broken command module disappears from `--help` rather than failing. Verified by
running `clodo-service db migrate --help` and a full `--dry-run` against a
3-tenant fleet file.

**Gate:** 11 tests over `readFleetConfig` and `parseEnvironments`, covering a
missing file, invalid JSON, the wrong top-level shape, an empty fleet, a domain
with no name and a domain with no `databases` map.

### R15 — `--dry-run` created directories and wrote an audit log. Found in the published 4.8.0.

4.8.0 passed all 37 tests in `test/database/fleet-migration.test.js`, including
one named 'writes nothing in dry-run mode', and still did this on a clean
directory:

```
$ clodo-service db migrate --config fleet.json --env production --dry-run
$ find backups migrations logs
backups
backups/database
backups/migrations
migrations
logs
logs/database-audit.log
```

Two causes, both in the constructor path rather than the backup path that R11
fixed. `initializeOrchestrator()` created every directory in `backupPaths` and
`migrationPaths` unconditionally, before the orchestrator had been asked to do
anything. And `logAuditEvent` wrote `ORCHESTRATOR_INITIALIZED` to
`logs/database-audit.log` on the same unconditional path.

**Why the existing tests missed it:** every test in that file stubs
`fs/promises`, so no test in it can observe a real write. The suite asserted
that `fs.writeFile` was not called with the module object it had replaced
itself. That is testing the stub.

**Fix:** both guarded on `!this.dryRun`. The audit event is still reported to
stdout, as it already was when running as a dependency.

**Gate:** a describe block placed deliberately *outside* the fs-stubbing one:
`createFixtureDir` gives a real empty directory, the orchestrator is constructed
and asked to migrate a three-tenant fleet, and `readdirSync(dir)` must still
equal `[]`. A companion test asserts a live run *does* create its three
directories, so the fix has to be conditional rather than a removal. Reverting
either half fails one test.

Also corrected: the summary line printed `3 migrated` on a dry run, when nothing
had been migrated. It now reads `would be migrated`.

**The general lesson, which is the fourth instance of it in this document:** a
test that mocks the thing it is checking cannot fail for the reason you care
about. R12 was a gate that reported a backup it had not taken; this was a test
that reported a filesystem it had not read.


### R16 — An invalid database name reached the Cloudflare API before being rejected. Found in the published 4.8.1.

`_assertWranglerName` is called from the three command builders, which run
*after* `applyDatabaseMigrations` has already called `databaseExists()`.
Measured against the published 4.8.1 with a fleet file naming a database
`acme prod db`:

```
❌ production environment failed: Migration failed for acme prod db: Database
   acme prod db does not exist and no Cloudflare API credentials provided.
```

The security property held — the name never reached a shell, because the
command was never built — but the ordering was wrong in two ways. With
credentials present the orchestrator would have called `createDatabase()` with
the invalid name before anything objected. And on a dry run the name was never
checked at all, so `--dry-run` reported a fleet file it would have failed on.

**Fix:** both assertions moved to the first two statements of
`applyDatabaseMigrations`, ahead of the dry-run branch and the existence check.

**Gate:** two tests. One stubs `fetch` with a recorder and asserts the array of
lookups is empty after the rejection, so it fails if validation moves back
behind the API call. The other asserts a dry run rejects the name too.
Reverting the move fails both.

**Pattern worth naming:** R15 and R16 were both found by running the published
package, not by running the tests, and neither was visible from the source. The
41 tests in this file are necessary and were not sufficient; what found these
was `npm install` into an empty directory followed by actually using the thing.


### Not fixed, and stated as limits in the README

- Databases are migrated one at a time, not in parallel.
- It shells out to `npx wrangler`, so it cannot run inside a Worker (`C15`).
- There is no per-tenant version table or lock of its own; concurrent runs
  against one fleet are not made safe by this tool.
- The `lib/shared/database/orchestrator.js` twin is a dead copy — nothing in
  `src/`, `lib/`, `cli/`, `test/` or `scripts/` imports it. It did not receive
  these fixes. It has the token-prefix defect in neither form, having never
  gained the prefix.

