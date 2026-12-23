 /**
 * Enhanced Configuration Manager
 * Centralized configuration loading and management for the Clodo Framework
 * 
 * Replaces hardcoded values throughout the codebase with configurable settings
 * from validation-config.json and environment variables
 */

import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { FileManager } from './file-manager.js';

export class FrameworkConfig {
  constructor(configPath = null) {
    this.fileManager = new FileManager({ enableCache: true });
    this.configPath = configPath || this.findConfigFile();
    this.config = this.loadConfig();
    this.environment = process.env.ENVIRONMENT || 'development';
    
    // Validate environment variables on initialization
    this.validateEnvironmentVariables();
  }

  /**
   * Find the configuration file in standard locations
   * 
   * For a packaged framework, we should only look within the framework's own directory
   * to maintain self-containment. Users can explicitly pass config paths if needed.
   */
  findConfigFile() {
    let __filename, __dirname;
    
    // Get the framework's directory (works in both source and packaged environments)
    try {
      __filename = fileURLToPath(import.meta.url);
      __dirname = dirname(__filename);
    } catch (error) {
      // Fallback for environments where import.meta is not available
      // This should not happen in modern Node.js environments
      console.warn('⚠️  Unable to determine framework directory, using current directory');
      __dirname = process.cwd();
    }
    
    // Only look for config files within the framework's package directory
    // This ensures the framework is self-contained and doesn't depend on user project files
    const frameworkRoot = join(__dirname, '..', '..');
    const possiblePaths = [
      join(frameworkRoot, 'validation-config.json'),
      join(frameworkRoot, 'config', 'validation-config.json'),
      // Allow explicit config path via environment variable (for advanced users)
      process.env.CLODO_FRAMEWORK_CONFIG && join(process.cwd(), process.env.CLODO_FRAMEWORK_CONFIG)
    ].filter(Boolean); // Remove falsy values

    for (const path of possiblePaths) {
      if (this.fileManager.exists(path)) {
        return path;
      }
    }

    // Return null instead of throwing - will use default config
    // This is expected behavior - services don't need their own config
    return null;
  }

  /**
   * Load and parse the configuration file
   */
  loadConfig() {
    // If no config file found, return default configuration
    // This is normal - services use framework defaults unless they need custom settings
    if (!this.configPath) {
      return this.getDefaultConfig();
    }

    try {
      const configContent = this.fileManager.readFile(this.configPath, 'utf8');
      const config = JSON.parse(configContent);
      console.log(`📋 Loaded configuration from: ${this.configPath}`);
      return config;
    } catch (error) {
      console.warn(`⚠️  Failed to load configuration from ${this.configPath}: ${error.message}`);
      console.log('📋 Falling back to default configuration');
      return this.getDefaultConfig();
    }
  }

  /**
   * Get default configuration when validation-config.json is not available
   */
  getDefaultConfig() {
    return {
      // Timing configuration (all in milliseconds)
      deploymentTimeout: 30000,
      retryAttempts: 3,
      retryDelay: 1000,
      connectionTimeout: 5000,
      heartbeatInterval: 5000,
      shutdownTimeout: 10000,
      backupTimeout: 15000,
      restoreTimeout: 20000,
      migrationTimeout: 25000,
      validationTimeout: 8000,
      rollbackTimeout: 12000,
      healthCheckInterval: 30000,
      auditInterval: 60000,
      cleanupInterval: 300000,
      monitoringInterval: 15000,
      alertThrottle: 5000,

      // Network configuration
      networking: {
        maxConcurrentConnections: 10,
        connectionPoolSize: 5,
        requestTimeout: 30000,
        maxRetries: 3,
        retryDelay: 1000
      },

      // Database configuration
      database: {
        connectionTimeout: 10000,
        queryTimeout: 30000,
        transactionTimeout: 60000,
        poolMin: 2,
        poolMax: 10,
        acquireTimeoutMillis: 60000,
        createTimeoutMillis: 30000,
        destroyTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
        reapIntervalMillis: 1000,
        createRetryIntervalMillis: 200
      },

      // Environment configuration
      environments: {
        development: {
          logLevel: 'debug',
          debugMode: true,
          dryRun: false
        },
        staging: {
          logLevel: 'info',
          debugMode: false,
          dryRun: false
        },
        production: {
          logLevel: 'warn',
          debugMode: false,
          dryRun: false
        }
      },

      // Path configuration - all generated files go under generated/
      paths: {
        // Base generated directory
        generated: process.env.FRAMEWORK_GENERATED_DIR || 'generated',
        
        // Specific generated subdirectories
        logs: process.env.FRAMEWORK_LOGS_DIR || 'generated/logs',
        auditLogs: process.env.FRAMEWORK_AUDIT_DIR || 'generated/audit/logs',
        backups: process.env.FRAMEWORK_BACKUP_DIR || 'generated/backups',
        configCache: process.env.FRAMEWORK_CONFIG_CACHE_DIR || 'generated/cache/config',
        secureTokens: process.env.FRAMEWORK_TOKEN_DIR || 'generated/cache/tokens',
        auditReports: process.env.FRAMEWORK_REPORTS_DIR || 'generated/audit/reports',
        testResults: process.env.FRAMEWORK_TEST_RESULTS_DIR || 'generated/test-results',
        services: process.env.FRAMEWORK_SERVICES_DIR || 'generated/services',
        temp: process.env.FRAMEWORK_TEMP_DIR || 'generated/temp'
      }
    };
  }

  /**
   * Reload the configuration from file (useful for testing)
   */
  reload() {
    this.config = this.loadConfig();
  }

  /**
   * Get timing configuration with environment variable overrides
   */
  getTiming() {
    const timing = this.config.timing || {};
    return {
      deploymentTimeout: parseInt(process.env.DEPLOYMENT_TIMEOUT) || timing.deploymentTimeout || 300000,
      discoveryTimeout: parseInt(process.env.DISCOVERY_TIMEOUT) || timing.discoveryTimeout || 30000,
      healthCheckTimeout: parseInt(process.env.HEALTH_CHECK_TIMEOUT) || timing.healthCheckTimeout || 10000,
      productionTestTimeout: parseInt(process.env.PRODUCTION_TEST_TIMEOUT) || timing.productionTestTimeout || 30000,
      shutdownTimeout: parseInt(process.env.SHUTDOWN_TIMEOUT) || timing.shutdownTimeout || 30000,
      forceShutdownTimeout: parseInt(process.env.FORCE_SHUTDOWN_TIMEOUT) || timing.forceShutdownTimeout || 5000,
      retryDelay: parseInt(process.env.RETRY_DELAY) || timing.retryDelay || 1000,
      retryAttempts: parseInt(process.env.RETRY_ATTEMPTS) || timing.retryAttempts || 3,
      cacheTTL: parseInt(process.env.CACHE_TTL) || timing.cacheTTL || 3600000,
      maxAge: parseInt(process.env.MAX_AGE) || timing.maxAge || 86400000,
      rateLimitWindow: parseInt(process.env.RATE_LIMIT_WINDOW) || timing.rateLimitWindow || 60000,
      circuitBreakerTimeout: parseInt(process.env.CIRCUIT_BREAKER_TIMEOUT) || timing.circuitBreakerTimeout || 60000,
      circuitBreakerThreshold: parseInt(process.env.CIRCUIT_BREAKER_THRESHOLD) || timing.circuitBreakerThreshold || 5,
      deploymentInterval: parseInt(process.env.DEPLOYMENT_INTERVAL) || timing.deploymentInterval || 5000,
      endpointValidationTimeout: parseInt(process.env.ENDPOINT_VALIDATION_TIMEOUT) || timing.endpointValidationTimeout || 5000,
      maxConcurrentDeployments: parseInt(process.env.MAX_CONCURRENT_DEPLOYMENTS) || timing.maxConcurrentDeployments || 3
    };
  }

  /**
   * Get networking configuration
   */
  getNetworking() {
    const networking = this.config.networking || {};
    return {
      endpoints: networking.endpoints || {},
      development: networking.development || {},
      rateLimiting: {
        defaultRequests: parseInt(process.env.RATE_LIMIT_REQUESTS) || networking.rateLimiting?.defaultRequests || 100,
        defaultWindow: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || networking.rateLimiting?.defaultWindow || 60000,
        burstLimit: parseInt(process.env.RATE_LIMIT_BURST) || networking.rateLimiting?.burstLimit || 200,
        strictMode: process.env.RATE_LIMIT_STRICT === 'true' || networking.rateLimiting?.strictMode || false
      }
    };
  }



  /**
   * Get database naming configuration
   */
  getDatabaseConfig() {
    const database = this.config.database || {};
    const naming = database.namingConvention || {};
    
    return {
      naming: {
        development: naming.development || '{service}-dev',
        staging: naming.staging || '{service}-staging',
        production: naming.production || '{service}'
      },
      migration: database.migration || {},
      connection: {
        timeout: parseInt(process.env.DB_TIMEOUT) || database.connection?.timeout || 30000,
        retryAttempts: parseInt(process.env.DB_RETRY_ATTEMPTS) || database.connection?.retryAttempts || 3,
        poolSize: parseInt(process.env.DB_POOL_SIZE) || database.connection?.poolSize || 10
      }
    };
  }

  /**
   * Get development ports configuration
   */
  getDevelopmentPorts() {
    const networking = this.config.networking || {};
    const development = networking.development || {};
    const defaultPorts = development.defaultPorts || {};
    
    return {
      frontend: parseInt(process.env.FRONTEND_PORT) || defaultPorts.frontend || 3000,
      api: parseInt(process.env.API_PORT) || defaultPorts.api || 8787,
      worker: parseInt(process.env.WORKER_PORT) || defaultPorts.worker || 8787,
      preview: parseInt(process.env.PREVIEW_PORT) || defaultPorts.preview || 8788
    };
  }

  /**
   * Get caching configuration
   */
  getCaching() {
    const caching = this.config.caching || {};
    
    return {
      maxCacheSize: parseInt(process.env.MAX_CACHE_SIZE) || caching.maxCacheSize || 52428800,
      compressionThreshold: parseInt(process.env.COMPRESSION_THRESHOLD) || caching.compressionThreshold || 1024,
      cleanupInterval: parseInt(process.env.CLEANUP_INTERVAL) || caching.cleanupInterval || 3600000,
      enableCompression: process.env.ENABLE_COMPRESSION === 'true' || caching.enableCompression || true,
      maxEntries: parseInt(process.env.MAX_CACHE_ENTRIES) || caching.maxEntries || 1000
    };
  }

  /**
   * Get monitoring configuration
   */
  getMonitoring() {
    const monitoring = this.config.monitoring || {};
    
    return {
      healthCheck: monitoring.healthCheck || {},
      metrics: monitoring.metrics || {},
      logging: monitoring.logging || {}
    };
  }

  /**
   * Get security configuration
   */
  getSecurity() {
    const security = this.config.security || {};
    
    return {
      requiredEnvironmentVars: security.requiredEnvironmentVars || [],
      optionalEnvironmentVars: security.optionalEnvironmentVars || [],
      secretsConfig: security.secretsConfig || {}
    };
  }

  /**
   * Get path configuration with environment variable overrides
   * All generated files are organized under the generated/ folder by default
   */
  getPaths() {
    const paths = this.config.paths || {};
    
    return {
      // Base generated directory
      generated: process.env.FRAMEWORK_GENERATED_DIR || paths.generated || 'generated',
      
      // Specific generated subdirectories
      logs: process.env.FRAMEWORK_LOGS_DIR || paths.logs || 'generated/logs',
      auditLogs: process.env.FRAMEWORK_AUDIT_DIR || paths.auditLogs || 'generated/audit/logs',
      backups: process.env.FRAMEWORK_BACKUP_DIR || paths.backups || 'generated/backups',
      configCache: process.env.FRAMEWORK_CONFIG_CACHE_DIR || paths.configCache || 'generated/cache/config',
      secureTokens: process.env.FRAMEWORK_TOKEN_DIR || paths.secureTokens || 'generated/cache/tokens',
      auditReports: process.env.FRAMEWORK_REPORTS_DIR || paths.auditReports || 'generated/audit/reports',
      testResults: process.env.FRAMEWORK_TEST_RESULTS_DIR || paths.testResults || 'generated/test-results',
      services: process.env.FRAMEWORK_SERVICES_DIR || paths.services || 'generated/services',
      temp: process.env.FRAMEWORK_TEMP_DIR || paths.temp || 'generated/temp'
    };
  }

  /**
   * Get a clean command for removing all generated files
   */
  getCleanupCommand() {
    const paths = this.getPaths();
    return `rm -rf ${paths.generated}`;
  }

  /**
   * Get environment configuration with validation
   */
  getEnvironmentConfig(environment = null) {
    const env = environment || this.environment;
    const environments = this.config.environments || {};
    const envConfig = environments[env] || environments.development || {};
    
    if (!envConfig || Object.keys(envConfig).length === 0) {
      console.warn(`⚠️  No configuration found for environment: ${env}. Using development defaults.`);
      return {
        domainTemplate: process.env.DOMAIN_TEMPLATE || '{service}.{domain}',
        workerSuffix: process.env.WORKER_SUFFIX || '',
        databaseSuffix: process.env.DATABASE_SUFFIX || '',
        logLevel: this.validateLogLevel(process.env.LOG_LEVEL) || 'info',
        enableMetrics: process.env.ENABLE_METRICS === 'true' || true,
        strictValidation: process.env.STRICT_VALIDATION === 'true' || false,
        debugMode: env === 'development',
        dryRun: false
      };
    }

    return {
      domainTemplate: process.env.DOMAIN_TEMPLATE || envConfig.domainTemplate || '{service}.{domain}',
      workerSuffix: process.env.WORKER_SUFFIX || envConfig.workerSuffix || '',
      databaseSuffix: process.env.DATABASE_SUFFIX || envConfig.databaseSuffix || '',
      logLevel: this.validateLogLevel(process.env.LOG_LEVEL) || this.validateLogLevel(envConfig.logLevel) || 'info',
      enableMetrics: process.env.ENABLE_METRICS === 'true' || envConfig.enableMetrics || true,
      strictValidation: process.env.STRICT_VALIDATION === 'true' || envConfig.strictValidation || false,
      debugMode: envConfig.debugMode || false,
      dryRun: envConfig.dryRun || false
    };
  }

  /**
   * Validate LOG_LEVEL environment variable
   */
  validateLogLevel(level) {
    const validLevels = ['error', 'warn', 'info', 'debug', 'trace'];
    if (!level) return null;
    
    const normalizedLevel = level.toLowerCase();
    if (!validLevels.includes(normalizedLevel)) {
      console.warn(`⚠️  Invalid LOG_LEVEL "${level}". Valid values: ${validLevels.join(', ')}. Using 'info'.`);
      return 'info';
    }
    
    return normalizedLevel;
  }

  /**
   * Validate required environment variables
   */
  validateEnvironmentVariables() {
    const errors = [];
    const warnings = [];
    
    // Validate LOG_LEVEL if present
    if (process.env.LOG_LEVEL) {
      this.validateLogLevel(process.env.LOG_LEVEL);
    }
    
    // Validate ENVIRONMENT if present
    if (process.env.ENVIRONMENT) {
      const validEnvironments = ['development', 'staging', 'production'];
      if (!validEnvironments.includes(process.env.ENVIRONMENT)) {
        warnings.push(`Invalid ENVIRONMENT "${process.env.ENVIRONMENT}". Valid values: ${validEnvironments.join(', ')}`);
      }
    }
    
    // Validate framework-specific environment variables
    const frameworkEnvVars = [
      'FRAMEWORK_LOGS_DIR',
      'FRAMEWORK_AUDIT_DIR',
      'FRAMEWORK_BACKUP_DIR',
      'FRAMEWORK_CONFIG_CACHE_DIR',
      'FRAMEWORK_TOKEN_DIR',
      'FRAMEWORK_REPORTS_DIR'
    ];
    
    frameworkEnvVars.forEach(varName => {
      if (process.env[varName]) {
        // Validate path doesn't contain dangerous characters
        const value = process.env[varName];
        if (value.includes('..') || value.includes('~')) {
          warnings.push(`Environment variable ${varName} contains potentially dangerous path: ${value}`);
        }
      }
    });

    // Log validation results
    if (warnings.length > 0) {
      console.warn('⚠️  Environment variable validation warnings:');
      warnings.forEach(warning => console.warn(`   - ${warning}`));
    }
    
    if (errors.length > 0) {
      console.error('❌ Environment variable validation errors:');
      errors.forEach(error => console.error(`   - ${error}`));
      throw new Error('Environment variable validation failed');
    }

    // Deliberately silent on success. This used to print
    // "✅ Environment variables validated successfully" — twice — merely from
    // importing the package, because the singleton below ran the constructor at
    // module scope. A library writing to stdout on import corrupts the output of
    // any consumer that emits JSON or uses stdout as a data channel.

    return { errors, warnings };
  }

  /**
   * Get testing configuration
   */
  getTesting() {
    const testing = this.config.testing || {};
    
    return {
      production: {
        enabled: process.env.PRODUCTION_TESTS === 'true' || testing.production?.enabled || true,
        lightweight: process.env.LIGHTWEIGHT_TESTS === 'true' || testing.production?.lightweight || true,
        skipHeavyTests: process.env.SKIP_HEAVY_TESTS === 'true' || testing.production?.skipHeavyTests || true,
        generateReports: process.env.GENERATE_REPORTS === 'true' || testing.production?.generateReports || false,
        testTimeout: parseInt(process.env.TEST_TIMEOUT) || testing.production?.testTimeout || 30000
      },
      integration: testing.integration || {}
    };
  }

  /**
   * Generate database name based on service and environment
   */
  generateDatabaseName(serviceName, environment = this.environment) {
    const dbConfig = this.getDatabaseConfig();
    const template = dbConfig.naming[environment] || dbConfig.naming.production || '{service}';
    
    return template.replace('{service}', serviceName);
  }

  /**
   * Generate development URLs based on service and configuration
   */
  generateDevelopmentUrls(serviceName) {
    const ports = this.getDevelopmentPorts();
    
    return {
      frontend: `http://localhost:${ports.frontend}`,
      api: `http://localhost:${ports.api}`,
      worker: `http://localhost:${ports.worker}`,
      preview: `http://localhost:${ports.preview}`
    };
  }

  /**
   * Validate environment variables
   */
  validateEnvironment() {
    const security = this.getSecurity();
    const missing = [];
    
    for (const envVar of security.requiredEnvironmentVars) {
      if (!process.env[envVar]) {
        missing.push(envVar);
      }
    }
    
    if (missing.length > 0) {
      throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
    
    return true;
  }

  /**
   * Get routing configuration
   * Provides route generation settings from validation-config.json
   */
  getRoutingConfig() {
    const routing = this.config.routing || {};
    const templates = this.config.templates || {};
    const workersDomain = templates.defaults?.WORKERS_DEV_DOMAIN || 'workers.dev';

    return {
      defaults: {
        includeComments: routing.defaults?.includeComments !== false,
        includeZoneId: routing.defaults?.includeZoneId !== false,
        targetEnvironment: routing.defaults?.targetEnvironment || 'all',
        orderStrategy: routing.defaults?.orderStrategy || 'most-specific-first'
      },
      domains: {
        skipPatterns: routing.domains?.skipPatterns || [],
        workersDomain, // Reuse from templates.defaults.WORKERS_DEV_DOMAIN
        complexTLDs: routing.domains?.complexTLDs || ['.co.uk', '.com.au', '.org.uk', '.gov.uk'],
        subdomainMinParts: routing.domains?.subdomainMinParts || 3,
        ignoreSubdomains: routing.domains?.ignoreSubdomains || ['www']
      },
      validation: {
        zoneIdPattern: routing.validation?.zoneIdPattern || '^[a-f0-9]{32}$',
        domainPattern: routing.validation?.domainPattern || '^[a-z0-9.-]+$',
        strictMode: routing.validation?.strictMode !== false
      },
      comments: {
        enabled: routing.comments?.enabled !== false,
        templates: routing.comments?.templates || {
          production: '# Production environment routes\n# Domain: {{domain}}',
          staging: '# Staging environment routes\n# Domain: {{domain}}',
          development: '# Development environment\n# Uses {{WORKERS_DEV_DOMAIN}} subdomain'
        }
      }
    };
  }

  /**
   * Get environment-specific routing configuration
   * Combines global routing config with environment-specific settings
   */
  getEnvironmentRoutingConfig(environment = null) {
    const env = environment || this.environment;
    const environments = this.config.environments || {};
    const envConfig = environments[env] || environments.development || {};
    const routingConfig = envConfig.routing || {};

    // Fallback defaults if not in config
    const defaultPrefixes = {
      development: '/dev-api',
      staging: '/staging-api',
      production: '/api'
    };

    return {
      defaultPathPrefix: routingConfig.defaultPathPrefix || defaultPrefixes[env] || '/api',
      wildcardPattern: routingConfig.wildcardPattern || '/*',
      generateFallbackRoute: routingConfig.generateFallbackRoute !== false,
      nestedInToml: env !== 'production' && (routingConfig.nestedInToml !== false)
    };
  }

  /**
   * Get all environment names from config
   */
  getEnvironmentNames() {
    const environments = this.config.environments || {};
    return Object.keys(environments).length > 0 
      ? Object.keys(environments)
      : ['development', 'staging', 'production'];
  }

  /**
   * Get aggregated configuration for all needs
   */
  getAll() {
    return {
      timing: this.getTiming(),
      networking: this.getNetworking(),
      environment: this.getEnvironmentConfig(),
      database: this.getDatabaseConfig(),
      ports: this.getDevelopmentPorts(),
      caching: this.getCaching(),
      monitoring: this.getMonitoring(),
      security: this.getSecurity(),
      testing: this.getTesting(),
      routing: this.getRoutingConfig()
    };
  }
}

/**
 * Lazily-constructed singleton.
 *
 * This was `new FrameworkConfig()` at module scope, so simply importing the
 * package ran the constructor: searching the filesystem for a config file,
 * reading and parsing it, validating the environment, writing to stdout, and —
 * on a validation error — **throwing before the importer's first statement**.
 * Importing the package cost 1,393 ms, which on its own exceeds what the
 * Cloudflare Workers startup budget allows at module scope.
 *
 * The Proxy keeps the published API byte-for-byte (`frameworkConfig.get(...)`,
 * property reads, assignment, `in`, enumeration) while deferring every bit of
 * that work to the first actual access. Nothing observable changed for callers
 * who use it; importers who never touch it now pay nothing.
 */
let _frameworkConfigInstance = null;

/** @returns {FrameworkConfig} the process-wide instance, built on first use */
function resolveFrameworkConfig() {
  if (_frameworkConfigInstance === null) {
    _frameworkConfigInstance = new FrameworkConfig();
  }
  return _frameworkConfigInstance;
}

export const frameworkConfig = new Proxy(Object.create(null), {
  get(_target, prop, receiver) {
    const instance = resolveFrameworkConfig();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
  set(_target, prop, value) {
    return Reflect.set(resolveFrameworkConfig(), prop, value);
  },
  has(_target, prop) {
    return Reflect.has(resolveFrameworkConfig(), prop);
  },
  deleteProperty(_target, prop) {
    return Reflect.deleteProperty(resolveFrameworkConfig(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(resolveFrameworkConfig());
  },
  getOwnPropertyDescriptor(_target, prop) {
    const descriptor = Object.getOwnPropertyDescriptor(resolveFrameworkConfig(), prop);
    // A Proxy must report a non-configurable property as such only if the target
    // has it; the target here is an empty object, so mark everything configurable.
    if (descriptor) descriptor.configurable = true;
    return descriptor;
  },
  getPrototypeOf() {
    return FrameworkConfig.prototype;
  }
});

// Export utility functions
export const getFrameworkConfig = (configPath = null) => {
  return configPath ? new FrameworkConfig(configPath) : resolveFrameworkConfig();
};

export default FrameworkConfig;
