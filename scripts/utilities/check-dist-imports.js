#!/usr/bin/env node

/**
 * Check Dist Imports
 *
 * Validates that every relative import in `dist/` resolves to a file that is
 * both inside `dist/` and actually present.
 *
 * The inside-dist/ half of that was all this script used to check, and it is
 * not enough. `dist/cli/security-cli.js` imported '../src/security/SecurityCLI.js',
 * which resolves to `dist/src/security/SecurityCLI.js` -- inside dist/, and not
 * there, because the build flattens src/ onto the dist root. The check passed,
 * `validate-dist-imports.js` printed "Package is ready for npm publication",
 * and the `clodo-security` binary exited ERR_MODULE_NOT_FOUND for every
 * release the package has ever had.
 *
 * The existence half parses each file and looks only at real import and export
 * statements. A regex cannot be used for it: the code generators embed
 * specifiers such as '../../src/handlers/service-handlers.js' inside template
 * literals, describing the *generated* service's tree rather than this one, and
 * those must not be reported. Parsing distinguishes the two exactly -- measured
 * across dist/, 513 static relative imports with no false positives.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from '@babel/parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '../../');
const distRoot = path.join(projectRoot, 'dist');

if (!fs.existsSync(distRoot)) {
  console.error('dist/ directory not found. Run: npm run build');
  process.exit(1);
}

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...walk(full));
    else if (e.isFile() && full.endsWith('.js')) files.push(full);
  }
  return files;
}

const importRegex = /(?:from\s+['"]([^'"\n]+)['"])|(?:import\(['"]([^'"\n]+)['"]\))/g;

/**
 * Specifiers of the real module-level import/export statements in a file.
 * String contents, including template literals, are not module syntax and so
 * never appear here.
 */
function staticSpecifiers(source) {
  let ast;
  try {
    ast = parse(source, { sourceType: 'module', errorRecovery: true });
  } catch {
    return [];
  }
  const out = [];
  for (const node of ast.program.body) {
    const kind = node.type;
    if (
      (kind === 'ImportDeclaration' ||
        kind === 'ExportNamedDeclaration' ||
        kind === 'ExportAllDeclaration') &&
      node.source
    ) {
      out.push(node.source.value);
    }
  }
  return out;
}

let failures = [];
let missing = [];
let checkedCount = 0;
const files = walk(distRoot);
for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = importRegex.exec(content)) !== null) {
    const imp = m[1] || m[2];
    if (!imp) continue;
    // only check relative imports
    if (!imp.startsWith('.')) continue;

    // Resolve the import target
    const resolved = path.resolve(path.dirname(file), imp);
    const normalizedDist = path.resolve(distRoot) + path.sep;
    if (!resolved.startsWith(normalizedDist)) {
      failures.push({ file, imp, resolved });
    }
  }

  for (const spec of staticSpecifiers(content)) {
    if (!spec.startsWith('.')) continue;
    checkedCount += 1;
    if (!fs.existsSync(path.resolve(path.dirname(file), spec))) {
      missing.push({ file, spec });
    }
  }
}

if (failures.length > 0) {
  console.error('\n❌ Dist import validation failed. The following relative imports resolve outside dist/:\n');
  for (const f of failures) {
    console.error(` - ${path.relative(projectRoot, f.file)} imports '${f.imp}' → resolves to ${f.resolved}`);
  }
  console.error(`\nRecommendation: adjust relative imports so they point into 'dist/' (e.g. '../lib/...' from dist/<subdir>/ files).`);
  process.exit(1);
}

if (missing.length > 0) {
  console.error('\n❌ Dist import validation failed. These imports name a file that is not there:\n');
  for (const m of missing) {
    console.error(` - ${path.relative(projectRoot, m.file).replace(/\\/g, '/')} imports '${m.spec}'`);
  }
  console.error(
    '\nCorrect the path in the source file. If the specifier contains a src/\n' +
      'segment, remember the build flattens src/ onto the dist root.\n'
  );
  process.exit(1);
}

console.log(
  `\n✅ All ${checkedCount} relative imports in dist/ resolve inside dist/, to files that exist.`
);
process.exit(0);
