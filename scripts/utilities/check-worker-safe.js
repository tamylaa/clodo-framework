#!/usr/bin/env node
/**
 * Fail the build if a Worker-facing entry point imports anything that does not
 * exist in the Cloudflare Workers runtime.
 *
 * Why this gate exists
 * --------------------
 * Every shipped template imported its middleware from the package's main entry.
 * That entry re-exports the CLI, the generators and the deployment
 * orchestrators, so it reached 161 modules and pulled in `child_process`,
 * `readline`, `fs`, `path`, `http`, `https` and `chalk`. `child_process` has no
 * polyfill in Workers even with `nodejs_compat`, so a generated service could
 * not be bundled. Nobody noticed because nothing checked.
 *
 * The contamination was reintroducible by a single careless import — a one-line
 * `readFileSync` in FrameworkInfo was enough to taint `./worker`. So the
 * guarantee needs a gate, not a comment.
 *
 * How it works
 * ------------
 * Walks the static import graph from each entry below and reports the first
 * path to any Node builtin or Node-only dependency. Pure Node, no bundler
 * required, so it runs anywhere and names the exact chain to fix.
 *
 *   node scripts/utilities/check-worker-safe.js           # check src/
 *   node scripts/utilities/check-worker-safe.js --dist    # check built dist/
 */

import { readFileSync, existsSync } from 'fs';
import { dirname, resolve, join, relative } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const useDist = process.argv.includes('--dist');
const base = useDist ? 'dist' : 'src';

/**
 * Entry points that must be importable inside a Worker. Keep this in step with
 * the Worker-facing subpaths in package.json `exports`.
 */
const WORKER_ENTRIES = [
  'runtime.js',
  'worker/index.js',
  'services/index.js',
  'services/GenericDataService.js',
  'services/D1Client.js',
  'schema/legacy-models.js',
  'schema/SchemaManager.js',
  'routing/EnhancedRouter.js',
  'routing/RequestContext.js',
  'handlers/GenericRouteHandler.js',
  'middleware/index.js',
  'middleware/factories.js',
  'modules/ModuleManager.js',
  'validation/environmentGuard.js',
  'reliability/index.js',
  'errors/index.js',
  'utilities/index.js',
  'utilities/ai/index.js',
  'utilities/kv/storage.js',
  'utilities/storage/r2.js',
  'utilities/cache/index.js',
  'utilities/queues/index.js',
  'utilities/vectorize/store.js',
  'utilities/analytics/writer.js',
  'utilities/email/handler.js',
  'utilities/scheduled/handler.js',
  'utilities/bindings/client.js',
  'utilities/durable-objects/index.js',
  'version/version.js',
  'version/FrameworkInfo.js'
];

/** Node builtins with no Workers equivalent, or none without nodejs_compat. */
const NODE_BUILTINS = new Set([
  'fs', 'fs/promises', 'path', 'child_process', 'os', 'readline', 'http', 'https',
  'net', 'tls', 'dns', 'cluster', 'worker_threads', 'perf_hooks', 'v8', 'vm',
  'zlib', 'tty', 'repl', 'inspector', 'module', 'url', 'util', 'events', 'stream',
  'string_decoder', 'querystring', 'timers', 'assert', 'constants', 'domain',
  'punycode', 'process', 'crypto', 'buffer'
]);

/** Dependencies that only make sense in Node (CLI prompts, colours, TOML, …). */
const NODE_ONLY_DEPS = new Set([
  'inquirer', 'chalk', 'commander', '@iarna/toml', 'wrangler', 'rimraf', 'uuid'
]);

function resolveRelative(spec, fromFile) {
  if (!spec.startsWith('.')) return null;
  const p = resolve(dirname(fromFile), spec);
  if (existsSync(p) && p.endsWith('.js')) return p;
  if (existsSync(`${p}.js`)) return `${p}.js`;
  if (existsSync(join(p, 'index.js'))) return join(p, 'index.js');
  return null;
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+['"]([^'"]+)['"]/g;
const DYNAMIC_RE = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

/**
 * @param {string} entry absolute path
 * @returns {{modules: number, violations: Array<{spec: string, chain: string[]}>}}
 */
function trace(entry) {
  const seen = new Set();
  const violations = [];
  const reported = new Set();
  const stack = [[entry, [entry]]];

  while (stack.length) {
    const [file, chain] = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);

    let source;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    for (const re of [IMPORT_RE, DYNAMIC_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(source)) !== null) {
        const raw = m[1];
        const spec = raw.replace(/^node:/, '');
        const bare = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

        if (NODE_BUILTINS.has(spec) || NODE_ONLY_DEPS.has(bare)) {
          const key = `${spec}@${file}`;
          if (!reported.has(key)) {
            reported.add(key);
            violations.push({
              spec,
              chain: [...chain].map((f) => relative(repoRoot, f).replace(/\\/g, '/'))
            });
          }
          continue;
        }

        const next = resolveRelative(raw, file);
        if (next) stack.push([next, [...chain, next]]);
      }
    }
  }

  return { modules: seen.size, violations };
}

let failed = 0;
let checked = 0;
const missing = [];

console.log(`check-worker-safe: verifying ${base}/ entry points import nothing from Node\n`);

for (const rel of WORKER_ENTRIES) {
  const abs = resolve(repoRoot, base, rel);
  if (!existsSync(abs)) {
    missing.push(rel);
    continue;
  }
  checked++;

  const { modules, violations } = trace(abs);

  if (violations.length === 0) {
    console.log(`  ok    ${rel.padEnd(42)} ${String(modules).padStart(3)} modules`);
    continue;
  }

  failed++;
  console.log(`  FAIL  ${rel.padEnd(42)} ${String(modules).padStart(3)} modules`);
  for (const v of violations) {
    console.log(`          imports "${v.spec}" via:`);
    for (const step of v.chain) console.log(`            ${step}`);
  }
}

if (missing.length) {
  console.log(`\n  note: ${missing.length} entry point(s) not present in ${base}/: ${missing.join(', ')}`);
  if (useDist) {
    console.error('\ncheck-worker-safe: FAILED — entry points missing from the build output.');
    process.exit(1);
  }
}

if (failed > 0) {
  console.error(
    `\ncheck-worker-safe: FAILED — ${failed} of ${checked} Worker entry point(s) cannot run in a Worker.\n` +
    'Move the offending code behind a Node-only entry point, or make it lazy.\n' +
    'Do not "fix" this by adding the module to the allowlist.'
  );
  process.exit(1);
}

console.log(`\ncheck-worker-safe: all ${checked} Worker entry point(s) are clean.`);
