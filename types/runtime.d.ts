/**
 * Type definitions for `@tamyla/clodo-framework/runtime` — the Worker runtime
 * entry point.
 *
 * These were written by reading the implementations, not generated, so they
 * describe the contract as it actually is. Notably the middleware contract:
 * a factory returns an **object with lifecycle hooks**, not a handler decorator.
 * The decorator-shaped helpers of the same names in
 * `@tamyla/clodo-framework/worker` are a different, incompatible contract; see
 * the header comment in src/worker/integration.js.
 */

// ───────────────────────────────────────────────────────────── middleware ──

/**
 * A middleware is a plain object; every hook is optional and the composer calls
 * only the ones present.
 *
 * Phase order: `preprocess` → `authenticate` → `validate` → handler (wrapped by
 * `wrapHandler` if any middleware provides one) → `postprocess`, in reverse
 * registration order.
 *
 * Returning a `Response` from any pre-handler hook short-circuits the chain.
 */
export interface Middleware {
  /** Runs first. Return a Response to short-circuit (e.g. a CORS preflight). */
  preprocess?(request: Request): Response | null | void | Promise<Response | null | void>;
  /** Runs after preprocess. Return a Response to reject (e.g. 401). */
  authenticate?(request: Request): Response | null | void | Promise<Response | null | void>;
  /** Runs after authenticate. Return a Response to reject (e.g. 422). */
  validate?(request: Request): Response | null | void | Promise<Response | null | void>;
  /**
   * Wraps handler execution. Only one middleware in a chain may provide this;
   * the composer uses the first it finds.
   */
  wrapHandler?(request: Request, handler: (request: Request) => Promise<Response>): Promise<Response>;
  /**
   * Runs after the handler, in reverse order. Receives the original request as
   * the second argument so it can read per-request state such as a start time.
   * Return a Response to replace the current one.
   */
  postprocess?(response: Response, request: Request): Response | void | Promise<Response | void>;
}

/** The result of {@link composeMiddleware}; itself nestable as a Middleware. */
export interface ComposedMiddleware extends Middleware {
  /** Run the whole chain around `handler`. */
  execute(request: Request, handler: (request: Request) => Promise<Response>): Promise<Response>;
}

export interface CorsOptions {
  /** Allowed origins. `'*'` allows any. Accepts `origin` as an alias. */
  origins?: string | string[];
  origin?: string | string[];
  methods?: string[];
  headers?: string[];
  credentials?: boolean;
  /** Preflight cache lifetime in seconds. Default 86400. */
  maxAge?: number | string;
}

export interface ErrorHandlerOptions {
  /** Include stack traces in the response body. Do not enable in production. */
  exposeStack?: boolean;
  logger?: Pick<Console, 'error'>;
  /** Build the error response yourself. */
  format?(error: Error, request: Request): Response;
}

export interface LoggerOptions {
  level?: 'debug' | 'info' | 'warn' | 'error';
  /** Wrapped in brackets and prefixed to each line. */
  prefix?: string;
  includeHeaders?: boolean;
  /** Default true. Latency is measured across the handler. */
  includeLatency?: boolean;
  logger?: Pick<Console, 'debug' | 'info' | 'warn' | 'error' | 'log'>;
}

export interface RateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  /** Derive the bucket key from the request. Defaults to client IP. */
  keyGenerator?(request: Request): string;
}

export interface BearerAuthOptions {
  /** A literal token, or a predicate over the presented token. */
  token?: string | ((token: string) => boolean | Promise<boolean>);
  /** Used in the WWW-Authenticate challenge. Default 'API'. */
  realm?: string;
  /** Default 'Authorization'. */
  headerName?: string;
}

export interface ApiKeyAuthOptions {
  /** Accepted keys, or a predicate over the presented key. */
  keys?: string | string[] | ((key: string) => boolean | Promise<boolean>);
  /** Default 'X-API-Key'. */
  headerName?: string;
  /** Also accept the key from this query parameter. */
  queryParam?: string;
}

export declare function createCorsMiddleware(options?: CorsOptions): Middleware;
export declare function createErrorHandler(options?: ErrorHandlerOptions): Middleware;
export declare function createLogger(options?: LoggerOptions): Middleware;
export declare function createRateLimitGuard(options?: RateLimitOptions): Middleware;
export declare function createBearerAuth(options?: BearerAuthOptions): Middleware;
export declare function createApiKeyAuth(options?: ApiKeyAuthOptions): Middleware;

/** Falsy entries are ignored, so `cond && mw` is safe. */
export declare function composeMiddleware(
  ...middlewares: Array<Middleware | false | null | undefined>
): ComposedMiddleware;

export declare class MiddlewareRegistry {
  register(name: string, middleware: Middleware): void;
  get(name: string): Middleware | undefined;
  has(name: string): boolean;
  list(): string[];
}

export declare class MiddlewareComposer {
  constructor(middlewares?: Middleware[]);
  use(middleware: Middleware): this;
  execute(request: Request, handler: (request: Request) => Promise<Response>): Promise<Response>;
}

// ──────────────────────────────────────────────── environment validation ──

export interface EnvironmentGuardConfig {
  /** Bindings/variables that must be present; absence is an error. */
  required?: string[];
  /** Recorded but not enforced. */
  optional?: string[];
  /** Extra per-variable predicates. */
  validators?: Record<string, (value: unknown) => boolean>;
  /** Default true. */
  throwOnMissing?: boolean;
}

export interface EnvironmentCheckResult {
  valid: boolean;
  missing: string[];
  errors: string[];
}

export declare class EnvironmentGuard {
  constructor(config?: EnvironmentGuardConfig);
  check(env: Record<string, unknown>): EnvironmentCheckResult;
  assert(env: Record<string, unknown>): void;
}

/**
 * Note the signature: this takes a **config object**. The same-named export from
 * `@tamyla/clodo-framework/worker` takes an array of environment names instead.
 */
export declare function createEnvironmentGuard(config?: EnvironmentGuardConfig): EnvironmentGuard;

// ───────────────────────────────────────────────────────── schema & data ──

export type ColumnType = 'string' | 'number' | 'boolean' | 'datetime' | 'json';

export interface ColumnDefinition {
  type: ColumnType;
  primaryKey?: boolean;
  required?: boolean;
  unique?: boolean;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  /** Regular expression source, applied to string values. */
  pattern?: string;
  format?: 'email' | 'url' | 'uuid' | string;
}

export interface ModelSchema {
  tableName?: string;
  columns: Record<string, ColumnDefinition>;
  indexes?: Array<{ fields: string[]; unique?: boolean }>;
  validation?: { customValidators?: Record<string, (value: unknown) => boolean> };
}

export declare class SchemaManager {
  registerModel(name: string, schema: ModelSchema): void;
  getModel(name: string): ModelSchema | undefined;
  getAllModels(): Map<string, ModelSchema>;
  validateData(modelName: string, data: Record<string, unknown>): { valid: boolean; errors: string[] };
  /**
   * @throws if a `where` key or `fields` entry is not a declared column of the
   *   model, or if a value is an unsupported operator object. Identifiers are
   *   allowlisted, never interpolated.
   */
  generateSQL(
    modelName: string,
    operation: 'create' | 'read' | 'update' | 'delete',
    params?: Record<string, unknown>
  ): { sql: string; params: unknown[] };
  clearSchemaCache(): void;
}

export declare const schemaManager: SchemaManager;

/** Comparison operators accepted in filter criteria. */
export interface QueryOperators {
  $eq?: unknown;
  $ne?: unknown;
  $gt?: unknown;
  $gte?: unknown;
  $lt?: unknown;
  $lte?: unknown;
  /** SQL LIKE; supply your own `%` wildcards. */
  $like?: string;
}

/**
 * A filter value is either a literal (equality) or exactly one operator.
 * Keys must be columns declared on the model, or the call throws.
 */
export type FilterCriteria = Record<string, unknown | QueryOperators>;

export type SortDirection = 'asc' | 'desc' | 'ASC' | 'DESC';

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasNext: boolean;
    hasPrev: boolean;
    totalPages: number;
    currentPage: number;
  };
}

export interface DataServiceOptions {
  cacheEnabled?: boolean;
  /** Seconds. Default 300. */
  defaultCacheTTL?: number;
  maxQueryLimit?: number;
  defaultQueryLimit?: number;
  maxBulkOperationSize?: number;
  enablePagination?: boolean;
}

/**
 * CRUD over a registered model.
 *
 * Every method that accepts criteria validates column names and sort directions
 * against the model's schema and throws on anything undeclared. Values are bound
 * as parameters.
 */
export declare class GenericDataService<T = Record<string, unknown>> {
  static readonly QUERY_OPERATORS: Readonly<Record<string, string>>;
  constructor(d1Client: unknown, modelName: string, options?: DataServiceOptions);
  create(data: Partial<T>): Promise<T>;
  find(criteria?: FilterCriteria, include?: string[], fields?: string[] | null): Promise<T[]>;
  findById(id: string | number, include?: string[], fields?: string[] | null): Promise<T | null>;
  findAll(options?: {
    limit?: number;
    offset?: number;
    orderBy?: Record<string, SortDirection>;
    where?: FilterCriteria;
  }): Promise<PaginatedResult<T>>;
  paginate(criteria?: FilterCriteria, pagination?: { page?: number; limit?: number }): Promise<PaginatedResult<T>>;
  count(criteria?: FilterCriteria): Promise<number>;
  update(id: string | number, updates: Partial<T>): Promise<T>;
  delete(id: string | number): Promise<boolean>;
  exists(id: string | number): Promise<boolean>;
}

export declare function createDataService<T = Record<string, unknown>>(
  d1Client: unknown,
  modelName: string
): GenericDataService<T>;

// ───────────────────────────────────────────────────────────── routing ──

export declare class RequestContext {
  readonly request: Request;
  readonly env: Record<string, unknown>;
  readonly ctx: unknown;
  readonly params: Record<string, string>;
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

/** Factory form of {@link RequestContext}. */
export declare function createRequestContext(
  request: Request,
  env?: Record<string, unknown>,
  ctx?: unknown,
  params?: Record<string, string>
): RequestContext;

export type RouteHandler = (
  request: Request,
  env?: Record<string, unknown>,
  ctx?: unknown
) => Response | Promise<Response>;

export declare class EnhancedRouter {
  constructor(d1Client?: unknown, options?: Record<string, unknown>);
  get(path: string, handler: RouteHandler): this;
  post(path: string, handler: RouteHandler): this;
  put(path: string, handler: RouteHandler): this;
  patch(path: string, handler: RouteHandler): this;
  delete(path: string, handler: RouteHandler): this;
  /** Mounts generated CRUD routes for every registered model. */
  registerGenericRoutes?(): this;
  handleRequest(
    method: string,
    path: string,
    request: Request,
    env?: Record<string, unknown>,
    ctx?: unknown
  ): Promise<Response>;
}

/**
 * Factory form of {@link EnhancedRouter}. This is the form every generated
 * service imports, so it has to stay exported from this entry point.
 */
export declare function createEnhancedRouter(
  d1Client?: unknown,
  options?: Record<string, unknown>
): EnhancedRouter;

export declare class GenericRouteHandler {
  /** Query-string suffixes mapped to filter operators, longest first. */
  static readonly QUERY_SUFFIXES: ReadonlyArray<{ suffix: string; operator: string }>;
  constructor(d1Client: unknown, modelName: string, options?: Record<string, unknown>);
  handleList(request: Request): Promise<Response>;
  handleGet(request: Request, id: string): Promise<Response>;
  handleCreate(request: Request): Promise<Response>;
  handleUpdate(request: Request, id: string): Promise<Response>;
  handleDelete(request: Request, id: string): Promise<Response>;
}

export declare function createRouteHandlers(
  d1Client: unknown,
  options?: Record<string, unknown>
): Record<string, GenericRouteHandler>;

// ─────────────────────────────────────────────── modules and features ──

export interface HookContext {
  [key: string]: unknown;
}

export declare class ModuleManager {
  register(name: string, module: Record<string, unknown>): void;
  executeHooks(hookName: string, context?: HookContext): Promise<void>;
  getModule(name: string): Record<string, unknown> | undefined;
}

export declare const moduleManager: ModuleManager;

export declare class FeatureFlagManager {
  constructor(flags?: Record<string, boolean>);
  isEnabled(feature: string): boolean;
  enable(feature: string): void;
  disable(feature: string): void;
  getEnabled(): string[];
}

// ───────────────────────────────────────────────────────────── health ──

export declare class HealthChecker {
  constructor(options?: Record<string, unknown>);
  check(): Promise<{ healthy: boolean; checks: Record<string, unknown> }>;
}

// ─────────────────────────────────────────────────────── domain config ──

export declare function createDomainConfigSchema(options?: Record<string, unknown>): Record<string, unknown>;
export declare function validateDomainConfig(
  data: Record<string, unknown>,
  schema?: Record<string, unknown> | null
): { valid: boolean; errors: string[] };
export declare function createDefaultDomainConfig(
  serviceName: string,
  domainName: string,
  environment?: string
): Record<string, unknown>;

// ──────────────────────────────────────────────────────────── identity ──

export declare const FRAMEWORK_VERSION: string;
export declare const FRAMEWORK_NAME: string;

// The runtime entry also re-exports the reliability primitives, the framework
// error types and the Cloudflare binding helpers (R2, KV, AI, Vectorize, cache,
// queues, analytics, email, scheduled, durable objects). Those are not declared
// here yet — a deliberate omission rather than an oversight: hand-writing them
// would add several hundred more lines to maintain by hand, and the plan is to
// generate declarations from the JSDoc already in src/. Until then they resolve
// as `any`, which is what they did before this file existed.
//
// `export * from './index.js'` is deliberately NOT used: SchemaManager,
// GenericDataService and several others are declared in both files, so the
// star re-export would produce duplicate-identifier errors.
