/**
 * Open-handle detection lane [E4]
 *
 * The base config sets `forceExit: true`, which kills the process once the tests
 * finish regardless of what is still running. That hides leaks — a timer, socket,
 * watcher or child process left behind by a test — and a leak that is invisible in
 * CI eventually shows up as a hung or slow run.
 *
 * This lane is the base config with the suppression removed and Jest's handle
 * tracing turned on, so leaks fail loudly instead of being papered over.
 *
 * Run with: npm run test:handles
 */

import base from './jest.config.js';

export default {
  ...base,
  // The point of the lane: do not paper over a process that will not exit.
  forceExit: false,
  detectOpenHandles: true,
  // Handle tracing forces in-band execution and adds overhead; keep the reporting
  // terse so the handle report is the signal, not buried in test output.
  verbose: false
};
