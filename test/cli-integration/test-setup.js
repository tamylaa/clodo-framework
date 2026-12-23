/**
 * CLI Integration Test Setup
 *
 * Previously this file created a single fixed directory (<tmpdir>/clodo-cli-tests)
 * and deleted it wholesale in both `beforeAll` and `afterAll`. Because every CLI
 * suite shared that one path, one suite's setup or teardown could delete another
 * suite's working directory while it was still in use — a direct cause of
 * intermittent "file not found" failures.
 *
 * Fixture lifecycle is now handled globally:
 *
 *   - test/helpers/globalSetup.js creates one per-run root and sweeps stale roots
 *     from crashed runs.
 *   - test/helpers/fixtures.js hands out atomically-unique directories inside it.
 *   - test/helpers/globalTeardown.js removes the root wholesale.
 *
 * No per-suite wipe is needed, and none should be reintroduced: deleting a shared
 * path is exactly the hazard that was removed.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [E6].
 */

export {};
