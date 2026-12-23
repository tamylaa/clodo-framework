# Working in this repository

Instructions for coding agents. Humans may find it useful too, but it is written
for an agent arriving with no context and the ability to do real damage quickly.

Read **Traps** before your first edit. Three of them have each cost a shipped
release.

---

## What this package is

A framework for building services on Cloudflare Workers + D1. It is really two
products in one package, and keeping them apart is the single most important
thing to understand:

| | Runs where | Entry point | May import |
| --- | --- | --- | --- |
| **Runtime** | inside a Worker | `@tamyla/clodo-framework/runtime` and the leaf subpaths | nothing from Node |
| **Tooling** | Node: CLI, CI, your build | `@tamyla/clodo-framework` (the root) | anything |

The root entry re-exports both. It reaches ~160 modules and pulls in
`child_process`, `readline`, `fs`, `path`, `http`, `https` and `chalk`, so **it
cannot be bundled for the Workers runtime at all** — `child_process` has no
polyfill even with `nodejs_compat`.

That is not a wart; it is the defect that made the package unusable for its
stated purpose. Every shipped template imported its middleware from the root, so
every generated service failed to build. Nobody reported it because nobody got
that far.

---

## Traps

### 1. `src/` and `lib/` both exist, and some files are in both

There are 18 duplicated basenames. The pattern has varied over time: some
`src/` files are thin re-exports of real implementations in `lib/`, and some are
independent implementations.

Four modules were once stubs in `src/` returning success-shaped values while
complete implementations (600–1000 lines) sat in `lib/`. `lib/shared/deployment/
rollback-manager.js` still looks like an implementation but re-exports back into
`src/`, so the gap looked filled from either direction.

**Before editing anything with a twin: check both copies.** `grep -rn "<name>"
src/ lib/` and read what you find. Fixing the copy nobody imports is a popular
way to spend an afternoon.

Five middleware names exist twice with **incompatible signatures** — decorator
form in `src/worker/integration.js`, preprocess/postprocess form in
`src/middleware/factories.js`; array-arg vs object-arg `createEnvironmentGuard`.
Both are tested. See the header comment in `src/worker/integration.js`.

### 2. The source tree does not run under plain Node

`src/` files import `../lib/...`, which from `src/<dir>/` resolves to
`src/lib/...` — wrong. Two separate mechanisms paper over it:

- **tests**: `moduleNameMapper` in `jest.config.js`
- **dist**: `scripts/utilities/fix-dist-imports.js` in `postbuild`

So `node -e "import('./src/...')"` fails with `ERR_MODULE_NOT_FOUND` on code that
is fine. Reproduce against `dist/` or inside jest, not against `src/`.

### 3. Tests must not write into the repo

Use `createFixtureDir()` from `test/helpers/fixtures.js`. It calls `mkdtempSync`
under a per-run root that `globalTeardown` removes wholesale.

Do not build fixture paths from `Date.now()` (collides at millisecond
resolution), and do not write under `process.cwd()` or `__dirname`. Four call
sites did; a single suite run left 38 untracked files in the working tree. An
earlier survey found 860 leaked directories in OS temp.

### 4. `maxWorkers: 1` — all test files share one process

A suite that mutates `process.env` and does not restore it changes the
environment for every file after it. `jest.setup.js` now snapshots and restores
the environment after each test, so you should not need to care — but do not
remove that hook, and do not add module-scope state to `src/` that tests mutate.

This mattered because `isProductionContext()` in `src/errors/stubGuard.js`
treats an **absent** `NODE_ENV` as production (it fails safe). One suite deleted
`NODE_ENV` without restoring it, silently flipping later suites onto production
code paths.

### 5. A CLI flag that shadows config

`npm run test:ci` passes `--testPathIgnorePatterns` on the command line, which
**replaces** the `jest.config.js` value rather than extending it. The flag must
therefore carry the complete list. Getting this wrong re-collected the nested
`clodo-dev-site` project and failed 14 suites on dependencies this repo does not
install.

Generally: a CLI flag that shadows config is invisible until the config starts
mattering.

### 6. Nothing may run at import time

`export const x = new Thing()` at module scope executed on import. In
`framework-config.js` that meant importing the package searched the filesystem,
read and parsed a config file, validated the environment, wrote to stdout, and
on a validation error threw before the importer's first statement — 1,393 ms of
it. Both copies now use a lazy Proxy.

**Do not log to stdout from library code.** A consumer may be emitting JSON.

---

## Before you commit

```bash
npm run lint                 # src/ only
npm run check:worker-safe    # the gate that matters — see below
npm run check:version        # version.js vs package.json, and no version literals in src/
npm run check:templates
npm test -- --runInBand <paths>   # the suites you touched — note `npm test --`, not bare `npx jest`
```

**Run jest through an npm script, not `npx jest`.** The scripts set
`NODE_OPTIONS=--experimental-vm-modules`; without it jest runs in CJS mode,
`@babel/preset-env` compiles the modules to CommonJS, and any suite using
`import.meta.url` — several do, to find the repo root — dies with
`SyntaxError: Cannot use 'import.meta' outside a module`. The failure looks
like a broken test file and is not one.

Full suite: `npm run test:ci`. A clean run is ~3.5 minutes (213 s, 125 suites,
2353 tests). If it takes 20, something else is touching `dist/` — do not run it
concurrently with `npm run build`, which `rimraf`s `dist/`, because the suites
that import from there then fail in ways that mean nothing.

### `check:worker-safe`

Walks the static import graph from all 27 Worker-facing entry points and fails
on any Node builtin or Node-only dependency, naming the chain. Runs in
`postbuild` against `dist/` and in `ci:validate`.

**If it fails, do not add the module to the allowlist.** The allowlist describes
what Workers provides, which is not negotiable. Either move the offending code
behind a Node-only entry point, or make the import lazy. One stray `readFileSync`
in `FrameworkInfo.js` was enough to taint the whole `./worker` subpath.

When adding an export that runs in a Worker, add its path to `WORKER_ENTRIES` in
`scripts/utilities/check-worker-safe.js` and to `exports` in `package.json`.

---

## Conventions that are load-bearing

**Version.** `package.json` is the source. `src/version/version.js` is generated
from it by `prebuild`; `check:version` fails on drift. Never type a version
literal anywhere else — it was duplicated in three places and shipped stale in
both 4.6.2 and 4.6.3.

`check:version` also scans `src/` for literals that *claim* to be the current
version. Five were still there at 4.6.3: `ServiceMiddlewareGenerator`,
`WorkerIndexGenerator` and `WranglerTomlGenerator` each stamped
`Generated by Clodo Framework v4.4.1` into every file they emitted,
`ReadmeGenerator` stamped `v3.0.0`, and `simple-api.js` `getInfo()` returned
`version: '4.4.1'` to callers. A generated service announced a version that had
not existed for three releases. Historical prose ("as of v4.4.1, middleware is
imported from …") is deliberately *not* matched: it records when something
changed and does not go stale.

There is no `.gitattributes`, so line endings depend on each checkout's
`core.autocrlf`. See the CRLF note below before scripting a rewrite.

**Line endings are CRLF.** Rewriting a whole file with a script that normalises
to LF produces a diff touching every line. Prefer targeted edits; if you script
one, preserve the existing endings.

**Identifiers in SQL are allowlisted, never interpolated.** Values were always
parameterised, but column names and sort directions were interpolated straight
into statements, and `GenericRouteHandler` feeds arbitrary URL query-parameter
names into the column position. Use `_assertColumn` / `_buildWhereClause` /
`_buildOrderByClause` in `GenericDataService`, and the `assertColumn` inside
`SchemaManager.generateSQL`. Quoting is not an acceptable substitute: the point
is to reject undeclared columns.

**Task IDs.** Work is tracked in
`docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md` as `A1`, `C4`, `E6`
and so on. Reference them in commit subjects: `feat(provisioning): … [C4]`.

---

## A warning about this repo's own documentation

Treat claims in Markdown here as **unverified**. The README has advertised
"PRODUCTION-READY ✅ VALIDATED" and "10/10 Phases Passed" while
`docs/STUB_INVENTORY.md`, in the same repository, recorded that there is no
rollback implementation anywhere and that the flagship multi-domain feature
threw `TypeError` on first use.

There are ~233,000 lines of Markdown against ~72,000 lines of JavaScript. Much of
it is point-in-time status that was never revised.

The documents that have held up are the ones that cite file and line and record
what was measured:

- `docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md` — the task list and
  its completion reports, including Findings 1–6
- `docs/STUB_INVENTORY.md` — what is real and what is not
- `docs/RELIABILITY_PLAYBOOK.md`

When you need ground truth, read the code or run the check. When you record a
finding, cite the file and line and say what you measured — that is why those
three are still worth reading.
