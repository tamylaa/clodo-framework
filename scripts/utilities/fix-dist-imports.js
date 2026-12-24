import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parse } from '@babel/parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, '../..');

/**
 * Minimal import path fix for dist/ after Babel compilation
 * 
 * NOTE: This script should do MINIMAL changes. Babel preserves relative imports
 * from source files, so most imports are already correct.
 * 
 * Fix:
 * 1. CLI commands that reference ../lib/ instead of ../../lib/ (depth mismatch)
 * 2. CLI commands that reference ../config/ instead of ../../config/
 * 3. CLI commands that reference ../service-management/ instead of ../../service-management/
 * 4. Files importing ../../../dist/utils/ should be ../../../utils/
 * 5. Files in dist/utils/ importing ../../../lib/shared/ should be ../../lib/shared/
 * 6. Files in dist/lib/shared/ importing ../../../src/utils/ should be ../../utils/
 * 
 * DO NOT apply aggressive global replacements - they break things!
 */
function fixDistImports(dir) {
  const fullDir = path.join(projectRoot, dir);
  if (!fs.existsSync(fullDir)) return;
  
  const files = fs.readdirSync(fullDir, { recursive: true });
  files.forEach(file => {
    const filePath = path.join(fullDir, file);
    if (fs.statSync(filePath).isFile() && filePath.endsWith('.js')) {
      let content = fs.readFileSync(filePath, 'utf8');
      const original = content;
      const relPath = path.relative(projectRoot, filePath);
      
      // Only fix CLI command imports
      // Files in dist/cli/commands/ are 2 levels deep and need ../../ to reach dist root
      if (relPath.startsWith('dist/cli/commands/')) {
        // Fix imports that incorrectly have ../lib/ instead of ../../lib/
        content = content.replace(/from\s+['"]\.\.\/lib\//g, "from '../../lib/");
        // Fix imports that incorrectly have ../config/ instead of ../../config/
        content = content.replace(/from\s+['"]\.\.\/config\//g, "from '../../config/");
        // Fix imports that incorrectly have ../service-management/ instead of ../../service-management/
        content = content.replace(/from\s+['"]\.\.\/service-management\//g, "from '../../service-management/");
        
        // Also fix dynamic imports with import()
        content = content.replace(/import\(['"]\.\.\/lib\//g, "import('../../lib/");
        content = content.replace(/import\(['"]\.\.\/config\//g, "import('../../config/");
        content = content.replace(/import\(['"]\.\.\/service-management\//g, "import('../../service-management/");
      }
      
      // Fix imports in all dist/ files
      if (relPath.startsWith('dist')) {
        // Fix ../../../src/utils/ to ../../utils/ for files in dist/lib/shared/
        if (relPath.includes('dist/lib/shared/') || relPath.includes('dist\\lib\\shared\\')) {
          content = content.replace(/\.\.\/\.\.\/\.\.\/src\/utils\//g, "../../utils/");
        }
        
        const normalizedRelPath = relPath.replace(/\\/g, '/');
        const pathDepth = normalizedRelPath.split('/').length;
        
        // Fix ../../lib/shared/ to ../lib/shared/ for files at depth 2: dist/<dir>/<file>.js
        // Example: dist/database/database-orchestrator.js importing ../../lib/shared/utils/framework-config.js
        // Should become: ../lib/shared/utils/framework-config.js
        if (pathDepth === 3 && normalizedRelPath.match(/^dist\/[^\/]+\/[^\/]+\.js$/)) {
          // File is at depth 2: dist/<dir>/<file>.js
          // Fix specific shared lib imports
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/lib\/shared\//g, "from $1../lib/shared/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/lib\/shared\//g, "import($1../lib/shared/");
          // Fix generic lib imports (e.g. ../../lib/database/.. -> ../lib/database/...)
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/lib\//g, "from $1../lib/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/lib\//g, "import($1../lib/");
        }
        
        // Fix ../../../lib/shared/ to ../../lib/shared/ for files at depth 3: dist/<dir>/<subdir>/<file>.js
        // Example: dist/deployment/orchestration/BaseDeploymentOrchestrator.js importing ../../../lib/shared/utils/ErrorHandler.js
        // Should become: ../../lib/shared/utils/ErrorHandler.js
        if (pathDepth === 4 && normalizedRelPath.match(/^dist\/[^\/]+\/[^\/]+\/[^\/]+\.js$/)) {
          // File is at depth 3: dist/<dir>/<subdir>/<file>.js
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "from $1../../lib/shared/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "import($1../../lib/shared/");
        }
        
        // Fix ../../../lib/shared/ to ../../lib/shared/ for files in dist/utils/ subdirectories
        // Example: dist/utils/deployment/config-cache.js importing ../../../lib/shared/utils/framework-config.js
        // Should become: ../../lib/shared/utils/framework-config.js
        if (normalizedRelPath.match(/^dist\/utils\/[^\/]+\/[^\/]+\.js$/)) {
          // File is at depth 3: dist/utils/<subdir>/<file>.js
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "from $1../../lib/shared/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "import($1../../lib/shared/");
        }
        
        // Fix ../../../lib/shared/ to ../../lib/shared/ for files in dist/service-management/ subdirectories
        if (normalizedRelPath.match(/^dist\/service-management\/[^\/]+\/[^\/]+\.js$/)) {
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "from $1../../lib/shared/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "import($1../../lib/shared/");
        }
        // Fix ../../../../lib/ to ../../../lib/ for deeper nested files in dist/service-management (e.g. generators/config/...)
        if (normalizedRelPath.startsWith('dist/service-management/')) {
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "from $1../../../lib/shared/");
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\//g, "from $1../../../lib/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "import($1../../../lib/shared/");
          content = content.replace(/import\s*\(\s*(['"])\.\.\/\.\.\/\.\.\/lib\//g, "import($1../../../lib/");
        }

        // Specific fix for generators/config files that had one extra ../ and still resolve outside dist
        if (normalizedRelPath.match(/^dist\/service-management\/generators\/config\/.+\.js$/)) {
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\/utils\//g, "from $1../../../lib/shared/utils/");
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/shared\//g, "from $1../../../lib/shared/");
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\/utils\//g, "from $1../../../lib/utils/");
          content = content.replace(/from\s+(['"])\.\.\/\.\.\/\.\.\/lib\//g, "from $1../../../lib/");
        }

        // General fix: convert four-level '../../../../lib/' imports to '../../../lib/' across dist/
        // This handles deeply nested files that mistakenly reference project root lib/ (outside dist)
        content = content.replace(/(\.\.\/){4}lib\//g, "../../../lib/");
        content = content.replace(/import\s*\(\s*(['"])(?:\.\.\/){4}lib\//g, "import($1../../../lib/");

        // Fix ../lib/ to ./lib/ for files directly in dist/ root (like index.js)
        if (normalizedRelPath.startsWith('dist/') && pathDepth === 2 && normalizedRelPath.endsWith('.js')) {
          content = content.replace(/\.\.\/lib\//g, "./lib/");
        }
      }
      
      if (content !== original) {
        fs.writeFileSync(filePath, content);
        console.log('✅ Fixed dist import:', relPath);
      }
    }
  });
}

/**
 * Repair pass: drop the `src/` segment from imports that are broken because of it.
 *
 * In the source tree `src/` and `lib/` are siblings under the repo root, so a
 * file in lib/ reaches src/ by walking up and down again. The build flattens
 * `src/` onto the dist root, so the same specifier lands on `dist/src/...`,
 * which does not exist. Two modules shipped broken this way for the package's
 * whole history: `dist/cli/security-cli.js`, which is the `clodo-security`
 * binary and exited ERR_MODULE_NOT_FOUND on every invocation, and
 * `dist/lib/deployment/modules/DeploymentOrchestrator.js`.
 *
 * This pass is deliberately narrow, because a global regex here is unsafe: the
 * code generators embed strings like '../../src/handlers/service-handlers.js'
 * inside template literals, where `src/` is correct, since it describes the
 * *generated* service's own tree. So the pass
 *
 *   - parses each file and looks only at real import/export statements, never
 *     at string contents, and
 *   - acts only on a specifier that does not resolve today and does resolve
 *     once the `src/` segment is removed.
 *
 * It therefore cannot touch a working import, and cannot touch a template.
 */
function repairFlattenedSrcImports(dir) {
  const fullDir = path.join(projectRoot, dir);
  if (!fs.existsSync(fullDir)) return { repaired: 0, remaining: [] };

  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) files.push(p);
    }
  })(fullDir);

  let repaired = 0;
  const remaining = [];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    let ast;
    try {
      ast = parse(content, { sourceType: 'module', errorRecovery: true });
    } catch {
      continue; // not parseable as a module; the other passes leave it alone too
    }

    // Collect the specifiers of real module-level import/export statements.
    const specs = [];
    for (const node of ast.program.body) {
      const kind = node.type;
      if (
        (kind === 'ImportDeclaration' ||
          kind === 'ExportNamedDeclaration' ||
          kind === 'ExportAllDeclaration') &&
        node.source
      ) {
        specs.push(node.source.value);
      }
    }

    let updated = content;
    for (const spec of specs) {
      if (!spec.startsWith('.')) continue;
      if (fs.existsSync(path.resolve(path.dirname(file), spec))) continue;

      const candidate = spec.replace(/(^|\/)src\//, '$1');
      if (candidate !== spec && fs.existsSync(path.resolve(path.dirname(file), candidate))) {
        // Replace only this exact quoted specifier, so a longer path that
        // merely contains it is untouched.
        for (const q of ["'", '"']) {
          updated = updated.split(q + spec + q).join(q + candidate + q);
        }
        console.log(
          `✅ Repaired flattened src/ import: ${path.relative(projectRoot, file)}: ${spec} -> ${candidate}`
        );
        repaired += 1;
      } else {
        remaining.push({ file: path.relative(projectRoot, file), spec });
      }
    }

    if (updated !== content) fs.writeFileSync(file, updated);
  }

  return { repaired, remaining };
}

// Process all dist/ where the fixes are needed
fixDistImports('dist');

const { repaired, remaining } = repairFlattenedSrcImports('dist');
if (repaired === 0) console.log('✅ No flattened src/ imports needed repair');

if (remaining.length > 0) {
  console.error('\n❌ Unresolvable imports remain in dist/ after all fixes:\n');
  for (const r of remaining) {
    console.error(` - ${r.file.replace(/\\/g, '/')} imports '${r.spec}'`);
  }
  console.error(
    '\nThese cannot be repaired by dropping a src/ segment. Correct the path in\n' +
      'the source file; check whether the module lives under src/ or lib/.\n'
  );
  process.exit(1);
}

console.log('✅ Dist import path fixes completed');
