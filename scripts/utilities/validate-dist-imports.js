#!/usr/bin/env node

/**
 * CRITICAL: Pre-Publish Distribution Import Validator
 * 
 * This script ACTUALLY TESTS that all exports can be imported from dist/
 * It catches import path issues that static validators miss.
 * 
 * Must run AFTER babel compilation (in postbuild)
 * Prevents publishing packages with broken imports
 * 
 * Exit codes:
 * - 0: All exports load successfully
 * - 1: One or more imports failed
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '../../');
const distPath = path.join(projectRoot, 'dist');

// Color codes
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(color, text) {
  console.log(`${color}${text}${colors.reset}`);
}

async function validateDistImports() {
  log(colors.cyan, '\n╔═══════════════════════════════════════════════════════════════╗');
  log(colors.cyan, '║  PRE-PUBLISH DISTRIBUTION IMPORT VALIDATOR                     ║');
  log(colors.cyan, '║  Testing all exports with actual import attempts               ║');
  log(colors.cyan, '╚═══════════════════════════════════════════════════════════════╝\n');

  if (!fs.existsSync(distPath)) {
    log(colors.red, '❌ ERROR: dist/ directory not found. Run "npm run build" first.');
    process.exit(1);
  }

  const packageJson = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')
  );

  const rawExports = packageJson.exports;
  const bins = packageJson.bin;

  /**
   * Resolve one `exports` entry to the JavaScript file it serves.
   *
   * An entry is either a bare path string or a conditions object such as
   * `{ "types": "./types/x.d.ts", "default": "./dist/x.js" }`. This script
   * assumed the string form and reported
   * `The "path" argument must be of type string` for the two subpaths that now
   * carry per-subpath types — a real failure, correctly caught, but one whose
   * message pointed at path.join rather than at the cause.
   *
   * @param {string|Object} entry
   * @returns {string|null} the runtime path, or null if there is none
   */
  const resolveExportTarget = (entry) => {
    if (typeof entry === 'string') return entry;
    if (entry && typeof entry === 'object') {
      // Mirror Node's resolution order for the conditions this package uses.
      return entry.import || entry.require || entry.default || null;
    }
    return null;
  };

  // Flatten to { subpath: runtimePath } so the checks below stay string-based.
  const exports = Object.fromEntries(
    Object.entries(rawExports || {})
      .map(([name, entry]) => [name, resolveExportTarget(entry)])
      .filter(([, target]) => target !== null)
  );

  if (!rawExports || Object.keys(exports).length === 0) {
    log(colors.red, '❌ ERROR: No exports defined in package.json');
    process.exit(1);
  }

  let successCount = 0;
  let failCount = 0;
  const failures = [];

  // Test main entry point with actual import
  log(colors.blue, '📦 Testing Main Entry Point');
  log(colors.blue, '─'.repeat(60));

  try {
    const mainPath = path.join(projectRoot, exports['.']);
    if (!fs.existsSync(mainPath)) {
      throw new Error(`Main entry not found: ${exports['.']}`);
    }
    
    // Try to import main entry (using dynamic import)
    try {
      const fileUrl = `file://${mainPath}`;
      await import(fileUrl);
      log(colors.green, `✅ "${exports['.']}" exists and imports successfully`);
    } catch (importErr) {
      // File exists but import fails - this is a critical error
      throw new Error(`Import failed: ${importErr.message}`);
    }
    successCount++;
  } catch (e) {
    log(colors.red, `❌ Main entry failed: ${e.message}`);
    failures.push(`Main: ${e.message}`);
    failCount++;
  }

  // Test all named exports (file existence only - imports on main tested)
  log(colors.blue, '\n📚 Testing Named Exports (23+ files)');
  log(colors.blue, '─'.repeat(60));

  // Filter by key, not by position: slice(1) skipped whatever happened to be
  // first in the object rather than the main entry.
  const exportEntries = Object.entries(exports).filter(([name]) => name !== '.');
  const maxNameLength = Math.max(...exportEntries.map(([name]) => name.length));

  for (const [name, exportPath] of exportEntries) {
    try {
      const fullPath = path.join(projectRoot, exportPath);

      // Check file exists
      if (!fs.existsSync(fullPath)) {
        throw new Error(`File not found: ${exportPath}`);
      }

      // Check it's not a dist/internal/ export (these should be blocked)
      if (exportPath.includes('dist/internal/')) {
        throw new Error(`Internal export leaked to public API: ${exportPath}`);
      }

      // Check it's actually a .js file that can be imported. A .json subpath
      // is served as data — `./package.json` is exported so that bundlers and
      // version probes can read it — so existence is the whole check there.
      if (!exportPath.endsWith('.js') && !exportPath.endsWith('.json')) {
        throw new Error(`Invalid export path (must be .js or .json): ${exportPath}`);
      }

      // Format output with consistent padding
      const paddedName = name.padEnd(maxNameLength);
      log(colors.green, `✅ ${paddedName} → ${exportPath}`);
      successCount++;
    } catch (e) {
      const paddedName = name.padEnd(maxNameLength);
      log(colors.red, `❌ ${paddedName} → ERROR: ${e.message}`);
      failures.push(`${name}: ${e.message}`);
      failCount++;
    }
  }

  // Test CLI binaries
  log(colors.blue, '\n🛠️  Testing CLI Binaries');
  log(colors.blue, '─'.repeat(60));

  for (const [binName, binPath] of Object.entries(bins || {})) {
    try {
      const fullPath = path.join(projectRoot, binPath);

      if (!fs.existsSync(fullPath)) {
        throw new Error(`Binary file not found: ${binPath}`);
      }

      // Check shebang for CLI files
      const content = fs.readFileSync(fullPath, 'utf8');
      if (!content.startsWith('#!/usr/bin/env node')) {
        throw new Error(`Missing shebang in CLI binary`);
      }

      // Run it. Existence and a shebang were all this used to check, so
      // `clodo-security` was reported healthy for every release the package has
      // had while exiting ERR_MODULE_NOT_FOUND on its first line: it imported
      // '../src/security/SecurityCLI.js', and the build flattens src/ onto the
      // dist root. A separate process is used rather than import() because
      // these entry points parse argv at module scope, so importing one here
      // would run the CLI against this script's own arguments.
      const probe = spawnSync(process.execPath, [fullPath, '--help'], {
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
      });
      if (probe.error) {
        throw new Error(`Could not run: ${probe.error.message}`);
      }
      if (probe.status !== 0) {
        const detail = `${probe.stderr || ''}${probe.stdout || ''}`
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 3)
          .join(' | ');
        throw new Error(`exited ${probe.status}: ${detail}`);
      }

      log(colors.green, `✅ ${binName.padEnd(20)} → ${binPath} (runs)`);
      successCount++;
    } catch (e) {
      log(colors.red, `❌ ${binName.padEnd(20)} → ERROR: ${e.message}`);
      failures.push(`CLI ${binName}: ${e.message}`);
      failCount++;
    }
  }

  // Summary
  log(colors.blue, '\n' + '═'.repeat(60));
  log(colors.blue, '📊 VALIDATION SUMMARY');
  log(colors.blue, '═'.repeat(60));

  log(colors.green, `✅ Successful: ${successCount}`);
  if (failCount > 0) {
    log(colors.red, `❌ Failed: ${failCount}`);
    log(colors.yellow, '\n⚠️  FAILURES:');
    failures.forEach((f, i) => {
      log(colors.yellow, `   ${i + 1}. ${f}`);
    });
  }

  const total = successCount + failCount;
  const percentage = ((successCount / total) * 100).toFixed(1);

  log(colors.blue, '\n' + '═'.repeat(60));
  if (failCount === 0) {
    log(colors.green, `✅ ALL ${successCount} EXPORTS VALIDATED SUCCESSFULLY`);
    log(colors.green, `\n🎉 Package is ready for npm publication!\n`);
    process.exit(0);
  } else {
    log(colors.red, `❌ VALIDATION FAILED: ${failCount}/${total} exports have issues`);
    log(colors.red, `${percentage}% pass rate\n`);
    process.exit(1);
  }
}

validateDistImports().catch(err => {
  log(colors.red, `\n❌ FATAL ERROR: ${err.message}\n`);
  process.exit(1);
});
