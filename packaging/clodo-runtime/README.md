# @tamyla/clodo-runtime

Ergonomic helpers for Cloudflare Workers bindings: KV, R2, D1, Vectorize,
Queues, Workers AI, Durable Objects, Analytics Engine, Email and service
bindings.

**Zero dependencies. Tree-shakeable. Bundles for the Workers runtime** — every
one of its 26 entry points is checked against the Workers import graph on each
build, so nothing here can reach a Node builtin.

```bash
npm install @tamyla/clodo-runtime
```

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

## What's covered

| Binding | Import | Main exports |
| --- | --- | --- |
| KV | `/utilities/kv` | `KVStorage`, `KVCache`, `KVWithMetadata` |
| R2 | `/utilities/storage` | `R2Storage`, `handleFileUpload`, `serveFile` |
| D1 | `/services`, `/schema` | `GenericDataService`, `SchemaManager` |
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

## D1, and SQL identifiers

`GenericDataService` gives you CRUD over a D1 table from a schema definition,
with filtering, sorting and pagination:

Declare your table once, then query it:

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
reject rather than merely decorate. Note what that check does **not** prove:
0.1.0 rejected these eight and also rejected `findAll({ where })` and
`write({ blobs })`, because seven option properties the code defaults were
documented as required. Testing that wrong code fails is only half the job;
0.1.1 tests that right code compiles.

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

Honest version: the code here has been published for a year inside
`@tamyla/clodo-framework`, where it could not be used, because that package's
entry point pulls in `child_process` and cannot be bundled for Workers at all.
This package is that code extracted and gated — new packaging, not new code.

- 11 binding families, 68 modules, zero dependencies.
- Every entry point bundles for `--platform=browser --conditions=worker`,
  verified on each build.
- 87 contract tests drive each family against mocks of the binding it wraps.
  Writing them, and driving the packaged tarball from a consumer Worker, found
  eight defects. All are fixed; each fix was verified by planting its failure.

  Wrong on the documented path:

  - `setMany` silently wrote a single key named `"0"` when handed an array.
  - `chunkText` never terminated when `overlap >= chunkSize`, burning a
    Worker's CPU until the runtime killed the request.
  - `GenericDataService` required a five-method client that nothing in the
    package implemented and nothing documented, so every D1 query threw.
  - importing the schema module registered five tables from one application
    into every consumer's registry.
  - `UpstashRedis` interpolated command arguments into the REST URL path
    unencoded, so any value holding `/`, `?` or a space became extra
    arguments: caching an object containing a URL corrupted it and left the
    `EX <ttl>` in the wrong position.

  Silently wrong rather than loud, which is worse:

  - `findAll()` dropped any option key it did not recognise, so
    `findAll({ filters: { tenantId } })` — a fair guess, since the sibling
    methods take criteria positionally — ran with no `WHERE` clause and
    returned every row. It is an error now.
  - `VectorSearch` indexed element 0 of whatever its embedding source
    returned, so handing it `EmbeddingHelper` (the companion class in the
    same module) produced a scalar that Vectorize rejects. It accepts either.
  - `EventTracker` and `MetricsCollector` re-wrapped an `AnalyticsWriter`,
    constructing fine and then throwing at the first write — which for
    `error()` means throwing from inside a catch block.

- Versioned `0.x` because this packaging is new and the surface may still move.
  The code is older than the version number suggests; the shape is not.

Things that are not done, stated plainly: the contract tests cover each
family's meaningful paths against mocks, not exhaustively, and nothing here has
been run against live Upstash, Vectorize or Workers AI endpoints — the AI and
Upstash tests assert on the request that would be sent.

## Relationship to @tamyla/clodo-framework

`@tamyla/clodo-framework` also contains service generators, a deployment
orchestrator and a CLI. Those are Node programs and stay there. **Do not import
that package in a Worker** — it cannot be bundled for one, in any published
version. If you are migrating, the subpaths kept their names:

```diff
- import { KVStorage } from '@tamyla/clodo-framework/utilities/kv';
+ import { KVStorage } from '@tamyla/clodo-runtime/utilities/kv';
```

## License

MIT
