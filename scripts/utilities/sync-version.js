#!/usr/bin/env node
/**
 * Sync (or verify) src/version/version.js against package.json.
 *
 * The framework version used to live in three places: package.json,
 * `FRAMEWORK_VERSION` in src/index.js, and a runtime `readFileSync` of
 * package.json in FrameworkInfo. The copies drifted and were hand-corrected
 * twice (5821c96, f9f11df). Now package.json is the source and
 * src/version/version.js is generated from it.
 *
 *   node scripts/utilities/sync-version.js          # write
 *   node scripts/utilities/sync-version.js --check  # verify, exit 1 on drift
 */

import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const pkgPath = resolve(repoRoot, 'package.json');
const versionPath = resolve(repoRoot, 'src', 'version', 'version.js');

const checkOnly = process.argv.includes('--check');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const source = readFileSync(versionPath, 'utf8');

const match = source.match(/export const FRAMEWORK_VERSION = '([^']*)';/);
if (!match) {
  console.error('sync-version: could not find FRAMEWORK_VERSION in src/version/version.js');
  process.exit(1);
}

const declared = match[1];

if (declared === pkg.version) {
  console.log(`sync-version: version.js matches package.json (${pkg.version})`);
  process.exit(0);
}

if (checkOnly) {
  console.error(
    `sync-version: DRIFT — package.json is ${pkg.version} but src/version/version.js says ${declared}.\n` +
    '              Run `npm run sync:version` (or `node scripts/utilities/sync-version.js`).'
  );
  process.exit(1);
}

writeFileSync(
  versionPath,
  source.replace(
    /export const FRAMEWORK_VERSION = '[^']*';/,
    `export const FRAMEWORK_VERSION = '${pkg.version}';`
  ),
  'utf8'
);
console.log(`sync-version: updated version.js ${declared} -> ${pkg.version}`);
