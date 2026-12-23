# Stub Inventory

**Last verified:** 2026-09-02 (framework 4.6.1)

A *stub* here means a module that accepts a call, performs none of the work it names, and
returns a success-shaped value. These are more dangerous than missing code: a caller
cannot tell the difference between "it worked" and "nothing happened."

This file is the allowlist referenced by `CRITICAL_PATH_STUBS` in
`src/errors/stubGuard.js`. Keep the two in sync.

Tracking: `docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md` [B1–B8].

---

## 1. Resolved — real implementations wired in

These four were stubs in `src/` while a complete implementation already existed in `lib/`.
They now re-export the real code.

| Module | Was | Now | Real implementation |
| --- | --- | --- | --- |
| `src/deployment/auditor.js` | 4 methods returning random ids and `status: 'recorded'` | Re-export | `lib/shared/deployment/auditor.js` (969 lines, 21 methods) |
| `src/deployment/validator.js` | `validate()` returned `{ valid: true }` for **any** config | Re-export | `lib/shared/deployment/validator.js` (807 lines, 28 methods) |
| `src/cloudflare/domain-discovery.js` | `validateDomain()` returned `{ valid: true, found: true }` for **any** domain | Re-export | `lib/shared/cloudflare/domain-discovery.js` (636 lines, 20 methods) |
| `src/production-tester/index.js` | `healthCheck()` returned `{ healthy: true }` for **any** URL | Re-export | `lib/shared/production-tester/core.js` + `lib/shared/monitoring/health-checker.js` |

### Why this mattered more than "returns fake success"

`CrossDomainCoordinator` — the only consumer — calls
`validator.validateDeploymentReadiness()`, `domainDiscovery.discoverDomainConfig()`,
`auditor.logAuditEvent()` and `productionTester.runProductionTests()`.

**None of those methods existed on the stubs.** The stubs did not merely lie; they did not
satisfy their own consumer's interface, so every cross-domain coordination path threw
`TypeError: ... is not a function` on first use. The re-exports restore three of those
four methods exactly. The fourth is covered below.

---

## 2. Active stubs — guarded, must not reach production

Both refuse to run when `isProductionContext()` is true, and neither reports success any
more.

| Module | Task | Status |
| --- | --- | --- |
| `src/deployment/rollback-manager.js` | **B3** | Guarded. No implementation exists anywhere. |
| `src/service-management/ServiceCreator.js` | **B7** | Guarded. Real generation lives in `GenerationEngine`; decide between implementing or deleting. |
| `ServiceOrchestrator.generateWithLegacyCreator()` | **B7** | Guarded. Dead code (no callers) that fabricated a `generatedFiles` list without writing files. |

### The rollback circular re-export

`lib/shared/deployment/rollback-manager.js` looks like the "full implementation" its
counterpart's header comment promises. It is eight lines that re-export
`@tamyla/clodo-framework/deployment`, which resolves back to `src/deployment/rollback-manager.js`
— the stub. The gap appeared filled from either direction.

**There is no rollback implementation in this repository.** Any runbook or document
claiming deployments are rollback-protected is wrong until B3 lands.

---

## 3. Known API gaps (not stubs — honest absences)

| Gap | Caller | Task |
| --- | --- | --- |
| URL-scoped *full suite* runner (`runProductionTests(url, options)`) | `cross-domain-coordinator.js:611` | **B6** |
| `productionTester.quickHealthCheck()` as an instance method | `cross-domain-coordinator.js:1007` | **B6** |

The real `ProductionTester` is environment-scoped (`runFullTestSuite(environment)`).
URL-scoped probing is provided by `quickHealthCheck(url)` and
`comprehensiveHealthCheck(url)`, exported from `src/production-tester/index.js` as module
functions. B6 unifies these into a single post-deploy probe runner.

Use `notImplemented()` from `src/errors/stubGuard.js` for gaps like these — it always
throws, and names the tracking task and the supported alternative.

---

## 4. Also verified as fabricating output

`ServiceOrchestrator.js:761-766` — six config extractors returning hardcoded
`'generic'`, `'unknown'`, `'development'`, `null`, `null`, `[]` regardless of input,
silently corrupting `update` and `diagnose` flows. Tracked as **B5**. Not stub-guarded,
because the fix is to read real config rather than to refuse.

---

## 5. Rules

1. A new stub on a critical path must call `assertNotStub()` and be listed here in the
   same commit.
2. A stub must never return a success-shaped value. Return `{ success: false, stub: true, reason }`
   so a caller that ignores the guard still cannot mistake it for real work.
3. Before writing an implementation, **search `lib/` first** — four of six stubs already
   had one.
4. Beware re-export loops. `lib/` modules that re-export `@tamyla/clodo-framework/*` may
   resolve back into `src/`.
5. Prefer `notImplemented()` over a stub whenever there is no behaviour to fall back to.
