import { schemaManager } from '../schema/SchemaManager.js';

/** Option keys findAll() understands; anything else is an error, not a no-op. */
const FIND_ALL_OPTIONS = ['limit', 'offset', 'orderBy', 'where'];

/**
 * Generic Data Service
 * Provides CRUD operations for any configured data model
 */
export class GenericDataService {
  /**
   * Comparison operators accepted in filter criteria, mapped to SQL.
   *
   * A fixed table, so the operator token is never taken from input. Matches the
   * suffixes GenericRouteHandler parses from the query string (`_gt`, `_lt`,
   * `_like`, …); extend both together.
   *
   * @type {Readonly<Record<string, string>>}
   */
  static QUERY_OPERATORS = Object.freeze({
    $eq: '=',
    $ne: '!=',
    $gt: '>',
    $gte: '>=',
    $lt: '<',
    $lte: '<=',
    $like: 'LIKE'
  });

  /**
   * Create a new GenericDataService instance
   * @param {Object} d1Client - D1 database client
   * @param {string} modelName - Name of the model to work with
   * @param {Object} options - Configuration options
   */
  constructor(d1Client, modelName, options = {}) {
    this.d1Client = d1Client;
    this.modelName = modelName;
    this.schema = schemaManager.getModel(modelName);

    if (!this.schema) {
      throw new Error(`Model '${modelName}' not registered. Use schemaManager.registerModel() first.`);
    }

    // Query result caching
    this.queryCache = new Map();
    this.cacheEnabled = options.cacheEnabled !== false;
    this.defaultCacheTTL = options.defaultCacheTTL || 300; // 5 minutes default

    // Security configuration
    this.securityConfig = {
      maxQueryLimit: options.maxQueryLimit || 1000, // Maximum records per query
      defaultQueryLimit: options.defaultQueryLimit || 100, // Default records per query
      maxBulkOperationSize: options.maxBulkOperationSize || 100, // Maximum records in bulk operations
      enablePagination: options.enablePagination !== false, // Enable pagination by default
      ...options.securityConfig
    };
  }

  /**
   * Validate a column name against the registered schema.
   *
   * Values in this service were always bound as parameters, but **identifiers
   * were interpolated into the SQL string**: `WHERE ${key} = ?`,
   * `ORDER BY ${field} ${direction}`, `SELECT ${fields}`. Keys arrive from
   * GenericRouteHandler._parseQueryCriteria(), which turns *arbitrary URL query
   * parameter names* into criteria keys, and EnhancedRouter mounts that handler
   * for every registered model — so the column position of the query was
   * attacker-controlled over HTTP.
   *
   * The schema was already available at every one of those call sites and was
   * never consulted. An allowlist is the fix: a column either is declared on the
   * model or the query is rejected. Quoting would not be enough, because the
   * point is to reject unknown columns, not to escape them.
   *
   * @param {string} name - Candidate column name
   * @param {string} context - Where it came from, for the error message
   * @returns {string} The validated column name
   * @throws {Error} If the column is not declared on this model
   * @private
   */
  _assertColumn(name, context = 'filter') {
    if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(this.schema.columns, name)) {
      const known = Object.keys(this.schema.columns).join(', ');
      throw new Error(
        `Unknown column '${name}' in ${context} for model '${this.modelName}'. ` +
        `Allowed columns: ${known}`
      );
    }
    return name;
  }

  /**
   * Validate a sort direction. Only two values are legal; anything else used to
   * be interpolated straight into the statement after `.toUpperCase()`, which is
   * not sanitisation.
   *
   * @param {string} direction
   * @returns {'ASC'|'DESC'}
   * @throws {Error} If the direction is not asc/desc
   * @private
   */
  _assertDirection(direction) {
    const normalised = String(direction).toUpperCase();
    if (normalised !== 'ASC' && normalised !== 'DESC') {
      throw new Error(
        `Invalid sort direction '${direction}' for model '${this.modelName}'. Use 'asc' or 'desc'.`
      );
    }
    return normalised;
  }

  /**
   * Build a parameterised WHERE clause with validated column names.
   *
   * Also implements the comparison operators that GenericRouteHandler emits for
   * `?field_gt=`, `?field_lt=` and `?field_like=`. Those were previously
   * fiction: the handler produced `{ $gt: value }` objects and **nothing in the
   * package consumed them** — `$gt` appeared exactly once in src/, on the line
   * that created it — so `?age_gt=30` became `WHERE age = ?` bound to an
   * object. The operator is mapped from a fixed table, never interpolated from
   * input, and the operand stays parameterised.
   *
   * @param {Object} criteria - Column/value pairs; a value may be an operator
   *   object such as `{ $gt: 30 }`
   * @param {string} context - Where the criteria came from, for errors
   * @returns {{clause: string, params: Array}} Empty clause when no criteria
   * @private
   */
  _buildWhereClause(criteria = {}, context = 'filter') {
    const entries = Object.entries(criteria || {});
    if (entries.length === 0) return { clause: '', params: [] };

    const conditions = [];
    const params = [];

    for (const [key, value] of entries) {
      this._assertColumn(key, context);

      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const operators = Object.keys(value);
        if (operators.length !== 1) {
          throw new Error(
            `Filter on column '${key}' of model '${this.modelName}' must hold exactly one ` +
            `operator; received ${operators.length} (${operators.join(', ')}).`
          );
        }

        const [operator] = operators;
        const sqlOperator = GenericDataService.QUERY_OPERATORS[operator];
        if (!sqlOperator) {
          throw new Error(
            `Unsupported query operator '${operator}' on column '${key}' of model ` +
            `'${this.modelName}'. Supported: ${Object.keys(GenericDataService.QUERY_OPERATORS).join(', ')}`
          );
        }

        conditions.push(`${key} ${sqlOperator} ?`);
        params.push(value[operator]);
        continue;
      }

      conditions.push(`${key} = ?`);
      params.push(value);
    }

    return { clause: ` WHERE ${conditions.join(' AND ')}`, params };
  }

  /**
   * Build a validated ORDER BY clause.
   *
   * @param {Object} orderBy - { column: 'asc' | 'desc' }
   * @returns {string} Clause including the leading space, or '' when unsorted
   * @private
   */
  _buildOrderByClause(orderBy) {
    const entries = Object.entries(orderBy || {});
    if (entries.length === 0) return '';

    const clauses = entries.map(([field, direction]) => {
      this._assertColumn(field, 'orderBy');
      return `${field} ${this._assertDirection(direction)}`;
    });

    return ` ORDER BY ${clauses.join(', ')}`;
  }

  /**
   * Generate cache key for query
   * @param {string} operation - Operation type
   * @param {Object} params - Query parameters
   * @returns {string} Cache key
   */
  generateCacheKey(operation, params = {}) {
    return `${this.modelName}:${operation}:${JSON.stringify(params)}`;
  }

  /**
   * Get cached result if valid
   * @param {string} cacheKey - Cache key
   * @returns {any|null} Cached result or null if expired/not found
   */
  getCachedResult(cacheKey) {
    if (!this.cacheEnabled) return null;

    const cached = this.queryCache.get(cacheKey);
    if (!cached) return null;

    // Check if expired
    if (Date.now() > cached.expiresAt) {
      this.queryCache.delete(cacheKey);
      return null;
    }

    return cached.data;
  }

  /**
   * Cache query result
   * @param {string} cacheKey - Cache key
   * @param {any} data - Data to cache
   * @param {number} ttl - Time to live in seconds
   */
  setCachedResult(cacheKey, data, ttl = null) {
    if (!this.cacheEnabled) return;

    const expiresAt = Date.now() + (ttl || this.defaultCacheTTL) * 1000;
    this.queryCache.set(cacheKey, {
      data,
      expiresAt,
      createdAt: Date.now()
    });
  }

  /**
   * Clear cache for specific operations or all cache
   * @param {string} operation - Optional: specific operation to clear
   * @param {Object} params - Optional: specific parameters to clear
   */
  clearCache(operation = null, params = null) {
    if (operation && params) {
      // Clear specific cache entry
      const cacheKey = this.generateCacheKey(operation, params);
      this.queryCache.delete(cacheKey);
    } else if (operation) {
      // Clear all cache entries for an operation
      for (const [key] of this.queryCache) {
        if (key.startsWith(`${this.modelName}:${operation}:`)) {
          this.queryCache.delete(key);
        }
      }
    } else {
      // Clear all cache
      this.queryCache.clear();
    }
  }
  
  /**
   * Format validation errors into a human-readable message
   * @param {Array} errors - Validation errors array
   * @returns {string} Formatted error message
   */
  formatValidationErrors(errors = []) {
    if (!Array.isArray(errors) || errors.length === 0) {
      return 'Unknown validation error';
    }

    const details = errors
      .map((error) => {
        if (!error) {
          return null;
        }

        if (typeof error === 'string') {
          return error;
        }

        if (Array.isArray(error)) {
          return error.map((item) => this.formatValidationErrors([item])).join('; ');
        }

        if (typeof error === 'object') {
          const field = error.field || error.path || error.name || 'field';

          if (error.message) {
            return `${field}: ${error.message}`;
          }

          if (error.reason) {
            return `${field}: ${error.reason}`;
          }

          if (error.code) {
            return `${field}: ${error.code}`;
          }

          try {
            return `${field}: ${JSON.stringify(error)}`;
          } catch {
            return `${field}: ${String(error)}`;
          }
        }

        return String(error);
      })
      .filter(Boolean);

    return details.length > 0 ? details.join('; ') : 'Unknown validation error';
  }

  /**
   * Create a new record
   * @param {Object} data - Record data
   * @returns {Promise<Object>} Created record
   */
  async create(data) {
    // Validate data
    const validation = schemaManager.validateData(this.modelName, data);
    if (!validation.valid) {
      const errorMessage = this.formatValidationErrors(validation.errors);
      throw new Error(`Validation failed: ${errorMessage}`);
    }

    // Generate ID if not provided
    const recordData = { ...validation.data };
    if (!recordData.id) {
      recordData.id = this.d1Client.generateId();
    }

    // Set timestamps
    const now = this.d1Client.getCurrentTimestamp();
    if (this.schema.columns.created_at && !recordData.created_at) {
      recordData.created_at = now;
    }
    if (this.schema.columns.updated_at && !recordData.updated_at) {
      recordData.updated_at = now;
    }

    // Generate SQL
    const { sql, params } = schemaManager.generateSQL(this.modelName, 'create', recordData);

    // Execute
    const result = await this.d1Client.run(sql, params);

    if (result.success) {
      // Clear relevant caches after successful creation
      this.clearCache('findAll');
      
      return { ...recordData, id: recordData.id };
    }

    throw new Error('Failed to create record');
  }

  /**
   * Find records by criteria with advanced options
   * @param {Object} criteria - Search criteria
   * @param {Array} include - Relationships to include
   * @param {Array} fields - Fields to select
   * @returns {Promise<Array>} Found records
   */
  async find(criteria = {}, include = [], fields = null) {
    const cacheKey = this.generateCacheKey('find', { criteria, include, fields });
    const cached = this.getCachedResult(cacheKey);
    
    if (cached !== null) {
      return cached;
    }

    let result;
    if (include.length > 0) {
      result = await this.findWithRelations(criteria, include, fields);
    } else {
      const { sql, params } = schemaManager.generateSQL(this.modelName, 'read', { where: criteria, fields });
      result = await this.d1Client.all(sql, params);
    }
    
    // Cache the result
    this.setCachedResult(cacheKey, result);
    
    return result;
  }

  /**
   * Reject option keys findAll does not understand.
   *
   * An unrecognised key was dropped silently, so findAll({ filters: { userId } })
   * -- a plausible guess, since find(), count() and paginate() all take their
   * criteria positionally while this one takes { where } -- ran with no WHERE
   * clause and returned every row in the table. In a multi-tenant service that
   * is other tenants' data. This class already refuses an undeclared *column*
   * rather than quoting it; an undeclared *option* gets the same treatment.
   *
   * @param {Object} options - the bag passed to findAll
   * @throws {Error} on any key outside FIND_ALL_OPTIONS
   */
  _assertKnownOptions(options) {
    const unknown = Object.keys(options).filter((key) => !FIND_ALL_OPTIONS.includes(key));
    if (unknown.length === 0) return;

    const hint = unknown.some((key) => /^(filters?|criteria)$/.test(key))
      ? ' Filter criteria go in `where`.'
      : '';
    throw new Error(
      `findAll: unknown option(s) ${unknown.map((k) => `'${k}'`).join(', ')}. ` +
      `Known options: ${FIND_ALL_OPTIONS.join(', ')}.${hint}`
    );
  }

  /**
   * Find all records with pagination and security limits
   * @param {Object} options - Query options
   * @param {number} options.limit - Maximum records to return (default: configured default, max: configured max)
   * @param {number} options.offset - Number of records to skip (default: 0)
   * @param {Object} options.orderBy - Sort options {field: 'asc'|'desc'}
   * @param {Object} options.where - Filter criteria
   * @returns {Promise<Object>} Paginated result with data, total, limit, offset
   */
  async findAll(options = {}) {
    this._assertKnownOptions(options);

    // Apply security limits
    const requestedLimit = options.limit !== undefined ? options.limit : this.securityConfig.defaultQueryLimit;

    // Validate limit before applying security constraints
    if (requestedLimit <= 0) {
      throw new Error(`Invalid limit: ${requestedLimit}. Must be positive.`);
    }

    const limit = Math.min(requestedLimit, this.securityConfig.maxQueryLimit);
    const offset = Math.max(0, options.offset || 0);

    // Prevent excessive offset (basic protection against very large offsets)
    if (offset > 1000000) {
      throw new Error(`Offset too large: ${offset}. Maximum allowed offset is 1,000,000.`);
    }

    const queryOptions = {
      limit,
      offset,
      orderBy: options.orderBy,
      where: options.where || {}
    };

    const cacheKey = this.generateCacheKey('findAll', queryOptions);
    const cached = this.getCachedResult(cacheKey);

    if (cached !== null) {
      return cached;
    }

    // Build query with pagination. Column names and sort directions are
    // allowlisted against the schema; values stay parameterised.
    const where = this._buildWhereClause(options.where, 'findAll filter');
    const orderBy = this._buildOrderByClause(options.orderBy);

    const sql =
      `SELECT * FROM ${this.schema.tableName}${where.clause}${orderBy} LIMIT ? OFFSET ?`;
    const params = [...where.params, limit, offset];

    // Execute the query
    const data = await this.d1Client.all(sql, params);

    // Get total count for pagination (without LIMIT/OFFSET)
    const countSql = `SELECT COUNT(*) as total FROM ${this.schema.tableName}${where.clause}`;
    const countParams = [...where.params];

    const countResult = await this.d1Client.first(countSql, countParams);
    const total = countResult ? countResult.total : 0;

    const result = {
      data,
      pagination: {
        total,
        limit,
        offset,
        hasNext: offset + limit < total,
        hasPrev: offset > 0,
        totalPages: Math.ceil(total / limit),
        currentPage: Math.floor(offset / limit) + 1
      }
    };

    // Cache the result
    this.setCachedResult(cacheKey, result);
    
    return result;
  }

  /**
   * Update a record
   * @param {string} id - Record ID
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object>} Updated record
   */
  async update(id, updates) {
    // Validate updates
    const validation = schemaManager.validateData(this.modelName, updates);
    if (!validation.valid) {
      const errorMessage = this.formatValidationErrors(validation.errors);

      throw new Error(`Validation failed: ${errorMessage}`);
    }

    // Set updated timestamp
    const updateData = { ...validation.data, id };
    if (this.schema.columns.updated_at) {
      updateData.updated_at = this.d1Client.getCurrentTimestamp();
    }

    // Generate SQL
    const { sql, params } = schemaManager.generateSQL(this.modelName, 'update', updateData);

    // Execute
    const result = await this.d1Client.run(sql, params);

    if (result.success) {
      // Return updated record
      return await this.findById(id);
    } else {
      throw new Error('Failed to update record');
    }
  }

  /**
   * Delete a record
   * @param {string} id - Record ID
   * @returns {Promise<boolean>} Success status
   */
  async delete(id) {
    const { sql, params } = schemaManager.generateSQL(this.modelName, 'delete', { id });
    const result = await this.d1Client.run(sql, params);
    return result.success;
  }

  /**
   * Count records matching criteria
   * @param {Object} criteria - Count criteria
   * @returns {Promise<number>} Record count
   */
  async count(criteria = {}) {
    const where = this._buildWhereClause(criteria, 'count filter');
    const sql = `SELECT COUNT(*) as count FROM ${this.schema.tableName}${where.clause}`;

    const result = await this.d1Client.first(sql, where.params);
    return result?.count || 0;
  }

  /**
   * Check if record exists
   * @param {string} id - Record ID
   * @returns {Promise<boolean>} Existence status
   */
  async exists(id) {
    const record = await this.findById(id);
    return !!record;
  }

  /**
   * Get paginated results
   * @param {Object} criteria - Search criteria
   * @param {Object} pagination - Pagination options
   * @returns {Promise<Object>} Paginated results
   */
  async paginate(criteria = {}, pagination = {}) {
    const { page = 1, limit = 10 } = pagination;
    const offset = (page - 1) * limit;

    // Get total count
    const total = await this.count(criteria);

    // Get paginated results. Column names are allowlisted against the schema.
    const where = this._buildWhereClause(criteria, 'paginate filter');
    const sql = `SELECT * FROM ${this.schema.tableName}${where.clause} LIMIT ? OFFSET ?`;
    const params = [...where.params, limit, offset];

    const records = await this.d1Client.all(sql, params);

    return {
      data: records,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNext: page * limit < total,
        hasPrev: page > 1
      }
    };
  }

  /**
   * Find a single record by ID
   * @param {string|number} id - Record ID
   * @param {Array} include - Relations to include
   * @param {Array} fields - Fields to select
   * @returns {Promise<Object|null>} Found record or null
   */
  async findById(id, include = [], fields = null) {
    const result = await this.find({ id }, include, fields);
    return result && result.length > 0 ? result[0] : null;
  }
}

/**
 * Factory function to create a data service for a model
 * @param {Object} d1Client - D1 database client
 * @param {string} modelName - Name of the model
 * @returns {GenericDataService} Data service instance
 */
/**
 * Factory function to create a data service for a model
 * @param {Object} d1Client - D1 database client
 * @param {string} modelName - Name of the model
 * @returns {GenericDataService} Data service instance
 */
export function createDataService(d1Client, modelName) {
  return new GenericDataService(d1Client, modelName);
}

/**
 * Get all available data services
 * @returns {Object} Map of model names to service instances
 */
export function getAllDataServices() {
  const services = {};
  // Note: This would require schemaManager to have getAllModels method
  // for (const [modelName] of schemaManager.getAllModels()) {
  //   services[modelName] = new GenericDataService(d1Client, modelName);
  // }
  return services;
}
