#!/usr/bin/env node
/**
 * Build the standalone Worker-runtime package from dist/.
 *
 * Why this exists
 * ---------------
 * @tamyla/clodo-framework is two products in one package: a Worker runtime and
 * a Node toolchain. The root entry reaches ~160 modules and pulls in
 * child_process, readline, fs, http and chalk, so it cannot be bundled for the
 * Workers runtime at all. Every published version — all 99, from 1.0.0 through
 * 4.6.3 — fails `esbuild --platform=browser --conditions=worker` from the root,
 * and the templates it ships import that root, so no published version has ever
 * produced a buildable service.
 *
 * The Worker-safe subset does not have that problem: 65 files, zero
 * dependencies, every entry point gated by scripts/utilities/check-worker-safe.js.
 * This script extracts exactly that subset into its own package, so it can be
 * installed and used without dragging a CLI into a Worker bundle.
 *
 * It generates from dist/, never from src/, for two reasons: dist/ has already
 * been through postbuild's import rewriting (src/ files import '../lib/...',
 * which does not resolve under plain Node — see AGENTS.md), and generating from
 * a build means this package inherits every gate the build runs rather than
 * re-implementing them. Nothing is copied out of src/, so this adds no third
 * copy to the src//lib/ duplication the repository already carries.
 *
 *   node scripts/build-runtime-package.js            # build
 *   node scripts/build-runtime-package.js --verify   # build, then bundle-test
 */

import {
  readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, copyFileSync,
  readdirSync, statSync
} from 'fs';
import { resolve, dirname, join, relative } from 'path';
import { fileURLToPath } from 'url';


const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const distRoot = resolve(repoRoot, 'dist');
const outRoot = resolve(repoRoot, 'build', 'clodo-runtime');

const verify = process.argv.includes('--verify');

// ─────────────────────────────────────────────────────────── the package ──

/** Name and version of the package being produced. */
const PKG_NAME = '@tamyla/clodo-runtime';
const PKG_VERSION = '0.1.4';

const sourcePkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));

/** Filled in by build(), reported at the end. */
const buildStats = { typed: 0, declarations: 0 };

/**
 * @param {string} dir
 * @returns {string[]} every .d.ts file under dir, recursively
 */
function walkDeclarations(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkDeclarations(full));
    else if (entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

// ────────────────────────────────────────────────────────── graph walker ──

/**
 * Strip comments before scanning for import specifiers.
 *
 * Needed because the naive specifier regex spans lines: in
 * reliability/ReliabilityPolicy.js an `export const` four lines above a comment
 * reading `from "rolled back partially"` produced a phantom bare specifier.
 * check-worker-safe.js tolerates that (a phantom only matters if it happens to
 * name a Node builtin) but a file collector cannot.
 *
 * @param {string} source
 * @returns {string}
 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

const SPECIFIER = new RegExp(
  [
    // import ... from 'x' / export ... from 'x'
    String.raw`(?:^|\n)\s*(?:import|export)\b[^;\n]*?\bfrom\s*['"]([^'"]+)['"]`,
    // bare side-effect import 'x'
    String.raw`(?:^|\n)\s*import\s*['"]([^'"]+)['"]`,
    // dynamic import('x')
    String.raw`\bimport\(\s*['"]([^'"]+)['"]\s*\)`
  ].join('|'),
  'g'
);

/**
 * @param {string} spec
 * @param {string} fromFile
 * @returns {string|null} absolute path, or null when not a resolvable relative
 */
function resolveRelative(spec, fromFile) {
  if (!spec.startsWith('.')) return null;
  const p = resolve(dirname(fromFile), spec);
  if (existsSync(p) && p.endsWith('.js')) return p;
  if (existsSync(`${p}.js`)) return `${p}.js`;
  if (existsSync(join(p, 'index.js'))) return join(p, 'index.js');
  return null;
}

/**
 * Walk the static import graph from the given entry points.
 *
 * @param {string[]} entries absolute paths
 * @returns {{files: string[], bare: string[]}}
 */
function traceGraph(entries) {
  const seen = new Set();
  const bare = new Set();
  const stack = [...entries];

  while (stack.length > 0) {
    const file = stack.pop();
    if (!file || seen.has(file)) continue;
    seen.add(file);

    let source;
    try {
      source = stripComments(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }

    SPECIFIER.lastIndex = 0;
    let match;
    while ((match = SPECIFIER.exec(source)) !== null) {
      const spec = match[1] ?? match[2] ?? match[3];
      if (!spec) continue;
      if (spec.startsWith('.')) {
        const next = resolveRelative(spec, file);
        if (next) stack.push(next);
      } else {
        bare.add(spec.replace(/^node:/, ''));
      }
    }
  }

  return { files: [...seen].sort(), bare: [...bare].sort() };
}

// ───────────────────────────────────────────────────── worker-safe subset ──

/**
 * The subpaths to carry over, read from the source package's own exports map
 * intersected with the traced graph. Deriving it rather than listing it means a
 * subpath cannot be forgotten here when it is added there.
 *
 * @param {Set<string>} safeFiles dist-relative, forward slashes
 * @returns {Array<[string, string]>} [subpath, dist-relative target]
 */
function workerSafeSubpaths(safeFiles) {
  const out = [];
  for (const [subpath, target] of Object.entries(sourcePkg.exports ?? {})) {
    const file = typeof target === 'string'
      ? target
      : (target.default ?? target.import ?? target.require);
    if (typeof file !== 'string') continue;
    const normalized = file.replace(/^\.\//, '');
    if (!normalized.startsWith('dist/')) continue;
    if (safeFiles.has(normalized)) out.push([subpath, normalized]);
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

// ─────────────────────────────────────────────────────────────── the build ──

function readWorkerEntries() {
  const source = readFileSync(
    resolve(repoRoot, 'scripts', 'utilities', 'check-worker-safe.js'),
    'utf8'
  );
  const block = source.match(/WORKER_ENTRIES\s*=\s*\[([\s\S]*?)\]/);
  if (!block) throw new Error('could not read WORKER_ENTRIES from check-worker-safe.js');
  return [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function build() {
  if (!existsSync(distRoot)) {
    console.error('build-runtime-package: dist/ is missing. Run `npm run build` first.');
    process.exit(1);
  }

  const entries = readWorkerEntries();
  const { files, bare } = traceGraph(entries.map((e) => resolve(distRoot, e)));

  if (bare.length > 0) {
    console.error(
      'build-runtime-package: the Worker-safe graph reaches bare specifiers, so the\n' +
      '                       package would not have zero dependencies:\n' +
      bare.map((b) => `    ${b}`).join('\n')
    );
    process.exit(1);
  }

  const distRelative = files.map(
    (f) => 'dist/' + relative(distRoot, f).replace(/\\/g, '/')
  );
  const safeSet = new Set(distRelative);
  const subpaths = workerSafeSubpaths(safeSet);

  // Fresh output tree.
  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });

  let bytes = 0;
  for (let i = 0; i < files.length; i++) {
    const dest = resolve(outRoot, distRelative[i]);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(files[i], dest);
    bytes += readFileSync(files[i]).length;
  }

  // types/ — the hand-written runtime declarations plus the ones generated
  // from JSDoc by `npm run build:types` (tsconfig.types.json).
  mkdirSync(resolve(outRoot, 'types'), { recursive: true });
  copyFileSync(
    resolve(repoRoot, 'types', 'runtime.d.ts'),
    resolve(outRoot, 'types', 'runtime.d.ts')
  );

  const generatedRoot = resolve(repoRoot, 'types', 'generated');
  if (!existsSync(generatedRoot)) {
    console.error(
      'build-runtime-package: types/generated is missing. Run `npm run build:types`\n' +
      '                       first, or `npm run build:runtime`, which does both.'
    );
    process.exit(1);
  }
  let declarations = 0;
  for (const file of walkDeclarations(generatedRoot)) {
    const rel = relative(generatedRoot, file).replace(/\\/g, '/');
    const dest = resolve(outRoot, 'types', 'generated', rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
    declarations++;
  }

  copyFileSync(resolve(repoRoot, 'LICENSE'), resolve(outRoot, 'LICENSE'));
  copyFileSync(
    resolve(repoRoot, 'packaging', 'clodo-runtime', 'README.md'),
    resolve(outRoot, 'README.md')
  );
  copyFileSync(
    resolve(repoRoot, 'packaging', 'clodo-runtime', 'CHANGELOG.md'),
    resolve(outRoot, 'CHANGELOG.md')
  );

  // package.json
  const exportsMap = {};
  const untyped = [];
  let typed = 0;
  for (const [subpath, target] of subpaths) {
    // './runtime' keeps the hand-written declarations: they carry the
    // middleware lifecycle, the generic GenericDataService<T> and the query
    // operators, which JSDoc cannot express as precisely. Every leaf subpath
    // resolves to its generated declaration.
    if (subpath === './runtime') {
      exportsMap[subpath] = { types: './types/runtime.d.ts', default: `./${target}` };
      typed++;
      continue;
    }
    const dts = './types/generated/' + target.replace(/^dist\//, '').replace(/\.js$/, '.d.ts');
    if (existsSync(resolve(outRoot, dts))) {
      exportsMap[subpath] = { types: dts, default: `./${target}` };
      typed++;
    } else {
      // Shipping the subpath untyped would be a silent downgrade: the import
      // keeps working and the consumer just loses checking, which is how the
      // types went missing in the first place. 26/26 are typed today, so treat
      // any gap as a regression and say which.
      untyped.push(`${subpath} (expected ${dts})`);
      exportsMap[subpath] = `./${target}`;
    }
  }

  if (untyped.length > 0) {
    console.error(
      `build-runtime-package: ${untyped.length} subpath(s) have no generated\n` +
      '                       declaration. Run `npm run build:types`, or check\n' +
      '                       tsconfig.types.json covers them:\n' +
      untyped.map((u) => `    ${u}`).join('\n')
    );
    process.exit(1);
  }
  exportsMap['.'] = { types: './types/runtime.d.ts', default: './dist/runtime.js' };
  exportsMap['./package.json'] = './package.json';
  buildStats.typed = typed;
  buildStats.declarations = declarations;

  const pkg = {
    name: PKG_NAME,
    version: PKG_VERSION,
    description:
      'Ergonomic, typed helpers for Cloudflare Workers bindings — KV, R2, D1, ' +
      'Vectorize, Queues, Workers AI, Durable Objects, Analytics Engine and ' +
      'Email. Zero dependencies, one import per binding, bundles for the ' +
      'Workers runtime.',
    type: 'module',
    license: sourcePkg.license,
    author: sourcePkg.author,
    // npm renders homepage/repository/bugs as the three sidebar links. The
    // organisation site does not mention this package, and the repository root
    // is the deprecated framework's, so both point at the package's own
    // directory, which holds its README and CHANGELOG.
    repository: { ...sourcePkg.repository, directory: 'packaging/clodo-runtime' },
    homepage:
      'https://github.com/tamylaa/clodo-framework/tree/main/packaging/clodo-runtime',
    bugs: sourcePkg.bugs,
    keywords: [
      'cloudflare', 'cloudflare-workers', 'workers', 'd1', 'kv', 'r2',
      'durable-objects', 'vectorize', 'queues', 'workers-ai', 'bindings',
      'edge', 'serverless', 'typescript'
    ],
    // Reordered so the headline subpath is first.
    exports: Object.fromEntries(
      [['.', exportsMap['.']], ...Object.entries(exportsMap).filter(([k]) => k !== '.')]
    ),
    types: './types/runtime.d.ts',
    // The generated declarations reference Cloudflare's ambient binding types
    // (KVNamespace, R2Bucket, D1Database, Queue, VectorizeIndex, Fetcher,
    // DurableObjectState, AnalyticsEngineDataset, ExecutionContext). Optional,
    // because the runtime code needs none of it: a JavaScript consumer can skip
    // it, while a TypeScript one almost certainly has it already.
    peerDependencies: { '@cloudflare/workers-types': '>=4.0.0' },
    peerDependenciesMeta: { '@cloudflare/workers-types': { optional: true } },
    // Measured: the minimal template's imports bundle to 5.2 kB as declared and
    // 4.7 kB with sideEffects:false — 0.5 kB, so this is not where the size win
    // comes from; the 26 per-binding subpaths are. It is declared because it is
    // true: nothing here relies on a side effect at import time. Do not sell it
    // as the headline — the package description said "tree-shakeable" until
    // 0.1.2 and that overstated a 0.5 kB effect.
    sideEffects: false,
    files: ['dist', 'types', 'README.md', 'CHANGELOG.md', 'LICENSE'],
    publishConfig: { access: 'public' }
  };

  // Every target in the exports map must exist in the output tree. A wrong path
  // here is invisible until someone installs the package and their import
  // fails, which is exactly the class of defect this package exists to escape.
  const dangling = [];
  for (const [subpath, entry] of Object.entries(pkg.exports)) {
    // './package.json' is written by the very next statement.
    if (subpath === './package.json') continue;
    const targets = typeof entry === 'string'
      ? [entry]
      : Object.values(entry).filter((v) => typeof v === 'string');
    for (const target of targets) {
      if (!existsSync(resolve(outRoot, target))) dangling.push(`${subpath} -> ${target}`);
    }
  }
  if (dangling.length > 0) {
    console.error(
      `build-runtime-package: ${dangling.length} exports entry/entries point at files\n` +
      '                       that were not written:\n' +
      dangling.map((d) => `    ${d}`).join('\n')
    );
    process.exit(1);
  }

  writeFileSync(
    resolve(outRoot, 'package.json'),
    JSON.stringify(pkg, null, 2) + '\n',
    'utf8'
  );

  return { files: distRelative, bytes, subpaths, entries };
}

// ────────────────────────────────────────────────────────────── verifying ──

/**
 * Bundle every subpath for the Workers target. This is the check all 99
 * published versions of the source package fail.
 *
 * Uses esbuild's JS API rather than shelling out: Node 20+ refuses to spawn
 * npx.cmd without `shell: true` (CVE-2024-27980) and an args array with
 * `shell: true` is concatenated unescaped (DEP0190), so there is no good way to
 * invoke the CLI on Windows. The API also reports metafile output, which is how
 * the bundled size below is measured.
 *
 * @param {Array<[string, string]>} subpaths
 * @returns {Promise<{failures: Array<{subpath: string, unresolved: string[]}>, sizes: Map<string, number>}>}
 */
async function verifyBundles(subpaths) {
  const esbuild = await import('esbuild');
  const failures = [];
  const sizes = new Map();

  for (const [subpath, target] of subpaths) {
    try {
      const result = await esbuild.build({
        entryPoints: [resolve(outRoot, target)],
        bundle: true,
        format: 'esm',
        platform: 'browser',
        conditions: ['worker', 'browser'],
        write: false,
        logLevel: 'silent',
        metafile: true,
        absWorkingDir: outRoot
      });
      sizes.set(subpath, result.outputFiles.reduce((n, f) => n + f.contents.length, 0));
    } catch (err) {
      const unresolved = (err.errors ?? [])
        .map((e) => e.text.match(/Could not resolve "([^"]+)"/)?.[1])
        .filter(Boolean);
      failures.push({
        subpath,
        unresolved: unresolved.length > 0
          ? [...new Set(unresolved)]
          : [(err.errors?.[0]?.text ?? err.message).slice(0, 120)]
      });
    }
  }

  return { failures, sizes };
}

// ─────────────────────────────────────────────────────────────────── main ──

const result = build();

console.log(`build-runtime-package: ${PKG_NAME}@${PKG_VERSION}`);
console.log(`  files        ${result.files.length}`);
console.log(`  raw size     ${(result.bytes / 1024).toFixed(1)} kB`);
console.log(`  subpaths     ${result.subpaths.length}`);
console.log('  dependencies none');
console.log(
  `  declarations ${buildStats.declarations} .d.ts files, ` +
  `${buildStats.typed}/${result.subpaths.length} subpaths typed`
);
console.log(`  output       ${relative(repoRoot, outRoot).replace(/\\/g, '/')}`);

if (verify) {
  console.log('\n  bundling every subpath for the Workers target...');
  const { failures, sizes } = await verifyBundles(result.subpaths);

  if (failures.length > 0) {
    console.error(`\nbuild-runtime-package: ${failures.length} subpath(s) do NOT bundle:`);
    for (const f of failures) {
      console.error(`    ${f.subpath}  ->  ${f.unresolved.join(', ')}`);
    }
    process.exit(1);
  }

  console.log(`  ok           all ${result.subpaths.length} subpaths bundle clean\n`);

  const ordered = [...sizes].sort((a, b) => a[1] - b[1]);
  const width = Math.max(...ordered.map(([s]) => s.length));
  console.log('  bundled size per entry point (minified off, tree-shaken):');
  for (const [subpath, bytes] of ordered) {
    console.log(`    ${subpath.padEnd(width)}  ${(bytes / 1024).toFixed(1).padStart(7)} kB`);
  }
}
