/**
 * Keep types/runtime.d.ts honest about src/runtime.js.
 *
 * Hand-written declarations drift from the code they describe, and the drift is
 * invisible: `tsc --noEmit` type-checks the declaration file against itself, not
 * against the JavaScript. A consumer then imports a name their editor promised
 * and gets `undefined` at runtime.
 *
 * This repository had already reached the failure mode this guards against —
 * 15 of 42 export subpaths had no declarations at all, including every module a
 * Worker imports — so the declarations are new and worth pinning while they are
 * still accurate.
 *
 * Checks one direction only: declared but not exported, which is the one that
 * lies to consumers. The reverse -- exported but not declared, so the consumer
 * silently gets `any` -- is not asserted, because the runtime entry re-exports
 * the reliability primitives, error types and binding helpers through
 * `export * from './utilities/index.js'`, and their declarations are not
 * hand-written yet. An allowlist of those names would go stale faster than it
 * would catch anything. The omission is recorded in types/runtime.d.ts.
 */

import { describe, test, expect, beforeAll } from '@jest/globals';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** @returns {Set<string>} value-level names the .d.ts promises */
function declaredValues() {
  const dts = readFileSync(resolve(repoRoot, 'types/runtime.d.ts'), 'utf8');
  const names = new Set();
  for (const m of dts.matchAll(/export declare (?:class|function|const)\s+(\w+)/g)) {
    names.add(m[1]);
  }
  return names;
}

describe('types/runtime.d.ts matches src/runtime.js', () => {
  let runtime;
  let declared;

  beforeAll(async () => {
    // Import the source entry, not dist/, so the check runs before a build.
    runtime = await import('../../src/runtime.js');
    declared = declaredValues();
  });

  test('the declaration file declares a meaningful number of values', () => {
    // Guards the regex: if it stops matching, the assertions below go vacuous.
    expect(declared.size).toBeGreaterThan(20);
  });

  test('every declared value is actually exported', () => {
    const missing = [...declared].filter((name) => !(name in runtime));
    expect(missing).toEqual([]);
  });

  test('no declared value is exported as undefined', () => {
    // A name can be present in the module namespace and still be undefined, for
    // example after a re-export of something that moved.
    const undefinedExports = [...declared].filter(
      (name) => name in runtime && runtime[name] === undefined
    );
    expect(undefinedExports).toEqual([]);
  });

  test('declared classes and functions have the declared kind', () => {
    const dts = readFileSync(resolve(repoRoot, 'types/runtime.d.ts'), 'utf8');
    const wrongKind = [];

    for (const m of dts.matchAll(/export declare (class|function)\s+(\w+)/g)) {
      const [, kind, name] = m;
      if (!(name in runtime)) continue; // covered by the test above
      if (typeof runtime[name] !== 'function') {
        wrongKind.push(`${name}: declared ${kind}, got ${typeof runtime[name]}`);
      }
    }

    expect(wrongKind).toEqual([]);
  });
});
