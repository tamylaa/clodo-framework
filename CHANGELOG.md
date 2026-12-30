## [4.8.6](https://github.com/tamylaa/clodo-framework/compare/v4.8.5...v4.8.6) (2026-12-30)


### Bug Fixes

* **templates:** ship wrangler.toml with every template, and let validate end ([bdbb310](https://github.com/tamylaa/clodo-framework/commit/bdbb3103041f0737fd3c6f6cd68fdf3ce72b0392))

## [4.8.5](https://github.com/tamylaa/clodo-framework/compare/v4.8.4...v4.8.5) (2026-12-30)


### Bug Fixes

* **readme:** say which backup is the one other tools do not take ([742e4d2](https://github.com/tamylaa/clodo-framework/commit/742e4d2a2aa1c57c0c155bc85c88ea200243e86d))

## [4.8.4](https://github.com/tamylaa/clodo-framework/compare/v4.8.3...v4.8.4) (2026-12-29)


### Bug Fixes

* **npm:** keep the description inside npm's 255-character limit ([5741024](https://github.com/tamylaa/clodo-framework/commit/57410245ab60d748e184a73490b351f913b33d40))

## [4.8.3](https://github.com/tamylaa/clodo-framework/compare/v4.8.2...v4.8.3) (2026-12-29)


### Bug Fixes

* **npm:** describe the package in words people search for, drop dead release config ([7950c40](https://github.com/tamylaa/clodo-framework/commit/7950c40fe70e8dc3db1ba4de064de607e7601ae7))

## [4.8.2](https://github.com/tamylaa/clodo-framework/compare/v4.8.1...v4.8.2) (2026-12-29)


### Bug Fixes

* **database:** reject an invalid database name before the API call [R16] ([d82a323](https://github.com/tamylaa/clodo-framework/commit/d82a323fdfa203ec39ce58920e1be18ab9577a4c))

## [4.8.1](https://github.com/tamylaa/clodo-framework/compare/v4.8.0...v4.8.1) (2026-12-29)


### Bug Fixes

* **database:** make --dry-run genuinely touch nothing [R15] ([7555726](https://github.com/tamylaa/clodo-framework/commit/75557260d11136a1663a62f6a84ed9ef5d6184c5))

# [4.8.0](https://github.com/tamylaa/clodo-framework/compare/v4.7.4...v4.8.0) (2026-12-29)


### Features

* **database:** apply D1 migrations across a tenant fleet from the CLI [R8]-[R14] ([2fe7f8a](https://github.com/tamylaa/clodo-framework/commit/2fe7f8a0aff795d0adbfd34b6e081cb708525c1e))

## [4.7.4](https://github.com/tamylaa/clodo-framework/compare/v4.7.3...v4.7.4) (2026-12-24)


### Bug Fixes

* **runtime:** type-check the runtime package's declarations instead of counting them [R6][R7] ([5eebe57](https://github.com/tamylaa/clodo-framework/commit/5eebe57e4350ed1f579ee5f33f8a3ee685970a91))

## [4.7.3](https://github.com/tamylaa/clodo-framework/compare/v4.7.2...v4.7.3) (2026-12-24)


### Bug Fixes

* **generators:** match the generated package.json to the generated code, and unify the service-type lists [R4][R5] ([e62bb79](https://github.com/tamylaa/clodo-framework/commit/e62bb7905e0e4aed24553c230b989c76837e3f62))

## [4.7.2](https://github.com/tamylaa/clodo-framework/compare/v4.7.1...v4.7.2) (2026-12-24)


### Bug Fixes

* **dist:** make the pre-publish gates check what they claim ([4d1a0b0](https://github.com/tamylaa/clodo-framework/commit/4d1a0b07660e5d9cfb3ca9f6a5e40754812f249e))
* **generators:** give generated services working routes, and stop suites mocking their own subject [E10][E11][E12] ([b5b3fbe](https://github.com/tamylaa/clodo-framework/commit/b5b3fbe6913f595cceaadb74070f03a27aab35dd))

## [4.7.1](https://github.com/tamylaa/clodo-framework/compare/v4.7.0...v4.7.1) (2026-12-24)


### Bug Fixes

* **runtime:** export the names every generated service imports ([5a88a2f](https://github.com/tamylaa/clodo-framework/commit/5a88a2f3f370b562d6e75f98f3dbbb5bd3f59a49))

# [4.7.0](https://github.com/tamylaa/clodo-framework/compare/v4.6.3...v4.7.0) (2026-12-23)


### Bug Fixes

* **ci:** drop the undeclared node-fetch dependency, and verify generated writes by content ([6cf786e](https://github.com/tamylaa/clodo-framework/commit/6cf786e12f4b3445560d474c349eb5660203cf33)), closes [#12](https://github.com/tamylaa/clodo-framework/issues/12) [#12](https://github.com/tamylaa/clodo-framework/issues/12)
* **d1:** supply the client GenericDataService needs, and stop registering ([8c59b55](https://github.com/tamylaa/clodo-framework/commit/8c59b55b06953d29f64afae09c5f4de5c2170374))
* **deployment:** wire real implementations and guard remaining stubs [B1,B2,B4,B8] ([0d10c9f](https://github.com/tamylaa/clodo-framework/commit/0d10c9fc6d3fe6743771a14df7fb467ebf1e8e7f))
* make the Worker entry points bundle, and stop doing work on import [C15,F10] ([4d72314](https://github.com/tamylaa/clodo-framework/commit/4d72314c08f714decef15e9f7178b9ba5018625a))
* **orchestration:** make the cross-domain path call interfaces that exist [B6] ([c6937c9](https://github.com/tamylaa/clodo-framework/commit/c6937c9a484243dbd38633305da1593a10ec6a00))
* **release:** break the version-sync deadlock that blocked every publish ([c4a9f93](https://github.com/tamylaa/clodo-framework/commit/c4a9f93cc46d9fa41a43b2e6c3242af6be2446f5))
* **release:** regenerate version.js to 4.7.0 to repair main's drift ([a06094f](https://github.com/tamylaa/clodo-framework/commit/a06094f9b7ea4b047079585b0e1b0ab2abc45d03))
* **security:** allowlist SQL identifiers in the generic CRUD layer ([ee678af](https://github.com/tamylaa/clodo-framework/commit/ee678afabc1d2a09710f1d8551e6ba2c23eae5ad))
* **services:** refuse unknown findAll options, and accept a writer where a binding is expected ([de61e8a](https://github.com/tamylaa/clodo-framework/commit/de61e8adb900584f06cc420b0c49f6de07803e4b))
* sync FRAMEWORK_VERSION with package.json (4.6.3) ([f9f11df](https://github.com/tamylaa/clodo-framework/commit/f9f11dfc0468a654c28b78723684c2f35541c19e))
* **test:** make the version assertions survive a minor release ([ee028cf](https://github.com/tamylaa/clodo-framework/commit/ee028cf58cd4c26e978cf67118c88b93fa7056f9))
* **test:** restore the fs/promises functions the db-orchestrator test replaces ([c984404](https://github.com/tamylaa/clodo-framework/commit/c984404867c195e1734e4403cc1de50b1b74a2f4))
* **types:** make defaulted options optional in the generated declarations [0.1.1] ([00ff707](https://github.com/tamylaa/clodo-framework/commit/00ff7074ae22dcb5e5faa23895cdef5f77f034fe))
* **utilities:** repair three more defects in the bindings layer, and cover the rest of it ([ca2cddd](https://github.com/tamylaa/clodo-framework/commit/ca2cdddccb65c5a1fdec81929c6d7c630d79f6db))
* **utilities:** repair two defects in the bindings layer, and cover it ([0bbe027](https://github.com/tamylaa/clodo-framework/commit/0bbe027c7ac2c77825cd3910ab1c02c92dc515c2))
* **version:** derive the generated output's version from package.json [W1] ([0ad5fa2](https://github.com/tamylaa/clodo-framework/commit/0ad5fa2919d5746be43f17109936f78d642e0fb6))
* **version:** fail closed when the minimum version cannot be parsed ([0236902](https://github.com/tamylaa/clodo-framework/commit/0236902f8d4e8e8015d357fceab524f0517f39fc))


### Features

* **reliability:** add ReliabilityPolicy and RetryPolicy; fix latency and timer leaks [D1,D2,D9,F1,F3,F4] ([c992d6c](https://github.com/tamylaa/clodo-framework/commit/c992d6c8700b8d2afcbd6335cd0252caf1a6a2d4))

# [4.7.0](https://github.com/tamylaa/clodo-framework/compare/v4.6.3...v4.7.0) (2026-12-23)


### Bug Fixes

* **ci:** drop the undeclared node-fetch dependency, and verify generated writes by content ([6cf786e](https://github.com/tamylaa/clodo-framework/commit/6cf786e12f4b3445560d474c349eb5660203cf33)), closes [#12](https://github.com/tamylaa/clodo-framework/issues/12) [#12](https://github.com/tamylaa/clodo-framework/issues/12)
* **d1:** supply the client GenericDataService needs, and stop registering ([8c59b55](https://github.com/tamylaa/clodo-framework/commit/8c59b55b06953d29f64afae09c5f4de5c2170374))
* **deployment:** wire real implementations and guard remaining stubs [B1,B2,B4,B8] ([0d10c9f](https://github.com/tamylaa/clodo-framework/commit/0d10c9fc6d3fe6743771a14df7fb467ebf1e8e7f))
* make the Worker entry points bundle, and stop doing work on import [C15,F10] ([4d72314](https://github.com/tamylaa/clodo-framework/commit/4d72314c08f714decef15e9f7178b9ba5018625a))
* **orchestration:** make the cross-domain path call interfaces that exist [B6] ([c6937c9](https://github.com/tamylaa/clodo-framework/commit/c6937c9a484243dbd38633305da1593a10ec6a00))
* **security:** allowlist SQL identifiers in the generic CRUD layer ([ee678af](https://github.com/tamylaa/clodo-framework/commit/ee678afabc1d2a09710f1d8551e6ba2c23eae5ad))
* **services:** refuse unknown findAll options, and accept a writer where a binding is expected ([de61e8a](https://github.com/tamylaa/clodo-framework/commit/de61e8adb900584f06cc420b0c49f6de07803e4b))
* sync FRAMEWORK_VERSION with package.json (4.6.3) ([f9f11df](https://github.com/tamylaa/clodo-framework/commit/f9f11dfc0468a654c28b78723684c2f35541c19e))
* **test:** restore the fs/promises functions the db-orchestrator test replaces ([c984404](https://github.com/tamylaa/clodo-framework/commit/c984404867c195e1734e4403cc1de50b1b74a2f4))
* **types:** make defaulted options optional in the generated declarations [0.1.1] ([00ff707](https://github.com/tamylaa/clodo-framework/commit/00ff7074ae22dcb5e5faa23895cdef5f77f034fe))
* **utilities:** repair three more defects in the bindings layer, and cover the rest of it ([ca2cddd](https://github.com/tamylaa/clodo-framework/commit/ca2cdddccb65c5a1fdec81929c6d7c630d79f6db))
* **utilities:** repair two defects in the bindings layer, and cover it ([0bbe027](https://github.com/tamylaa/clodo-framework/commit/0bbe027c7ac2c77825cd3910ab1c02c92dc515c2))
* **version:** derive the generated output's version from package.json [W1] ([0ad5fa2](https://github.com/tamylaa/clodo-framework/commit/0ad5fa2919d5746be43f17109936f78d642e0fb6))
* **version:** fail closed when the minimum version cannot be parsed ([0236902](https://github.com/tamylaa/clodo-framework/commit/0236902f8d4e8e8015d357fceab524f0517f39fc))


### Features

* **reliability:** add ReliabilityPolicy and RetryPolicy; fix latency and timer leaks [D1,D2,D9,F1,F3,F4] ([c992d6c](https://github.com/tamylaa/clodo-framework/commit/c992d6c8700b8d2afcbd6335cd0252caf1a6a2d4))

## [4.6.3](https://github.com/tamylaa/clodo-framework/compare/v4.6.2...v4.6.3) (2026-02-18)


### Bug Fixes

* **cli:** ensure doctor loads ValidationHandler at runtime and sync FRAMEWORK_VERSION ([3d86378](https://github.com/tamylaa/clodo-framework/commit/3d8637807c6fb618a4441f8d36bfef87c887a93a))
* **cli:** lazy-load ValidationHandler in doctor command action ([99994ed](https://github.com/tamylaa/clodo-framework/commit/99994ed270babc49424aa3b37fc94943d4247ab3))
* **cli:** runtime-load src-only handlers (ValidationHandler, ConfigSchemaValidator, SecretsManager) so commands register from both src and dist ([50c0120](https://github.com/tamylaa/clodo-framework/commit/50c012081f5582411de739f1053a568c01cf83fd))

## [4.6.2](https://github.com/tamylaa/clodo-framework/compare/v4.6.1...v4.6.2) (2026-02-18)


### Bug Fixes

* **cli:** make Doctor command load ValidationHandler at runtime (works from src & dist); test: add regression test for doctor in dist CLI ([fd7437d](https://github.com/tamylaa/clodo-framework/commit/fd7437d1a3df227ff8a35089d90f2ef82d99714a))

## [4.6.1](https://github.com/tamylaa/clodo-framework/compare/v4.6.0...v4.6.1) (2026-02-18)


### Bug Fixes

* **security:** export SecretsManager from main index ([2884b9d](https://github.com/tamylaa/clodo-framework/commit/2884b9d880f75cc924803d6070e3603bf46929d9))

# [4.6.0](https://github.com/tamylaa/clodo-framework/compare/v4.5.1...v4.6.0) (2026-02-18)


### Bug Fixes

* **config:** add Zod schema validation for CLI config files ([3c25c88](https://github.com/tamylaa/clodo-framework/commit/3c25c88626fa5e4bc48c874a25ff89b8f75fb236))
* **secrets:** integrate secret scanning CLI with existing SecretGenerator infrastructure ([f72f70f](https://github.com/tamylaa/clodo-framework/commit/f72f70f8fd3a0dd8da552c15e8b34bc459584870))


### Features

* **doctor:** implement clodo doctor command with token scope validation, secrets baseline scanning, and comprehensive test stabilization ([9b1fe00](https://github.com/tamylaa/clodo-framework/commit/9b1fe00f77bd7167cb8c836637caae68b9e8cd1c))

## [4.5.1](https://github.com/tamylaa/clodo-framework/compare/v4.5.0...v4.5.1) (2026-02-11)


### Bug Fixes

* resolve e2e test failures for validate and deploy commands ([97fd564](https://github.com/tamylaa/clodo-framework/commit/97fd5648211d13f46004b9e69c9b6face546d86d))

### Features (post-4.5.1)

* **doctor**: add `clodo-service doctor` preflight command — automated environment, dependency, and connectivity checks before deployment. Integrates with deploy via `--skip-doctor` / `--doctor-strict` flags. ([f72f70f](https://github.com/tamylaa/clodo-framework/commit/f72f70f))

* **secrets**: add `clodo-service secrets` command — source code secret scanning with 15+ built-in patterns (AWS, Stripe, GitHub, JWT, etc.), baseline management (`baseline show`/`baseline update`), and `SecretsManager` programmatic API. 42 unit + 19 E2E tests. ([f72f70f](https://github.com/tamylaa/clodo-framework/commit/f72f70f))

* **config**: add `clodo-service config-schema` command — Zod-powered schema validation for all CLI config files (create, deploy, validate, update). Includes `show`, `validate`, `types` subcommands, semantic warnings (env var placeholders, duplicate features, production without security). `ConfigSchemaValidator` programmatic API. 77 unit + 21 E2E tests. ([3c25c88](https://github.com/tamylaa/clodo-framework/commit/3c25c88))

# [4.5.0](https://github.com/tamylaa/clodo-framework/compare/v4.4.1...v4.5.0) (2026-02-11)


### Features

* complete framework transformation - migrate generators to framework imports, add clodo add CLI, lazy-load managers, fix tests ([df09228](https://github.com/tamylaa/clodo-framework/commit/df09228f256640143144f1cf4ec9a73905c9da88))
