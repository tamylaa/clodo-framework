/**
 * Order test files so that suites which mock core modules run last.
 *
 * Seven suites call `jest.unstable_mockModule` on 'fs' or 'fs/promises' and
 * none of them restore. Those registrations live in the worker's ESM mock
 * registry, Jest 29 offers no way to undo them -- there is
 * `unstable_mockModule` and no `unstable_unmockModule`, and `resetModules()`
 * clears the module registry rather than the mock registry -- and
 * `maxWorkers: 1` means every test file shares one worker. The first mocking
 * suite to run therefore poisons every file after it.
 *
 * What that looked like: on Linux, five of the seven ran before the generator
 * suites, so `BaseGenerator` called a mocked `fs.mkdir` (a no-op that
 * resolves), a mocked `fs.access` (resolves, so the directory "exists") and a
 * mocked `fs.writeFile` that rejects with ENOENT. Generation reported success
 * having written nothing, and the failure surfaced layers away as a missing
 * `package.json`, naming neither the generator nor the mock. Printing the
 * function identities from inside the failing write settled it:
 * `fs.writeFile=MOCK fs.mkdir=MOCK fs.access=MOCK`.
 *
 * Nothing about it is platform-specific. The only variable is the order jest
 * enumerates files in, which is why it was total on Linux and invisible here,
 * and why deleting two unrelated test files was once enough to flip a Windows
 * run into the same state. Three suites carry "flaky on cross-platform
 * filesystem timing" notes that describe this and misattribute it.
 *
 * Two fixes were tried and rejected before this one. `jest.resetModules()`
 * after each test does not clear the mock registry; CI still reported MOCK.
 * `maxWorkers: 2` does isolate the mocks, but it lets suites that share state
 * collide instead -- four suites failed and the run went from 213 s to 700 s.
 *
 * Ordering is the smallest change that actually holds: a mock cannot reach a
 * file that has already finished. It is a containment measure, not a cure. The
 * cure is for those suites to inject their filesystem dependency rather than
 * replace the module, and it is worth doing.
 *
 * The list is computed rather than hardcoded so a new mocking suite is caught
 * without anyone remembering this file exists.
 */
const fs = require('fs');
const Sequencer = require('@jest/test-sequencer').default;

/** Matches a module mock of a Node core module, however it is spelled. */
const MOCKS_CORE = /(?:unstable_)?mockModule\s*\(\s*['"](?:node:)?(?:fs|fs\/promises|path|os|child_process)['"]/;

class MockLastSequencer extends Sequencer {
  sort(tests) {
    const ordered = super.sort(tests);
    const mocksCore = (test) => {
      try {
        return MOCKS_CORE.test(fs.readFileSync(test.path, 'utf8'));
      } catch {
        return false;
      }
    };
    const clean = ordered.filter((t) => !mocksCore(t));
    const dirty = ordered.filter(mocksCore);
    return [...clean, ...dirty];
  }
}

module.exports = MockLastSequencer;
