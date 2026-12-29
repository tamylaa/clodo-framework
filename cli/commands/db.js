/**
 * Database Command Module
 *
 * Exposes DatabaseOrchestrator's fleet migration on the command line.
 *
 * `wrangler d1 migrations apply` takes one database. A service that runs
 * database-per-tenant — the shape D1's 10 GB per-database cap pushes you into —
 * needs the same migration applied across every tenant's database, with a
 * backup taken first and a per-database record of what happened. That is what
 * DatabaseOrchestrator does; until this module existed it was reachable only by
 * importing the class, which is why it had no users.
 */

import chalk from 'chalk';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// DatabaseOrchestrator is loaded at runtime so the same command module works
// both when running from source (imports from `src/...`) and from the compiled
// distribution (imports from `dist/...`), matching the other command modules.
async function loadDatabaseOrchestrator() {
  try {
    return (await import('../../src/database/database-orchestrator.js')).DatabaseOrchestrator;
  } catch {
    try {
      return (await import('../../database/database-orchestrator.js')).DatabaseOrchestrator;
    } catch {
      return (await import('../../dist/database/database-orchestrator.js')).DatabaseOrchestrator;
    }
  }
}

/**
 * Read and validate the fleet file.
 *
 * Accepts either `{ "domains": [...] }` or a bare array. Each entry needs a
 * `name` and a `databases` map keyed by environment. An entry that names no
 * database for the environment being migrated is reported and skipped by the
 * orchestrator rather than silently dropped here.
 *
 * @param {string} configPath - Path to the JSON fleet file
 * @returns {Array<Object>} domainConfigs for applyMigrationsAcrossEnvironments
 * @throws {Error} when the file is missing, unparseable or the wrong shape
 */
export function readFleetConfig(configPath) {
  const absolute = resolve(configPath);

  let raw;
  try {
    raw = readFileSync(absolute, 'utf8');
  } catch (error) {
    throw new Error(`Could not read fleet file ${absolute}: ${error.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Fleet file ${absolute} is not valid JSON: ${error.message}`);
  }

  const domains = Array.isArray(parsed) ? parsed : parsed?.domains;
  if (!Array.isArray(domains)) {
    throw new Error(
      `Fleet file ${absolute} must be a JSON array of domains, or an object with a "domains" array.`
    );
  }
  if (domains.length === 0) {
    throw new Error(`Fleet file ${absolute} lists no domains.`);
  }

  domains.forEach((domain, index) => {
    if (!domain || typeof domain !== 'object') {
      throw new Error(`Fleet file ${absolute}: domains[${index}] is not an object.`);
    }
    if (typeof domain.name !== 'string' || domain.name.trim() === '') {
      throw new Error(`Fleet file ${absolute}: domains[${index}] has no "name".`);
    }
    if (!domain.databases || typeof domain.databases !== 'object') {
      throw new Error(
        `Fleet file ${absolute}: domains[${index}] ("${domain.name}") has no "databases" map ` +
        '(expected e.g. { "production": { "name": "acme-prod-db" } }).'
      );
    }
  });

  return domains;
}

/**
 * Environments to migrate, from --env or the default ordering.
 * @param {string|undefined} envOption - Comma-separated list
 * @returns {string[]}
 */
export function parseEnvironments(envOption) {
  if (!envOption) return ['development', 'staging', 'production'];
  const names = envOption.split(',').map((s) => s.trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error('--env was given but named no environment.');
  }
  return names;
}

export function registerDbCommand(program) {
  const db = program
    .command('db')
    .description('Database fleet operations across tenants and environments');

  db
    .command('migrate')
    .description('Apply D1 migrations across every database named in a fleet file')
    .requiredOption('--config <path>', 'JSON file listing the domains and their databases')
    .option('--env <names>', 'Comma-separated environments (default: development,staging,production)')
    .option('--dry-run', 'Report what would run without touching any database')
    .option('--continue-on-error', 'Carry on to the next database after a failure')
    .option('--skip-backup', 'Do not back up before migrating (production backs up by default)')
    .option('--project-root <path>', 'Directory holding migrations/ (defaults to current directory)')
    .option('--json', 'Print the result object as JSON')
    .action(async (options) => {
      try {
        const domainConfigs = readFleetConfig(options.config);
        const environments = parseEnvironments(options.env);

        const DatabaseOrchestratorClass = await loadDatabaseOrchestrator();
        const orchestrator = new DatabaseOrchestratorClass({
          projectRoot: options.projectRoot || process.cwd(),
          dryRun: Boolean(options.dryRun),
          cloudflareToken: process.env.CLOUDFLARE_API_TOKEN,
          cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID
        });

        const results = await orchestrator.applyMigrationsAcrossEnvironments({
          environments,
          domainConfigs,
          skipBackup: Boolean(options.skipBackup),
          continueOnError: Boolean(options.continueOnError)
        });

        if (options.json) {
          console.log(JSON.stringify(results, null, 2));
        }

        // Exit non-zero when any database failed, even with --continue-on-error:
        // the run completed, the fleet did not.
        const failed = results.summary.failed + (results.summary.databasesFailed || 0);
        if (failed > 0) {
          console.error(chalk.red(`${failed} failure(s) during fleet migration.`));
          process.exit(1);
        }
        process.exit(0);
      } catch (error) {
        console.error(chalk.red('db migrate failed:'), error.message);
        process.exit(1);
      }
    });
}
