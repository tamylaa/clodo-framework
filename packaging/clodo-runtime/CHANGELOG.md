# Changelog

Dates are the publish date. This package follows semver; while it is `0.x`, a
minor bump may move the surface.

## 0.1.2

Documentation and package metadata only. No code changed, so the bundle,
the declarations and the 87 contract tests are byte-identical to 0.1.1.

- The README now shows the `wrangler.jsonc` binding declarations that make
  `env.MY_KV` and friends exist. Without them the quick-look snippet compiles
  and then reads `undefined`, which was the most likely first experience of
  this package and was nowhere addressed on the page.
- Added a method reference. The old page listed class names only, so there was
  no way to learn from it that `R2Storage` uploads with `upload()` and has no
  `put()`.
- Dropped "tree-shakeable" from the package description. It is true —
  `sideEffects: false` is declared and measuring it gives 5.2 kB against
  4.7 kB — but a 0.5 kB effect does not belong in the headline. The mechanism
  that actually keeps bundles small is the 26 per-binding subpaths, and the
  description now says that instead.
- `homepage` and `repository.directory` point at this package's own directory.
  They pointed at an organisation site that does not mention this package, and
  at the root of the deprecated framework's repository.
- The defect list below moved here out of the README, where it had grown into
  the longest section on the page.

## 0.1.1

Type declarations only; no runtime change.

- `utilities/vectorize/store.d.ts` referenced `AIClient` without the module
  importing the type, so `tsc` failed with `TS2304` for any consumer who had
  not set `skipLibCheck`. The JSDoc now imports it.
- Seven nested options documented as required were in fact defaulted by the
  code, so correct calls were rejected: `findAll({ where })` demanded `limit`,
  `offset` and `orderBy` as well, and `AnalyticsWriter.write({ blobs })`
  demanded `doubles` and `indexes`. JSDoc brackets make them optional.

  0.1.0's type check had only confirmed that eight *mistakes* were rejected. It
  never type-checked a correct call, which is how both of these shipped.

  `createBearerAuth`'s `options.token` and `createApiKeyAuth`'s `options.keys`
  stay required: the middleware does nothing without them.

## 0.1.0

First release. This code had been published for about a year inside
`@tamyla/clodo-framework`, where it could not be used: that package's entry
point reaches `child_process`, which has no polyfill on Workers even with
`nodejs_compat`, so it cannot be bundled for the runtime in any published
version. This package is that code extracted and gated — new packaging rather
than new code.

Writing 87 contract tests, and driving the packaged tarball from a consumer
Worker, found eight defects. All are fixed, and each fix was verified by
planting its failure and watching the test go red.

**Wrong on the documented path**

- `setMany` silently wrote a single key named `"0"` when handed an array.
- `chunkText` never terminated when `overlap >= chunkSize`, burning a Worker's
  CPU until the runtime killed the request.
- `GenericDataService` required a five-method client that nothing in the
  package implemented and nothing documented, so every D1 query threw. The
  adapter now ships as `D1Client`.
- Importing the schema module registered five tables belonging to one
  application into every consumer's registry.
- `UpstashRedis` interpolated command arguments into the REST URL path
  unencoded, so any value holding `/`, `?` or a space became extra arguments:
  caching an object containing a URL corrupted it and left the `EX <ttl>` in
  the wrong position.

**Silently wrong rather than loud, which is worse**

- `findAll()` dropped any option key it did not recognise, so
  `findAll({ filters: { tenantId } })` — a fair guess, since the sibling
  methods take criteria positionally — ran with no `WHERE` clause and returned
  every row. Unknown options are an error now.
- `VectorSearch` indexed element 0 of whatever its embedding source returned,
  so handing it `EmbeddingHelper`, the companion class in the same module,
  produced a scalar that Vectorize rejects. It accepts either source.
- `EventTracker` and `MetricsCollector` re-wrapped an `AnalyticsWriter`,
  constructing fine and then throwing at the first write — which for `error()`
  means throwing from inside a catch block.

The last two were found by driving the built tarball from a consumer Worker,
not by the test suite.

## 0.0.0-stage

Deprecated. A 343-byte placeholder with no code, published when the package
name was registered. Use 0.1.1 or later.
