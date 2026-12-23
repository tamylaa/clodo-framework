# @tamyla/clodo-runtime

[![npm](https://img.shields.io/npm/v/@tamyla/clodo-runtime)](https://www.npmjs.com/package/@tamyla/clodo-runtime)
[![dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](https://www.npmjs.com/package/@tamyla/clodo-runtime?activeTab=dependencies)
[![license](https://img.shields.io/npm/l/@tamyla/clodo-runtime)](https://github.com/tamylaa/clodo-framework/blob/main/LICENSE)

Ergonomic helpers for Cloudflare Workers bindings: KV, R2, D1, Vectorize,
Queues, Workers AI, Durable Objects, Analytics Engine, Email and service
bindings.

**Zero dependencies. One import per binding. Bundles for the Workers runtime**
— every one of its 26 entry points is checked against the Workers import graph
on each build, so nothing here can reach a Node builtin. No `nodejs_compat`, no
compatibility flags, no polyfills.

```bash
npm install @tamyla/clodo-runtime
```

> **Status: `0.x`.** The code is older than the version number — it shipped for
> about a year inside `@tamyla/clodo-framework`, where it could not be used (see
> [below](#relationship-to-tamylaclodo-framework)). The *packaging* is new and
> the surface may still move before 1.0. 87 contract tests cover it, and writing
> them found eight defects, all fixed — [CHANGELOG.md](./CHANGELOG.md) names
> every one.

## What this is, and what it isn't

Cloudflare's bindings are good primitives with thin ergonomics. You write the
same `JSON.parse(await env.KV.get(key))`, the same cache-aside, the same queue
envelope, the same cursor loop over `list()`, in every project. This package is
those patterns, typed and tested.

It is **not a router and not a framework**. If you want routing and middleware,
use [Hono](https://hono.dev) — that argument is settled and Hono won it. This
works alongside it.

It is **not infrastructure-as-code**. If you want to declare your resources, use
[Alchemy](https://alchemy.run) or Terraform or `wrangler.jsonc`. This is about
*using* bindings at runtime, not creating them.

```
   provision your resources   →   Alchemy / wrangler / Terraform
   route your requests        →   Hono
   use your bindings          →   this
```

## Quick look

```js
import { KVStorage, KVCache } from '@tamyla/clodo-runtime/utilities/kv';
import { R2Storage }          from '@tamyla/clodo-runtime/utilities/storage';
import { QueueProducer }      from '@tamyla/clodo-runtime/utilities/queues';
import { AIClient, Models }   from '@tamyla/clodo-runtime/utilities/ai';

export default {
  async fetch(request, env) {
    const kv = new KVStorage(env.MY_KV);
    const cache = new KVCache(env.MY_KV);
    const r2 = new R2Storage(env.MY_BUCKET);
    const ai = new AIClient(env.AI);

    // Objects in, objects out. No JSON.parse at the call site.
    await kv.set('user:1', { name: 'Ada' }, { expirationTtl: 3600 });
    const user = await kv.get('user:1');

    // Cache-aside, written once.
    const report = await cache.getOrSet('report:today', async () => {
      return expensiveQuery(env.DB);
    }, { ttl: 300 });

    // Batch reads return a Map; setMany takes it straight back.
    const many = await kv.getMany(['a', 'b', 'c']);

    // Paginated list() collapsed into one call.
    const { objects } = await r2.list('uploads/');

    const answer = await ai.generateText('Summarise this', {
      model: Models.TEXT_GENERATION
    });

    return Response.json({ user, report, objects, answer });
  }
};
```

### Declare the bindings

`env.MY_KV` exists only because `wrangler.jsonc` says so. Nothing in this
package creates a binding; it wraps one you have already declared. If the
snippet above reads `undefined`, this is the missing half:

```jsonc
{
  "name": "my-worker",
  "main": "src/index.js",
  "compatibility_date": "2026-01-01",

  // wrangler kv namespace create MY_KV
  "kv_namespaces": [
    { "binding": "MY_KV", "id": "<id wrangler printed>" }
  ],

  // wrangler r2 bucket create my-bucket
  "r2_buckets": [
    { "binding": "MY_BUCKET", "bucket_name": "my-bucket" }
  ],

  // wrangler d1 create my-db
  "d1_databases": [
    { "binding": "DB", "database_name": "my-db", "database_id": "<id>" }
  ],

  "ai": { "binding": "AI" },

  // wrangler vectorize create my-index --dimensions 768 --metric cosine
  "vectorize": [
    { "binding": "VECTORIZE", "index_name": "my-index" }
  ],

  // wrangler queues create my-queue
  "queues": {
    "producers": [{ "binding": "MY_QUEUE", "queue": "my-queue" }],
    "consumers": [{ "queue": "my-queue", "max_batch_size": 10 }]
  },

  "analytics_engine_datasets": [
    { "binding": "ANALYTICS", "dataset": "my_dataset" }
  ],

  "durable_objects": {
    "bindings": [{ "name": "GAME", "class_name": "Game" }]
  },
  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["Game"] }
  ]
}
```

Take only the blocks you need — an unused binding is a resource you are paying
attention to for nothing. The binding **name** is yours to choose; it is the
key on `env`, and the only contract between the two files.

Durable Object classes additionally have to be exported from your Worker's
entry module, and a class that is in `durable_objects.bindings` but missing
from `migrations` will fail at deploy rather than at runtime.

### What one import costs

"One import per binding" is the thing that keeps a Worker small, so here are
the figures. Bundled for the Workers target, **unminified**. Minifying
takes about another 60% off: the four-binding quick look above measures 19.1 kB
unminified and **7.2 kB minified**, which is what would actually ship.

| Import | | Import | |
| --- | --- | --- | --- |
| `/validation/env` | 3.8 kB | `/utilities/cache` | 9.8 kB |
| `/utilities/queues` | 5.3 kB | `/middleware/factories` | 10.1 kB |
| `/errors` | 5.4 kB | `/reliability` | 13.6 kB |
| `/utilities/scheduled` | 5.5 kB | `/middleware` | 13.7 kB |
| `/utilities/bindings` | 5.5 kB | `/utilities/durable-objects` | 16.5 kB |
| `/utilities/ai` | 6.6 kB | `/schema` | 17.4 kB |
| `/utilities/analytics` | 6.8 kB | `/worker` | 36.6 kB |
| `/utilities/storage` | 7.0 kB | `/services` | 37.8 kB |
| `/utilities/kv` | 7.2 kB | `/handlers` | 67.7 kB |
| `/utilities/vectorize` | 7.7 kB | `/routing` | 87.5 kB |
| `/utilities/email` | 7.9 kB | `/utilities` | 91.7 kB |
| `/routing/context` | 9.3 kB | `/runtime` | 223.3 kB |

A Worker that only caches things pays 7.2 kB. The convenience barrels at the
bottom — `/utilities` and `/runtime` — re-export everything, so importing from
them pulls in all eleven families whether you use them or not. They exist for
exploration and for migrating code that already imported the framework root.
**Import from the leaf subpaths in anything you ship.**

## What's covered

| Binding | Import | Main exports |
| --- | --- | --- |
| KV | `/utilities/kv` | `KVStorage`, `KVCache`, `KVWithMetadata` |
| R2 | `/utilities/storage` | `R2Storage`, `handleFileUpload`, `serveFile` |
| D1 | `/services`, `/schema` | `GenericDataService`, `D1Client`, `SchemaManager` |
| Queues | `/utilities/queues` | `QueueProducer`, `QueueConsumer`, `MessageBuilder`, `MessageTypes` |
| Vectorize | `/utilities/vectorize` | `VectorStore`, `VectorSearch`, `EmbeddingHelper` |
| Workers AI | `/utilities/ai` | `AIClient`, `Models`, `createSSEStream`, `streamResponse` |
| Durable Objects | `/utilities/durable-objects` | `DurableObjectBase`, `Counter`, `RateLimiter`, `SessionStore`, `WebSocketRoom` |
| Analytics Engine | `/utilities/analytics` | `AnalyticsWriter`, `EventTracker`, `MetricsCollector` |
| Email | `/utilities/email` | `EmailHandler`, `EmailParser`, `EmailBuilder` |
| Service bindings | `/utilities/bindings` | `ServiceBindingClient`, `RPCClient`, `ServiceRouter` |
| Cron | `/utilities/scheduled` | `ScheduledHandler`, `CronJob`, `JobScheduler` |
| Cache / Redis | `/utilities/cache` | `RateLimiter`, `SessionManager`, `Leaderboard`, `UpstashRedis` |

Also included, usable or ignorable as you like: `/routing` (`EnhancedRouter`),
`/middleware` (CORS, logging, errors, rate limiting, API-key and bearer auth),
`/validation/env` (`EnvironmentGuard`), `/errors`, and `/reliability`.

## Method reference

The names, so you do not have to guess them. `R2Storage` uploads with
`upload()` and has no `put()`; `MetricsCollector` increments with `counter()`
and has no `increment()`. Both are easy guesses and both are wrong, which is
why this table is here.

Curated to what you call — internal helpers are omitted. Every subpath ships
`.d.ts`, so your editor has the complete surface with signatures.

| Class | Methods |
| --- | --- |
| `KVStorage` | `get`, `set`, `delete`, `list`, `exists`, `getMany`, `setMany`, `getWithMetadata` |
| `KVCache` | `get`, `set`, `delete`, `getOrSet`, `wrap`, `invalidatePrefix` |
| `KVWithMetadata` | `get`, `set`, `updateMetadata` |
| `R2Storage` | `upload`, `get`, `head`, `delete`, `deleteMany`, `list`, `exists`, `copy`, `move`, `createSignedUrlInfo` |
| `QueueProducer` | `send`, `sendBatch`, `sendWithRetry` |
| `QueueConsumer` | `process`, `processTyped`, `ackAll`, `retryAll`, `getStats` |
| `MessageBuilder` | `data`, `meta`, `priority`, `build` |
| `VectorStore` | `insert`, `upsert`, `query`, `getByIds`, `deleteByIds`, `describe` |
| `VectorSearch` | `search`, `indexDocument`, `indexDocuments`, `findSimilar` |
| `EmbeddingHelper` | `embed`, `chunkText`, `embedDocument` |
| `AIClient` | `run`, `generateText`, `chat`, `embed`, `generateImage`, `classifyImage`, `detectObjects`, `transcribe`, `translate`, `summarize`, `analyzeSentiment`, `similarity` |
| `DurableObjectBase` | `getState`, `setState`, `deleteState`, `getMany`, `setMany`, `listState`, `transaction`, `setAlarm`, `getAlarm`, `deleteAlarm`, `json`, `error` |
| `Counter` | `getValue`, `increment`, `decrement`, `set`, `reset`, `getHistory` |
| `SessionStore` | `getSession`, `setSession`, `updateSession`, `deleteSession` |
| `WebSocketRoom` | `handleWebSocket`, `broadcast`, `getMembers`, `getRoomState` |
| `AnalyticsWriter` | `write`, `writeBatch` |
| `EventTracker` | `pageView`, `event`, `error`, `apiRequest`, `userAction` |
| `MetricsCollector` | `timing`, `counter`, `gauge`, `request`, `startTimer`, `flush` |
| `EmailHandler` | `parse`, `forward`, `reply`, `reject`, `raw`, `rawText` |
| `EmailBuilder` | `from`, `to`, `cc`, `bcc`, `subject`, `text`, `html`, `header`, `attachment`, `build` |
| `ServiceBindingClient` | `fetch`, `get`, `post`, `put`, `patch`, `delete` |
| `RPCClient` | `call`, `batch` |
| `ScheduledHandler` | `register`, `setDefault`, `use`, `handle` |
| `JobScheduler` | `schedule`, `getReadyJobs`, `complete`, `reschedule` |
| `SessionManager` | `create`, `get`, `update`, `destroy`, `refresh` |
| `Leaderboard` | `setScore`, `incrementScore`, `getRank`, `getScore`, `getTop`, `getAround` |
| `GenericDataService` | `create`, `find`, `findById`, `findAll`, `update`, `delete`, `count`, `exists`, `paginate`, `clearCache` |
| `D1Client` | `all`, `first`, `run`, `batch`, `generateId`, `getCurrentTimestamp` |
| `SchemaManager` | `registerModel`, `getModel`, `getAllModels`, `hasModel`, `generateSQL`, `validateData` |

`UpstashRedis` mirrors the Redis command names it supports: `get`, `set`,
`del`, `exists`, `expire`, `ttl`, `incr`, `incrby`, `decr`, the `h*` hash
commands, the `l*`/`r*` list commands, the `s*` set commands, the `z*` sorted-set
commands, plus `execute` and `pipeline` for anything not wrapped.

### Two shapes, deliberately

Most families are **wrappers you call**: `new KVStorage(env.KV)` and then
`.get()`, `.set()`, `.getMany()`.

The Durable Object classes are **base classes you extend**. Durable Objects are
addressed over `fetch`, so `Counter.increment(request)` takes a `Request` and
returns a `Response`, reading `?amount=` from the URL. That is the grain of the
platform, not an inconsistency — but it means you subclass these rather than
call them:

```js
import { DurableObjectBase } from '@tamyla/clodo-runtime/utilities/durable-objects';

export class Game extends DurableObjectBase {
  async fetch(request) {
    const board = await this.getState('board', []);   // storage, typed
    return this.json({ board });                      // Response helper
  }
}
```

### One thing that isn't a Cloudflare binding

`/utilities/cache` exports `UpstashRedis` and `UpstashCache`, which talk to
[Upstash](https://upstash.com) over its REST API. They work in a Worker because
they are `fetch`-based, but they are a third-party service and need an Upstash
token, not a binding. The other exports from that path (`RateLimiter`,
`SessionManager`, `Leaderboard`) are KV-backed and need no such thing.

Their constructors differ, which is worth knowing before you hit it:
`new UpstashCache(url, token, options)` builds its own client, while
`new RateLimiter(redis, options)` takes one you already made.

## D1, and SQL identifiers

`GenericDataService` gives you CRUD over a D1 table from a schema definition,
with filtering, sorting and pagination. Declare your table once, then query it:

```js
import { schemaManager }                  from '@tamyla/clodo-runtime/schema';
import { GenericDataService, D1Client }   from '@tamyla/clodo-runtime/services';

schemaManager.registerModel('users', {
  tableName: 'users',
  columns: {
    id:         { type: 'text', primaryKey: true },
    name:       { type: 'text' },
    status:     { type: 'text' },
    age:        { type: 'integer' },
    created_at: { type: 'text' }
  }
});

// Inside the Worker:
const users = new GenericDataService(new D1Client(env.DB), 'users');

const page = await users.paginate(
  { status: 'active', age: { $gte: 18 } },
  { page: 1, limit: 20 }
);
```

`D1Client` wraps the raw binding: `GenericDataService` calls `all`, `first`,
`run`, `generateId` and `getCurrentTimestamp`, none of which a D1 binding has.
Pass your own object instead if you want different id or timestamp generation.

Values are parameterised and **identifiers are allowlisted against the schema**,
not quoted. A column or sort direction the schema does not declare is rejected
rather than escaped. This matters because `GenericRouteHandler` will map URL
query parameters onto filter keys for you, which puts caller-controlled strings
in the column position.

Operators are `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte` and `$like`.

`findAll` takes `limit`, `offset`, `orderBy` and `where` — and **rejects any
other key**. Filter criteria go in `where`; passing `{ filters: … }` used to
return the whole table.

Importing `/schema` registers **no** models. Earlier versions pre-registered
five tables from one particular application — including a magic-link auth table
— at import time, so every consumer inherited them and a consumer's own `users`
table collided silently. If you were relying on that, opt in explicitly:

```js
import { registerLegacyModels } from '@tamyla/clodo-runtime/schema/legacy-models';
registerLegacyModels(schemaManager);
```

## Types

Every subpath ships declarations — 26 of 26. The binding helpers' are generated
from the JSDoc in the source, so they cannot drift from it; `types/runtime.d.ts`
is hand-written where JSDoc cannot be precise enough (the middleware lifecycle,
query operators, a generic `GenericDataService<T>`), and a test asserts that
every name it declares is really exported, because `tsc --noEmit` checks a
`.d.ts` against itself and not against the JavaScript.

Checked against a `strict` consumer project, these are the mistakes the types
reject rather than merely decorate:

| Mistake | |
| --- | --- |
| `new KVStorage()` with no binding | `TS2554` |
| `kv.put(...)` — no such method | `TS2339` |
| `kv.set('k', 1, { ttl: 60 })` — unknown option | `TS2353` |
| `kv.getMany('a')` — string, not array | `TS2345` |
| `new R2Storage(env.MY_KV)` — wrong binding | `TS2739` |
| `const n: number = db.generateId()` | `TS2322` |
| `vectors.query()` — missing the vector | `TS2554` |
| importing a name that does not exist | `TS2614` |

Cloudflare's ambient binding types (`KVNamespace`, `R2Bucket`, `D1Database`, …)
are an **optional peer dependency**. The runtime code needs none of it, so
JavaScript consumers can skip it; TypeScript consumers almost certainly have
`@cloudflare/workers-types` already.

One thing that will bite you, and it is not this package's doing:
`@cloudflare/workers-types` redeclares `Request`, `crypto`, `ReadableStream` and
about ninety other names that TypeScript's default DOM lib also declares. Unless
you turn the DOM lib off you get a wall of `TS6200: Definitions of the following
identifiers conflict` pointing at Cloudflare's `.d.ts`, which looks like a
problem here and is not:

```jsonc
{
  "compilerOptions": {
    "lib": ["ES2022"],              // not "DOM" — workers-types replaces it
    "types": ["@cloudflare/workers-types"],
    "moduleResolution": "bundler",
    "strict": true
  }
}
```

## Status

- 11 binding families, 68 modules, zero dependencies.
- 87 contract tests drive each family against mocks of the binding it wraps.
- Every entry point bundles for the Workers runtime, verified on each build.
  You can check that claim without trusting it — point esbuild at any subpath
  and see that it resolves nothing from Node:

  ```bash
  npx esbuild --bundle --format=esm --platform=browser \
    --conditions=worker,browser --external:cloudflare:* \
    --outfile=probe-bundle.js \
    node_modules/@tamyla/clodo-runtime/dist/runtime.js
  ```

  esbuild prints the bundle size and exits 0. A Node builtin anywhere in the
  graph would instead stop it with `Could not resolve "node:fs"`, naming the
  file and line that reached it, and exit 1.

- Writing the tests, and driving the packaged tarball from a consumer Worker,
  found eight defects. All are fixed, each verified by planting its failure.
  [CHANGELOG.md](./CHANGELOG.md) names every one and what it did.

Not done, stated plainly: the contract tests cover each family's meaningful
paths against mocks, not exhaustively, and nothing here has been run against
live Upstash, Vectorize or Workers AI endpoints — those tests assert on the
request that would be sent. There is no CI badge above because this package's
checks run in the parent repository's pipeline, which is not currently green
for unrelated reasons; the build gates described here run locally on every
`build:runtime` and block the publish.

## Relationship to @tamyla/clodo-framework

`@tamyla/clodo-framework` also contains service generators, a deployment
orchestrator and a CLI. Those are Node programs and stay there. **Do not import
that package in a Worker** — it cannot be bundled for one, in any published
version: its entry point reaches `child_process`, which has no polyfill on
Workers even with `nodejs_compat`. Every published version is deprecated for
that reason.

If you are migrating, the subpaths kept their names:

```diff
- import { KVStorage } from '@tamyla/clodo-framework/utilities/kv';
+ import { KVStorage } from '@tamyla/clodo-runtime/utilities/kv';
```

## License

MIT
