---
name: cloudflare-deploy-reliability
description: Failure modes in Cloudflare Workers + D1 deployment tooling, and the checks that catch them. Use when building or reviewing anything that provisions Cloudflare resources, deploys Workers, runs D1 migrations, rotates secrets, or publishes a library intended to run in a Worker — and when a deploy pipeline or its test suite is reporting success that does not match reality. Covers Worker-bundle contamination, stubs that return success, CI gates that do not gate, fixture leakage, fail-safe credential rotation, and non-fatal idempotency.
---

# Cloudflare deploy reliability

Failure modes observed in production Cloudflare Workers + D1 tooling, each with
the check that catches it. Derived from incident reviews and code verification on
a ~72k-line Workers framework over roughly a year.

**These are failure modes, not API documentation.** For current Cloudflare APIs,
limits and bindings, retrieve from `developers.cloudflare.com` — do not answer
from pre-training. Use this skill for *what goes wrong and how to detect it*.

The organising principle: **every one of these failures reported success.** None
crashed. That is what makes them expensive, and why each entry pairs with a
check rather than a rule.

---

## 1. A library that cannot run in the Worker it targets

**Symptom.** `esbuild` for the Workers target fails on `child_process`, `fs`,
`readline` — or the deploy succeeds and the Worker exceeds its startup budget.

**Cause.** One package entry point re-exports both the Worker runtime code and
the Node-side CLI/deploy tooling. A consumer importing a middleware helper gets
the deployment orchestrator and its `spawn()` transitively. `child_process` has
**no polyfill in Workers even with `nodejs_compat`**.

One stray `readFileSync` is enough. In the case this came from, a version lookup
that searched for the consuming service's `package.json` contaminated the entire
Worker-facing subpath, and every generated template imported from the root
entry — so every generated service failed to build, and nobody reported it
because nobody got that far.

**Check.** Split entry points: a `./runtime` subpath that imports nothing from
Node, and a root for tooling. Then gate it — walking the static import graph is
enough and needs no bundler:

```js
// Fail the build if a Worker entry reaches a Node builtin.
// Full version: walk relative imports breadth-first, report the chain.
const NODE_ONLY = new Set(['fs','path','child_process','readline','http','https','net','os']);
// For each Worker entry: trace imports, assert no NODE_ONLY specifier is reachable.
```

Run it against the **built output**, not just source, and name the import chain
in the failure. Verify the gate fails on a known-bad entry before trusting it.

**Also at import time.** `export const x = new Thing()` at module scope runs on
import. One such singleton searched the filesystem, parsed a config file,
validated the environment, wrote to stdout and could throw before the importer's
first statement — 1,393 ms. Workers enforce a startup CPU limit; this alone
exceeds it. Use a lazy `Proxy` to preserve the API and defer the work. **Never
write to stdout from library code** — a consumer may be emitting JSON.

---

## 2. Stubs that return success

**Symptom.** A deploy reports rollback-protected. No rollback ever happened.

**Cause.** A module accepts the call, does none of the work it names, and returns
a success-shaped value: `{ success: true, completedActions: 0 }`. A caller cannot
distinguish "it worked" from "nothing happened". This is strictly worse than
missing code, which at least throws.

Two aggravating patterns seen in the same codebase:

- **The circular re-export.** `lib/.../rollback-manager.js` presented as the
  full implementation and re-exported the package's own `./deployment` subpath,
  which resolved back to the `src/` stub. The gap looked filled from either
  direction. There was no implementation anywhere.
- **Interface drift.** Stubs did not even satisfy their consumer's interface —
  the coordinator called `runProductionTests()`, `quickHealthCheck()`,
  `deployDomain()` and `coordinateSharedDatabase()`, none of which existed on the
  modules it held. Every cross-domain path threw `TypeError` on first use. The
  flagship feature had never worked.

**Check.**

- A stub guard that **fails safe**: treat an absent `NODE_ENV` as production and
  refuse to run. Return `success: false`, never `true`.
- Keep a stub inventory in the repo and make the guard's allowlist read from it.
- **An interface conformance test.** Parse the caller for
  `this.modules.<x>.<method>(` and assert each resolves on the real module.
  Static, so it needs no cloud account and runs on every lane. Unit tests miss
  this entirely: each module passes alone, and the caller is tested against
  hand-written fakes that implement whatever it happens to call.

---

## 3. CI gates that do not gate

**Symptom.** A broken artifact publishes. The badge is green.

**Causes, all observed together:**

```yaml
# Advisory, not blocking — the release job runs anyway
- run: npm test
  continue-on-error: true
```

```json
"check:bundle": "node scripts/check-bundle.js || echo 'Bundle check passed'"
```

The script correctly exits non-zero; the `|| echo` masks it. Also: `"docs":
"echo ..."` placeholders that look like checks, and a `release` job declaring
`needs: [test]` while three other required lanes exist.

**And the subtle one:** a CLI flag that *shadows* config rather than extending
it. `jest --testPathIgnorePatterns=...` **replaces** the `jest.config.js` value.
The flag must carry the complete list. This was invisible until the lane became
blocking, then failed 14 suites immediately.

**Check.** Audit every `npm` script for `|| echo`, `|| true` and `echo`-only
bodies. Point branch protection at a single fan-in job that `needs:` every
mandatory lane. Then **prove the gate fails**: commit a deliberately failing test
on a scratch branch and confirm the job goes red and the publish is skipped.

---

## 4. A test suite that disagrees with itself

**Symptom.** Tests pass in isolation, fail in the full run, pass on re-run. Teams
learn to re-run rather than investigate, and the gate stops meaning anything.

**Causes:**

- **Fixture collisions.** `join(tmpdir(), 'name-' + Date.now())` has millisecond
  resolution: two `beforeEach` hooks in the same millisecond get the *same*
  directory, and the first `afterEach` deletes it out from under the second. Use
  `mkdtempSync` — atomically unique by construction.
- **Leakage.** Cleanup in `afterEach` that swallows errors; on Windows a locked
  file makes `rm` throw. One survey found 860 leaked directories in OS temp, and
  it was also a *performance* problem — a suite that takes 4.8 s in isolation
  took 245 s alongside thousands of stale siblings, so the failures presented as
  timeouts.
- **Writes into the repo.** Fixtures under `process.cwd()` or `__dirname` leave
  untracked files after every run.
- **Shared-process env mutation.** With `maxWorkers: 1`, a suite that deletes
  `NODE_ENV` without restoring it changes the environment for every later file —
  and if your stub guard treats absent `NODE_ENV` as production, later suites
  silently run different code paths.

**Check.** One per-run temp root, created in `globalSetup`, removed wholesale in
`globalTeardown`, swept age-gated on the next run so a crash self-heals. Snapshot
and restore `process.env` after each test. Add the fixture directories to
`.gitignore` as a safety net, and a lane with `--detectOpenHandles` and
`forceExit` off, since `forceExit: true` hides leaked handles.

---

## 5. Credential rotation that can lock you out

**Symptom.** Rotation fails midway. The old credential is already invalid.

**Cause.** Ordering. Invalidate-then-create leaves a window where neither
credential works, and a failed create makes it permanent.

**Check.** Fail-safe ordering: **create and verify the new credential before
invalidating the old one.** Verify with a real call, not a 2xx from the create
endpoint. Keep both valid across the overlap; remove the redundant revocation
path. Live contract probes afterwards — old credential rejected, new credential
accepted — because a passing integration suite is necessary and not sufficient.

---

## 6. Idempotency that creates an availability cliff

**Symptom.** Webhooks start returning 500 under load. Root cause turns out to be
a KV write-limit in the deduplication path.

**Cause.** Dedup state storage treated as required. The marker is a *safety
enhancement*; the ack path must not depend on it.

**Check.** Wrap dedup `get`/`put` as best-effort and continue to ack when the
store fails. Add a regression test for "KV put limit exceeded" specifically. The
general rule: **a safety mechanism must not become a liveness dependency.**

---

## 7. D1 migrations and generic CRUD

**Migrations.** Back up before migrating; require explicit confirmation for
destructive operations; log an audit event per step; retry with bounded
exponential backoff and full jitter, classifying transient vs permanent (rethrow
permanent errors unwrapped so the caller keeps the original type and remediation
text).

**Generic CRUD over D1 — identifiers.** Parameter binding protects *values*. It
does nothing for *identifiers*, and generated CRUD layers interpolate them:

```js
`WHERE ${key} = ?`                          // key from the caller
`ORDER BY ${field} ${direction.toUpperCase()}`   // toUpperCase is not sanitising
`SELECT ${fields.join(', ')}`
```

If a route handler turns arbitrary URL query-parameter names into filter keys —
a common convenience — the column position is attacker-controlled over HTTP.

**Check.** Allowlist every identifier against the registered schema and reject
undeclared columns. Quoting is not a substitute: the goal is rejection, not
escaping. The schema is usually already in scope at the call site.

Two companion traps:

- **Tests can encode the vulnerability as expected behaviour.** A suite asserting
  `stringContaining('WHERE status = ? AND age = ?')` — for a column the test
  schema never declared — made the hole look covered and meant fixing it
  required changing tests.
- **Features that exist only in the parser.** A handler emitted `{ $gt: value }`
  for `?field_gt=` and nothing consumed it; `$gt` appeared once in the whole
  source tree, on the line that created it. `?age_gt=30` became
  `WHERE age = ?` bound to an object. Grep for your operator tokens: if they
  appear once, the feature is fiction.

---

## 8. Provisioning and execution backends

**Symptom.** The deploy path cannot run anywhere except a developer's shell.

**Cause.** `spawn('npx', ['wrangler', ...], { shell: true })`. This blocks
running from a Worker, from a web service, or inside a test, and it is also why
rollback cannot be exercised.

**Check.** Define an execution backend interface with two implementations — the
Cloudflare REST API when an `apiToken` and `accountId` are supplied, shelling out
to `wrangler` otherwise — and make orchestrators backend-agnostic. The API path
is what makes the tooling usable from a Worker, testable, *and* callable as an
agent tool; those unlock together.

Prefer a **plan / diff / apply** model with `--dry-run` over imperative
provisioning. It gives a reviewable intermediate representation before any side
effect, which is what both a human reviewer and an agent need.

Preflight the token's capabilities against the operations the plan requires,
rather than discovering a missing permission midway through a partial apply.

---

## 9. Writing findings down

Point-in-time status documents rot and then mislead. In the codebase this came
from, a README advertised "PRODUCTION-READY ✅ VALIDATED / 10/10 Phases Passed"
while a stub inventory in the same repository recorded that no rollback
implementation existed. There were ~233k lines of Markdown against ~72k lines of
JavaScript.

What survived contact with reality were the documents that **cite file and line
and record what was measured** — a verified baseline table, numbered findings, a
stub inventory, acceptance criteria phrased as observable conditions.

When recording a finding: name the file and line, state what you measured, and
give the acceptance condition. If it is not observable, it is not done. Quote a
command rather than a test count — a count is stale within weeks while still
reading as a guarantee.
