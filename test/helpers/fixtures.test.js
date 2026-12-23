/**
 * Fixture helper tests [E6]
 *
 * The first block is the regression: `join(tmpdir(), 'x-' + Date.now())` returns
 * the same path for two callers in the same millisecond, so one test's cleanup
 * deleted another's working directory mid-run.
 *
 * See docs/IMPLEMENTATION_TODO_RELIABILITY_AND_PROVISIONING.md [E6]
 */

import { describe, it, expect } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  createFixtureDir,
  removeFixtureDir,
  getRunRoot,
  isInsideRunRoot,
  RUN_ROOT_PREFIX
} from './fixtures.js';

describe('fixture directory uniqueness [E6 regression]', () => {
  it('never collides, even for many creations in the same millisecond', () => {
    const started = Date.now();
    const dirs = Array.from({ length: 200 }, () => createFixtureDir('collision-probe'));

    try {
      // Sanity: the batch really did span very few milliseconds, which is the
      // condition under which the old Date.now() scheme collided.
      expect(Date.now() - started).toBeLessThan(2000);

      expect(new Set(dirs).size).toBe(dirs.length);
      for (const dir of dirs) expect(fs.existsSync(dir)).toBe(true);
    } finally {
      // Reclaim immediately rather than leaving 200 entries in the run root for the
      // rest of the run. Global teardown would collect them, but a directory with
      // hundreds of siblings slows subsequent fixture creation on NTFS.
      for (const dir of dirs) removeFixtureDir(dir);
    }
  });

  it('demonstrates the defect the helper replaces', () => {
    // The old pattern, evaluated twice in a tight loop: identical paths.
    const oldStyle = () => path.join(os.tmpdir(), 'clodo-router-test-' + Date.now());
    const a = oldStyle();
    const b = oldStyle();
    if (a === b) {
      // The collision the helper prevents. Not asserted as always-true, since a
      // slow machine could tick over the millisecond between the two calls.
      expect(a).toBe(b);
    }

    const c = createFixtureDir('probe');
    const d = createFixtureDir('probe');
    expect(c).not.toBe(d);
  });

  it('creates the directory, empty and writable', () => {
    const dir = createFixtureDir('writable');
    expect(fs.existsSync(dir)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual([]);

    fs.writeFileSync(path.join(dir, 'probe.txt'), 'ok');
    expect(fs.readFileSync(path.join(dir, 'probe.txt'), 'utf8')).toBe('ok');
  });

  it('sanitises labels into safe path segments', () => {
    const dir = createFixtureDir('../../escape attempt/../x');
    expect(path.basename(dir)).not.toContain('..');
    expect(path.basename(dir)).not.toContain('/');
    expect(isInsideRunRoot(dir)).toBe(true);
  });

  it('tolerates an empty or odd label', () => {
    expect(fs.existsSync(createFixtureDir(''))).toBe(true);
    expect(fs.existsSync(createFixtureDir('!!!'))).toBe(true);
    expect(fs.existsSync(createFixtureDir())).toBe(true);
  });
});

describe('run root containment', () => {
  it('places every fixture inside a single per-run root', () => {
    const root = getRunRoot();
    expect(path.basename(root).startsWith(RUN_ROOT_PREFIX)).toBe(true);

    for (const label of ['a', 'b', 'c']) {
      expect(isInsideRunRoot(createFixtureDir(label))).toBe(true);
    }
  });

  it('rejects paths outside the run root', () => {
    // This is the invariant global teardown relies on: anything written outside
    // the run root will not be collected.
    expect(isInsideRunRoot(os.tmpdir())).toBe(false);
    expect(isInsideRunRoot(process.cwd())).toBe(false);
    expect(isInsideRunRoot(null)).toBe(false);
  });

  it('the run root is under the OS temp dir, not the repo', () => {
    expect(path.resolve(getRunRoot()).startsWith(path.resolve(os.tmpdir()))).toBe(true);
    expect(path.resolve(getRunRoot()).startsWith(path.resolve(process.cwd()))).toBe(false);
  });
});

describe('removeFixtureDir', () => {
  it('removes a directory and its contents', () => {
    const dir = createFixtureDir('removable');
    fs.mkdirSync(path.join(dir, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'nested', 'f.txt'), 'x');

    expect(removeFixtureDir(dir)).toBe(true);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('never throws on a missing or invalid path', () => {
    // Cleanup failure must not fail a passing test — the old afterEach blocks
    // swallowed errors precisely because rm is unreliable on Windows.
    expect(() => removeFixtureDir(path.join(os.tmpdir(), 'clodo-does-not-exist-xyz'))).not.toThrow();
    expect(removeFixtureDir(null)).toBe(false);
    expect(removeFixtureDir('')).toBe(false);
  });
});
