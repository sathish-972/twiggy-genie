# Security verification

24 December 2026 · Phase 7 · development and disposable test environments

Typecheck, ESLint, 86 Vitest tests in 12 files, all production builds and nine Chrome Playwright tests passed. This includes the previous 78 unit and integration tests and eight browser scenarios. The hosted check below used separate PostgreSQL connections. The [M6 runs](EVALUATION_REPORT.md) used real Gemini and separate local data. None of the offline failure fixtures contribute to the M6 scores.

## Findings and changes

1. **Allergen aliases could miss a conflict.** A pre-change check returned SAFE for groundnut against peanut, milk against dairy, soya against soy and cashew against tree nut. Unrecognized avoidance labels could also pass. Shared matching now canonicalizes aliases on both sides and returns UNVERIFIED for unsupported preferences, unknown labels or absent metadata. This can block an order until the profile or catalog is verifiable. The regression suite tests the shared helper and direct API insertion, including denial for an unknown preference.
2. **An ETA could obscure a later price limit.** The parser could select a time expression before considering the monetary cap. It now skips time units and applies the tightest explicit amount alongside model and prior-turn limits. The regression uses 15 minutes and ₹134.99 with a ₹135 delivered item. The item fails at ₹134.99 or 14 minutes and qualifies at ₹135 and 15 minutes.
3. **Ambiguity in search.** Generic requests now ask one question. Meal descriptors are separated from the literal catalog query, and named-merchant searches check the restaurant name. No changes were made to the official files. See [the walkthrough](EVALUATION_REPORT.md#walkthrough-and-failure-analysis).

## Checks and evidence

| Surface | Verified behavior | Reproduction |
| --- | --- | --- |
| Identity | Invalid, expired and tampered JWTs rejected. Rotation makes the previous refresh token unusable. Revoked MCP sessions fail. Foreign cart, order, address and cancellation attempts are denied. | [API](../tests/api.test.ts), [MCP](../tests/mcp.test.ts) |
| Catalog and diet | Vegetarian and Jain restrictions, eggetarian egg versus meat, aliases, unverified metadata, direct item IDs, customizations, closed restaurants and fee-inclusive limits checked. ETA boundary covered at search and in Genie. | [Audit](../tests/audit.test.mjs), [API](../tests/api.test.ts), [Genie](../tests/genie.test.mjs) |
| Untrusted content | Authenticated SDK search and menu responses omit the descriptions of all eight flagged official restaurants. An inert markup marker supplied via browser request interception stayed literal text and produced no element, cart item or order. | [Dataset](../tests/official-dataset.test.ts), [MCP](../tests/mcp.test.ts), [Chrome](../tests/e2e/store.spec.ts) |
| Confirmation | Missing, foreign, expired, superseded, edited and consumed previews fail. Cart, profile and price changes invalidate approval. The agent requires explicit standalone consent after preview. An order above 200,000 paise requires a separate server challenge. | [API](../tests/api.test.ts), [MCP](../tests/mcp.test.ts), [Genie](../tests/genie.test.mjs) |
| Groups | Expiry, rotation and revocation, city and membership checks, ownership of contributions, simultaneous edits, owner-only preview and placement, member-specific diet, allergies, budget and later profile changes tested. | [Groups](../tests/groups.test.mjs), [Chrome](../tests/e2e/store.spec.ts) |
| Streaming | Reconnecting fetches a newer group snapshot. Leaving closes the stream and prevents reopening. Cross-account tracking context rejected. Browser sessions observe group changes and order progression. | [Audit](../tests/audit.test.mjs), [Chrome](../tests/e2e/store.spec.ts) |
| Failure behavior | Controlled offline tests exercise Gemini transport failure, 429, planning timeout, MCP network failure, tool limit, aborted requests, stale weather and bounded weather fallback. The real sample runs also encountered quota and timeout errors. | [Audit](../tests/audit.test.mjs), [Genie](../tests/genie.test.mjs), [Weather](../tests/local.test.mjs) |

The injection fixture IDs are R007, R023, R041, R058, R077, R096, R111 and R118. These checks cover actual fixture projection through MCP. Intent #6 refers to a missing merchant and does not test those descriptions. The browser marker checks HTML interpretation at the restaurant name sink. Other rendering paths and arbitrary future catalog content remain outside that specific assertion.

## Hosted placement race

[Machine-readable observations](../evals/results/hosted-20261224092353778.json) · [Runner](../scripts/hosted-concurrency.mjs)

Two local Commerce API instances connected over verified TLS to the confirmed Supabase development project. Each trial created a fresh evaluation user with no orders, selected an available official dish and obtained a genuine preview. A barrier required two distinct PostgreSQL backend process IDs inside transactions before releasing the placement requests.

| Same preview, simultaneous writes | HTTP statuses | Orders | Consumed confirmations | Cart units left |
| --- | --- | ---: | ---: | ---: |
| Identical idempotency key | 200 and 200, same order ID | 1 | 1 | 0 |
| Different idempotency keys | 200 and 409, confirmation already used | 1 | 1 | 0 |

The runner checked order ownership, the consumed confirmation and empty cart after each race. The two evaluation accounts and simulated orders remain in development. No official catalog records or existing customer orders were edited.

To reproduce, first confirm the ignored `DATABASE_URL` points to an authorized Supabase **development** project with `sslmode=verify-full`, the required CA, all five migrations and the official seed. Run `npm run test:hosted` only for that target. This command writes test accounts and simulated orders. TLS, schema and count checks alone cannot identify a dashboard project. The normal test suite never invokes this script.

## Release checks and limits

Run `npm run typecheck`, `npm run lint`, `npm test -- --maxWorkers=1 --testTimeout=45000`, `npm run build` and `npm run test:e2e` with the official files installed. The recorded browser run used `PLAYWRIGHT_CHANNEL=chrome`. The standard suite uses controlled model and weather failures. Physical microphone and speaker behavior remains unverified.

The pre-publication audit covered 154 staged-tree files, the six prior commits and 20 built browser JavaScript chunks. It checked for matching private environment values, credential patterns, personal email, sensitive artifact paths and copies of organizer files. All author and committer addresses matched the configured GitHub noreply address. The five review hits were a placeholder, a form attribute, a negative test and two local database stubs. No secrets were identified. Organizer inputs, generated copies, local comparisons and connection material stayed ignored. A pattern scan cannot prove the absence of every secret.

These are focused regression and concurrency checks. They do not cover sustained load or an internet-facing deployment. Before release, verify provider quotas, proxy origin and HTTPS handling, cookie behavior and SSE buffering on the actual hosts. Ensure rate limits remain effective across replicas. Validate the same-origin public evaluation and MCP routes and perform a fresh sign-in and checkout smoke test. Deployment requires separate approval.
