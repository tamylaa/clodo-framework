/**
 * FrameworkInfo Unit Tests
 *
 * FrameworkInfo reports the version of the *framework*, as a build-time
 * constant from src/version/version.js.
 *
 * It used to resolve the version by reading a package.json off disk at runtime
 * -- first the consuming service's, then the framework's -- and the previous
 * version of this suite asserted that behaviour by mocking `fs`. That contract
 * is gone, for two reasons:
 *
 *   1. No caller ever used it. Every call site in src/ invokes getVersion()
 *      with no argument (see src/api/frameworkCapabilities.js:29,
 *      src/api/versionCompatibility.js:24 and src/worker/integration.js:111),
 *      so the serviceRoot probe was reachable only from this test.
 *   2. src/worker/integration.js calls getInfo() inside a Worker. The `fs`,
 *      `path` and `url` imports that the probe needed made
 *      @tamyla/clodo-framework/worker impossible to bundle for Cloudflare
 *      Workers at all -- which is the entry point every generated template
 *      imports. One readFileSync tainted the whole subpath.
 *
 * The argument is still accepted and ignored, so existing callers keep working.
 * The suite below therefore tests the constant-version contract, and guards the
 * property that made the change necessary: this module imports nothing from
 * Node.
 */

import { describe, test, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { FrameworkInfo } from '../../src/version/FrameworkInfo.js';
import { FRAMEWORK_VERSION, FRAMEWORK_NAME } from '../../src/version/version.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Build a version string relative to the real one, so these assertions cannot
 * go stale on a release. versionBelow() is a real version lower than the
 * current one; versionAbove() is one higher.
 *
 * versionBelow() borrows across segments. The naive form -- decrement the
 * patch -- yielded '4.7.-1' on 4.7.0, which meetsMinimumVersion correctly
 * rejects as unparseable, so the assertion failed. Every minor and major
 * release ends in '.0', so that form broke on every non-patch release: it was
 * the second gate to block 4.7.0, after the version-sync deadlock.
 */
function versionBelow() {
  const [major, minor, patch] = FRAMEWORK_VERSION.split('.').map(Number);
  if (patch > 0) return `${major}.${minor}.${patch - 1}`;
  if (minor > 0) return `${major}.${minor - 1}.0`;
  if (major > 0) return `${major - 1}.0.0`;
  throw new Error(`no release is below ${FRAMEWORK_VERSION}`);
}

function versionAbove() {
  const [major, minor, patch] = FRAMEWORK_VERSION.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

describe('FrameworkInfo', () => {
  describe('getVersion', () => {
    test('returns the framework version as a build-time constant', () => {
      expect(FrameworkInfo.getVersion()).toBe(FRAMEWORK_VERSION);
    });

    test('agrees with package.json, the single source of truth', () => {
      const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
      expect(FrameworkInfo.getVersion()).toBe(pkg.version);
    });

    test('ignores the legacy serviceRoot argument instead of throwing', () => {
      // Kept for backwards compatibility with callers written against the
      // filesystem-probing version.
      expect(FrameworkInfo.getVersion('/no/such/service')).toBe(FRAMEWORK_VERSION);
      expect(FrameworkInfo.getVersion(null)).toBe(FRAMEWORK_VERSION);
    });

    test('never returns a range or a non-semver string', () => {
      expect(FrameworkInfo.getVersion()).toMatch(/^\d+\.\d+\.\d+/);
    });
  });

  describe('getInfo', () => {
    test('returns complete framework information', () => {
      const info = FrameworkInfo.getInfo();

      expect(info).toEqual({
        name: FRAMEWORK_NAME,
        version: FRAMEWORK_VERSION,
        detected: true,
        timestamp: expect.any(String),
        environment: {
          runtime: 'node',
          node: process.version,
          platform: process.platform,
          arch: process.arch
        }
      });
    });

    test('reports a parseable timestamp', () => {
      const { timestamp } = FrameworkInfo.getInfo();
      expect(Number.isNaN(Date.parse(timestamp))).toBe(false);
    });

    test('describes the runtime without assuming process exists', () => {
      // In a Worker there is no `process`; describeRuntime() must report
      // 'worker' and 'unknown' rather than throwing on process.versions.
      const saved = globalThis.process;
      try {
        // eslint-disable-next-line no-global-assign
        delete globalThis.process;
        expect(FrameworkInfo.getInfo().environment).toEqual({
          runtime: 'worker',
          node: 'unknown',
          platform: 'unknown',
          arch: 'unknown'
        });
      } finally {
        globalThis.process = saved;
      }
    });
  });

  describe('meetsMinimumVersion', () => {
    test('returns true when the framework version meets the minimum', () => {
      expect(FrameworkInfo.meetsMinimumVersion(versionBelow())).toBe(true);
      expect(FrameworkInfo.meetsMinimumVersion(FRAMEWORK_VERSION)).toBe(true);
      expect(FrameworkInfo.meetsMinimumVersion('0.0.1')).toBe(true);
    });

    test('returns false when the framework version is below the minimum', () => {
      expect(FrameworkInfo.meetsMinimumVersion(versionAbove())).toBe(false);
      expect(FrameworkInfo.meetsMinimumVersion('999.0.0')).toBe(false);
    });

    test('compares segment by segment, not lexically', () => {
      // '4.10.0' > '4.9.0' numerically but not as strings.
      expect(FrameworkInfo.meetsMinimumVersion('1.2.3')).toBe(true);
      expect(FrameworkInfo.meetsMinimumVersion('1.10.0')).toBe(true);
    });

    test('treats a shorter minimum as zero-padded', () => {
      const [major] = FRAMEWORK_VERSION.split('.');
      expect(FrameworkInfo.meetsMinimumVersion(major)).toBe(true);
      expect(FrameworkInfo.meetsMinimumVersion(`${major}.0`)).toBe(true);
    });

    test('ignores a pre-release suffix on the minimum', () => {
      expect(FrameworkInfo.meetsMinimumVersion(`${versionBelow()}-beta.1`)).toBe(true);
      expect(FrameworkInfo.meetsMinimumVersion(`${versionAbove()}-beta.1`)).toBe(false);
    });

    test('fails closed on a minimum it cannot parse', () => {
      // This used to return true: an unparseable minimum became a series of
      // zeroes, so every comparison passed and the guard did nothing.
      for (const bad of ['not-a-version', '', '   ', 'v4.0.0', '^4.0.0', 'latest', null, undefined, {}, []]) {
        expect(FrameworkInfo.meetsMinimumVersion(bad)).toBe(false);
      }
    });
  });

  describe('worker safety', () => {
    test('imports nothing from Node', () => {
      // The regression this guards: `import { readFileSync } from 'fs'` here
      // made @tamyla/clodo-framework/worker unbundleable for Cloudflare
      // Workers, because integration.js calls getInfo(). npm run
      // check:worker-safe walks the whole graph; this keeps the signal local
      // to the file that caused it.
      const source = readFileSync(
        resolve(repoRoot, 'src', 'version', 'FrameworkInfo.js'),
        'utf8'
      );
      const specifiers = [...source.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)]
        .map((match) => match[1]);

      expect(specifiers.length).toBeGreaterThan(0);
      for (const specifier of specifiers) {
        expect(specifier.startsWith('.')).toBe(true);
      }
      expect(source).not.toMatch(/require\s*\(/);
    });
  });
});
