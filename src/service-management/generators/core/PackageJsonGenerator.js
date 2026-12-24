/**
 * PackageJsonGenerator - Generates package.json for services
 * 
 * Creates a complete package.json with service-type specific dependencies,
 * scripts for development/testing/deployment, and proper metadata.
 */
import { BaseGenerator } from '../BaseGenerator.js';
import { FRAMEWORK_VERSION } from '../../../version/version.js';

export class PackageJsonGenerator extends BaseGenerator {
  /**
   * Create a new PackageJsonGenerator instance
   * @param {Object} options - Generator options
   */
  constructor(options = {}) {
    super({
      name: 'PackageJsonGenerator',
      ...options
    });
  }

  /**
   * Generate package.json file
   * 
   * Supports two calling conventions for backward compatibility:
   * 1. New: context = { coreInputs: {...}, confirmedValues: {...} }
   * 2. Merged: context = { ...coreInputs, ...confirmedValues }
   * 
   * @param {Object} context - Generation context
   * @param {Object} context.coreInputs - Core service inputs (serviceType, etc.) [new convention]
   * @param {Object} context.confirmedValues - Confirmed user values (packageName, version, etc.) [new convention]
   * @returns {Promise<void>}
   */
  async generate(context) {
    this.setContext(context);

    // Support both calling conventions
    // New: { coreInputs: {...}, confirmedValues: {...} }
    // Merged: { serviceName, serviceType, packageName, version, ... }
    let coreInputs, confirmedValues;
    
    if (context.coreInputs || context.confirmedValues) {
      // New convention - use separate objects (with defaults for missing ones)
      coreInputs = context.coreInputs || {};
      confirmedValues = context.confirmedValues || {};
    } else {
      // Merged convention - extract from flat context
      coreInputs = {
        serviceName: context.serviceName,
        serviceType: context.serviceType,
        domainName: context.domainName,
        cloudflareAccountId: context.cloudflareAccountId,
        cloudflareZoneId: context.cloudflareZoneId,
        environment: context.environment
      };
      confirmedValues = {
        packageName: context.packageName,
        version: context.version,
        description: context.description,
        author: context.author,
        displayName: context.displayName,
        gitRepositoryUrl: context.gitRepositoryUrl,
        workerName: context.workerName,
        databaseName: context.databaseName,
        apiBasePath: context.apiBasePath,
        healthCheckPath: context.healthCheckPath,
        productionUrl: context.productionUrl,
        stagingUrl: context.stagingUrl,
        developmentUrl: context.developmentUrl,
        features: context.features,
        keywords: context.keywords
      };
    }

    if (!coreInputs || !confirmedValues) {
      throw new Error('PackageJsonGenerator requires service configuration in context');
    }

    const packageJson = this.buildPackageJson(coreInputs, confirmedValues);
    const content = JSON.stringify(packageJson, null, 2);

    await this.writeFile('package.json', content);
  }

  /**
   * Build the package.json object
   * @param {Object} coreInputs - Core service inputs
   * @param {Object} confirmedValues - Confirmed user values
   * @returns {Object} - Package.json object
   */
  buildPackageJson(coreInputs, confirmedValues) {
    return {
      name: confirmedValues.packageName,
      version: confirmedValues.version || '1.0.0',
      description: confirmedValues.description || `Clodo Framework ${coreInputs.serviceType} service`,
      main: 'src/worker/index.js',
      type: 'module',
      scripts: this.buildScripts(coreInputs),
      dependencies: this.buildDependencies(coreInputs),
      devDependencies: this.buildDevDependencies(coreInputs),
      author: confirmedValues.author,  // Match original - can be undefined
      license: confirmedValues.license || 'MIT',
      repository: this.buildRepository(confirmedValues),
      keywords: this.buildKeywords(coreInputs, confirmedValues),
      engines: {
        node: '>=18.0.0'
      }
    };
  }

  /**
   * Build npm scripts section
   * @param {Object} coreInputs - Core service inputs
   * @returns {Object} - Scripts object
   */
  buildScripts(coreInputs) {
    const scripts = {
      // Development
      dev: 'wrangler dev',

      // Testing
      test: 'jest',
      'test:watch': 'jest --watch',
      'test:coverage': 'jest --coverage',

      // Deployment (cross-platform via framework)
      deploy: 'clodo-service deploy',
      'deploy:dev': 'clodo-service deploy --environment development',
      'deploy:staging': 'clodo-service deploy --environment staging',
      'deploy:prod': 'clodo-service deploy --environment production',

      // Code Quality
      lint: 'eslint src/ test/',
      'lint:fix': 'eslint src/ test/ --fix',
      format: 'prettier --write src/ test/',

      // Utilities
      validate: 'clodo-service validate .',
      diagnose: 'clodo-service diagnose .',
      build: 'wrangler deploy --dry-run',
      clean: 'rimraf dist/ coverage/'
    };

    // Add service-type specific scripts
    if (coreInputs.serviceType === 'static-site') {
      scripts['build:assets'] = 'echo "Add your static asset build command here"';
      scripts['preview'] = 'wrangler dev --local';
    }

    return scripts;
  }

  /**
   * Build production dependencies
   *
   * These must match what the generated code actually imports. Checked against
   * a generated service on 2026-12-24: the bare specifiers are
   * `@tamyla/clodo-framework/runtime`, `zod` and (in tests) `@jest/globals`.
   *
   * @param {Object} coreInputs - Core service inputs
   * @returns {Object} - Dependencies object
   */
  buildDependencies(coreInputs) {
    const dependencies = {
      // Pin to the generating framework's own major. This was hardcoded to
      // '^3.0.15' while the framework shipped 4.x, so every generated service
      // declared a dependency on a major that does not contain the APIs the
      // generated code imports. Derived from FRAMEWORK_VERSION so it cannot
      // drift again.
      '@tamyla/clodo-framework': `^${FRAMEWORK_VERSION}`,

      // The generated src/schemas/service-schema.js imports zod. It was not
      // declared, and resolved only because npm hoists the framework's own copy
      // into the service's node_modules — a phantom dependency that breaks
      // under a strict installer or if the framework ever drops zod. Kept in
      // step with the framework's own range.
      zod: '^4.3.6'
    };

    // There were type-specific branches here for 'auth' (bcrypt) and
    // 'static-site' (mime-types). Neither name is a service type any caller
    // produces — the five are in src/config/service-types.js — so neither
    // branch had ever run, and no generated file has ever imported either
    // package. bcrypt is a native addon that cannot run in a Worker at all, so
    // declaring it on an auth service promised something the generated code
    // could not do. Add a dependency here only when a generator emits the
    // import; generated-dependencies.test.js checks both directions.

    return dependencies;
  }

  /**
   * Build development dependencies
   * @param {Object} coreInputs - Core service inputs
   * @returns {Object} - DevDependencies object
   */
  buildDevDependencies(coreInputs) {
    const devDependencies = {
      '@types/jest': '^29.5.0',
      '@types/node': '^20.0.0',
      eslint: '^8.54.0',
      jest: '^29.7.0',
      prettier: '^3.1.0',
      rimraf: '^5.0.0',

      // The generated tests import @jest/globals, which arrives with jest; and
      // wrangler is how the generated scripts build and deploy, which makes it
      // a build tool, not something the Worker loads at runtime.
      '@jest/globals': '^29.7.0',
      wrangler: '^3.0.0'
    };

    // There was a 'static-site' branch here adding @types/mime-types. It typed
    // a `mime-types` dependency that is no longer declared, under a service
    // type no caller produces. The 'static-site' branch in buildScripts() is
    // left alone: StaticSiteGenerator and SiteConfigGenerator still key off
    // that name, so it is a half-built feature rather than a typo, and the
    // scripts it adds are inert placeholders.

    return devDependencies;
  }

  /**
   * Build repository configuration
   * @param {Object} confirmedValues - Confirmed user values
   * @returns {Object|undefined} - Repository object or undefined
   */
  buildRepository(confirmedValues) {
    if (!confirmedValues.gitRepositoryUrl) {
      return undefined;
    }

    return {
      type: 'git',
      url: confirmedValues.gitRepositoryUrl
    };
  }

  /**
   * Build keywords array
   * Matches original GenerationEngine behavior exactly
   * @param {Object} coreInputs - Core service inputs
   * @param {Object} confirmedValues - Confirmed user values
   * @returns {string[]} - Keywords array
   */
  buildKeywords(coreInputs, confirmedValues) {
    const keywords = [
      'clodo-framework',
      coreInputs.serviceType,
      'cloudflare',
      'serverless'
      // Note: 'workers' removed to match original GenerationEngine
    ];

    // Add custom keywords if provided
    if (confirmedValues.keywords && Array.isArray(confirmedValues.keywords)) {
      keywords.push(...confirmedValues.keywords);
    }

    return keywords;
  }

  /**
   * Determine if this generator should run
   * @param {Object} context - Generation context
   * @returns {boolean} - True if should generate
   */
  shouldGenerate(context) {
    // Always generate package.json for all service types
    return true;
  }
}

export default PackageJsonGenerator;

