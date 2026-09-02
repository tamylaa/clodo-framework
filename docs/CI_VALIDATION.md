# CI Validation & Release Gate Contract

This repository runs two workflows: a fast validation pass on pull requests, and a
release pipeline on `main`/`master`.

---

## 1. The gate contract

**A lane that cannot fail the build is not a gate.**

Until 2026-09-02 the release pipeline carried `continue-on-error: true` on both of its
test jobs, and the `release` job depended on only one of them. A build with failing tests
could — and would — publish to npm. That is now fixed, and the rules below exist to keep
it fixed.

1. Every job in `.github/workflows/release.yml` except `release` is a **required quality
   lane**.
2. **No lane may use `continue-on-error`.** If a lane is too noisy to block a release, the
   fix is to make it deterministic or move it to an advisory workflow — not to neuter it
   in place.
3. `release` declares `needs:` on **every** required lane. Adding a lane means adding it
   to that list.
4. **No npm script may mask a failure.** Patterns like `some-check || echo 'passed'`
   convert a non-zero exit into a green step. `check:bundle` did exactly this and has been
   corrected.
5. Nobody may waive a gate. A red lane is fixed, reverted, or the release waits.

See `docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md` [A1–A9] for the tracking
tasks behind this contract.

---

## 2. Required lanes (release pipeline)

| Lane | Command | What it proves |
| --- | --- | --- |
| `test` (Framework Tests) | `npm run lint`, `npm run build:ci`, `npm run test:ci` | The framework's own source lints, builds, and passes its core suite. |
| `cli-integration-tests` | `npm test` | The full suite, including CLI integration, passes against a built artifact. |
| `template-hygiene` | `npm run check:templates` | No leaked real domains, secrets, `config/`/`secrets/` directories, or test artifacts in `templates/`. |
| `packaged-artifact` | `node scripts/utilities/test-packaged-artifact.js` | Every entry in `package.json` `exports` resolves in the published tarball layout, and the CLI binaries run. |
| `reliability-gates` | fan-in | Single status check aggregating all of the above. **Point branch protection at this one** so protection does not need editing when lanes change. |

`release` runs `npx semantic-release` and depends on all four functional lanes.

### Branch protection

Require the `reliability-gates` check on `main` and `master`. It fails if any required
lane reports anything other than `success` (including `skipped` and `cancelled`).

---

## 3. Pull request validation

`.github/workflows/validate-on-pr.yml` runs a faster subset for quick feedback:

- `npm run build`
- `npm run check:templates`
- `node scripts/verify-persistence-config.js` — validates that persistence paths default
  to `.clodo-cache/` and that `CLODO_ENABLE_PERSISTENCE` guards are present
- `npm run test:ci-core`
- `npm run lint`

This is a convenience lane. It does not replace the release gates.

---

## 4. Why these particular checks

- **Template hygiene** prevents shipping example/test config and secret artifacts into
  generated services. Templates must use a non-routable placeholder
  the scanner accepts — the repo currently uses `.local` (for example
  `https://upstream.local`). Never `example.com`/`.org`/`.net`, which the scanner
  rejects, and never a real domain.
- **Packaged artifact** catches the failure mode where code works from `src/` but the
  published package is broken — a real risk here, since several modules in `src/`
  re-export implementations from `lib/` and the build rewrites those paths for `dist/`
  depth (see `scripts/utilities/fix-dist-imports.js`).
- **Persistence config** keeps orchestration and secrets persistence opt-in and local.

---

## 5. Adding a check

1. Add a script under `scripts/` that is runnable without the full test harness and exits
   non-zero on failure.
2. Add an npm script for it. Do **not** append `|| echo` or `|| true`.
3. Add it as its own job in `release.yml`.
4. Add the job to both the `release` and `reliability-gates` `needs:` lists.
5. Document the lane in the table above.
