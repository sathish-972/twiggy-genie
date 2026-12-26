# AI Usage Log — Twiggy Genie

This file transparently documents how AI tools were used during development, what was verified by humans/automated checks, and what remains pending.

## Guidelines
- Record tool/assistant, phase, tasks assisted, and how outputs were verified.
- Never claim tests, builds, or evals passed unless the actual command output was observed.

---

## Entry 001 — Phase 0: Repository Initialization
- **Date:** 2026-12-21
- **Assistant:** Antigravity (Gemini)
- **Scope:**
  - Inspected local toolchain (`node`, `npm`, `git`).
  - Checked npm registry package versions and peer dependency compatibility prior to scaffolding.
  - Designed npm workspaces monorepo layout (`apps/web`, `apps/api`, `apps/mcp`, `packages/shared`, `database/*`, `data`, `evals/results`, `tests`, `docs`, `.agent/rules`).
  - Created root documentation (`README.md`, `ARCHITECTURE.md`, `AI_USAGE.md`, `PROBLEM_STATEMENT.md`, `AGENTS.md`), configuration (`.env.example`, `.gitignore`, `package.json`, `tsconfig.base.json`), and `docs/IMPLEMENTATION_PLAN.md`.
  - Installed initial dependencies and created minimal compile/test stubs.
- **Verification (Actual Executed Results):**
  - `npm install`: exited `0` — added 678 packages, audited 689 packages, `0 vulnerabilities` (3 `npm warn ERESOLVE overriding peer dependency` warnings observed; no install errors).
  - `npm run typecheck`: exited `0` (`@twiggy-genie/shared`, `@twiggy-genie/api`, `@twiggy-genie/mcp`, `@twiggy-genie/web`).
  - `npm run lint`: exited `0` (`eslint .`).
  - `npm run test`: exited `0` (`vitest run` — 3 test files passed, 6/6 tests passed in 1.22s).
  - `npm run build`: exited `0` (`shared`, `api`, `mcp`, and `web` Next.js 16.5.3 Turbopack production build).
  - `git init -b main`: initialized local repository (no commits made, nothing pushed).
  - `playwright`: `@playwright/test` installed; Chromium browser binaries not yet downloaded/run (scheduled for Phase 7).
- **Human Review Required:** Review `docs/IMPLEMENTATION_PLAN.md`, supply Supabase credentials locally when entering Phase 2, and approve Phase 1 before application feature code begins.

---

## Entry 002 — Phase 1: Shared Domain Contracts, Synthetic Fixtures & Import Pipeline
- **Date:** 2026-12-21
- **Assistant:** Antigravity (Gemini)
- **Scope:**
  - Checked `PROBLEM_STATEMENT.md` and `data/` (noted `PROBLEM_STATEMENT.md` still holds the Phase 0 placeholder text and official dataset download link is unavailable — logged as an external dependency).
  - Created modular, zero-Node-dep shared domain contracts in `packages/shared/src/` (`constants.ts`, `domain.ts`, `money.ts`, `security.ts`, `importer.ts`, `index.ts`) supporting all 4 diet types (`veg`, `vegan`, `egg`, `non_veg`), Jain compatibility, flexible allergens, 5 spice levels, geo locations, integer-paise pricing, coupons, cart/checkout/order state machine, explicit confirmation & expected-total price-drift protection, and untrusted-data framing/screening.
  - Created clearly labeled synthetic fixtures in `data/synthetic/` (`restaurants.json`, `menu-items.json`, `coupons.json`, `sample-menu.csv`) including isolated malicious prompt-injection/XSS fixtures (`isSecurityTestFixture: true`).
  - Reserved `data/official/` separately and added the flexible JSON/CSV CLI importer (`scripts/import-dataset.ts` + `npm run import:dataset`) that preserves unknown extra fields in `metadata` and refuses to mix `synthetic_dev` and `official` directories.
  - Documented the external dependency and import instructions in `docs/DATA_IMPORT.md`, `data/README.md`, `data/official/README.md`, and `docs/IMPLEMENTATION_PLAN.md`.
- **Verification (Actual Executed Results):**
  - Caught and fixed two bugs during validation: `continue` statements inside `forEach` callbacks and camelCase-to-snake_case normalization in `normalizeKey` (`packages/shared/src/importer.ts`).
  - `npm run typecheck`: exited `0` (`@twiggy-genie/shared`, `@twiggy-genie/api`, `@twiggy-genie/mcp`, `@twiggy-genie/web`).
  - `npm run lint`: exited `0` (`eslint .`).
  - `npm run test`: exited `0` (`vitest run` — 4 test files passed, 16/16 tests passed in 994ms).
  - `npm run build`: exited `0` (`shared`, `api`, `mcp`, and `web` Next.js 16.5.3 Turbopack).
  - `npm run import:dataset` (synthetic JSON `--strict`): exited `0` (`restaurants=6`, `menuItems=21`, `coupons=3`, `rejected=0`, `dietCounts={"veg":6,"vegan":6,"egg":4,"non_veg":5}`, `jainCompatible=8`, `securityFlagged=3`).
  - `npm run import:dataset` (mixing guard test `synthetic_dev` -> `data/official/...`): exited `1` as expected (`Refusing to write synthetic_dev data into an official data directory.`).
  - **Note:** All dataset/fixture results above are strictly **synthetic dev** results, NOT official competition results.

---

## Entry 003 — Phase 1 Contract Corrections & Phase 2 Database/Seed (Offline)
- **Date:** 2026-12-21
- **Assistant:** Antigravity (Gemini)
- **Scope:**
  - **Phase 1 Corrections:** Enforced exact public evaluation diet values (`veg`, `jain`, `eggetarian`, `nonveg`) distinct from internal dish classifications (`veg`, `vegan`, `egg`, `non_veg` + `isJainCompatible`) with explicit mapping helpers; replaced `confirmedByUser`-only checkout with server-generated `confirmationId` contract supporting expiry, single-use, ownership, `cartVersion` binding, price binding, cart-change invalidation, and extra confirmation strictly above ₹2,000 (`200,000` paise); preserved `POST /api/eval/token`, `/mcp`, and all 8 required MCP tool names; upgraded allergens to tri-state (`verified` + `string[]` vs `unknown` + `null`) with `unrecognizedAllergens` preservation; added regression tests and re-ran all Phase 1 checks.
  - **Phase 2 (Offline):** Authored idempotent Supabase PostgreSQL migrations (`0001_initial_schema.sql`, `0002_indexes_and_rls.sql`, `0003_transaction_boundaries.sql`), deterministic seed generator (`database/seed/generate-seed.ts`), generated `0001_synthetic_dev_seed.sql`, safe deferred runners (`run-migrations.ts`, `run-seed.ts`), `docs/DATABASE.md`, and `tests/database.test.ts`.
  - **Deferred:** Live PostgreSQL migration/seeding deferred until `DATABASE_URL` is configured locally.
- **Verification (Actual Executed Results):**
  - **Phase 1 corrections rerun:** `typecheck=0`, `lint=0`, `test=0` (4 files, 23/23 tests), `build=0`, `import:dataset` (`restaurants=6`, `menuItems=23`, `coupons=3`, `rejected=0`, `dietCounts={"veg":7,"vegan":7,"egg":4,"non_veg":5}`, `jainCompatible=9`, `securityFlagged=3`).
  - **Phase 2 offline validation:**
    - `npm run db:generate-seed`: exited `0` (wrote `database/seed/0001_synthetic_dev_seed.sql`: 6 restaurants, 23 menu items, 3 coupons).
    - `npm run typecheck`: exited `0` (`shared`, `api`, `mcp`, `web`).
    - `npm run lint`: exited `0` (`eslint .`).
    - `npm run test`: exited `0` (`vitest run` — 5 test files passed, **28/28 tests passed** in 1.36s; includes deterministic byte-identical seed check, migration constraint checks, RLS checks, and missing-`DATABASE_URL` defer check).
    - `npm run build`: exited `0` (`shared`, `api`, `mcp`, `web` Next.js 16.5.3 Turbopack).
    - `npm run db:migrate`: exited `1` cleanly as expected when `DATABASE_URL` is unset (`[db:migrate] Deferred: DATABASE_URL is not set...`).
  - **Not yet run (deferred):** Live PostgreSQL migration execution and live DB constraint/trigger integration tests await local `DATABASE_URL`.
  - **Data provenance notice:** All fixtures and seed outputs above are strictly **synthetic dev data**, NOT official competition data.

---

## Entry 004 — Official v1 reconciliation and Phase 3 audit

**21 December 2026 · OpenAI Codex**

- Inspected the existing workspaces, rules, docs, migrations and six official files. Git had no commits or remotes and the project was untracked on `main`. Flagged the placeholder and updated the problem statement, architecture, README and implementation plan from the participant's supplied competition brief.
- Reproduced the starting state. Typecheck passed. Vitest passed 24/28 tests. Four stale assertions expected unsupported eval fields, a checkout flag, client-controlled high-value approval or a CONFIRMED state. Updated them to exercise the official profile, strict rejection of client flags, server-verified approval, profile version binding and ACCEPTED. No approval guard was relaxed.
- The original importer rejected 3,000 dishes and identified three suspicious descriptions. Added v1 row and intent validation, exact token request and response schemas, profile mapping, allergen alias matching, CSV/JSON reconciliation, restaurant aggregates and diagnostic rules for two more injection patterns. Kept original IDs, text, numeric spice levels and hours. See [the field audit](docs/DATA_IMPORT.md).
- Imported the official data and generated the official seed. Added a source check and table locks to both seed transactions. Verified the synthetic SQL otherwise matches its previous SHA-256 and the raw official files, synthetic inputs and normalized synthetic files were unchanged. Added regression tests and included tools and shared tests in typechecking.

**Observed verification**

- `npm run import:official` and a separate strict CSV import succeeded. The normalized catalog and reports matched after excluding import timestamps. Both had 120 restaurants, 3,000 dishes, zero coupons, zero rejections, 768 Jain-friendly dishes, eight flagged descriptions and 40 validated intent profiles. Three wrong-source CLI invocations were rejected.
- `npm run db:generate-seed -- official` produced identical SQL twice. SHA-256 was `f222b725da303cae936d07c84592c05e9d5ef6c32f736eca3ab46c34368e6f4d`. The synthetic command generated a separate 6-restaurant, 23-dish, 3-coupon seed.
- A disposable local PGlite 0.6.4 instance with pgcrypto and pg_trgm executed all three SQL migrations twice and loaded the official seed twice. All source fields matched SQL reads after converting rupees to paise. Both attempts to mix sources failed and rolled back. The temporary package was removed without adding a project dependency.
- `npm run typecheck`, `npm run lint`, `npm run test` and `npm run build` each exited 0. Vitest passed 35/35 tests across six files. All four workspaces built.
- Temporary loopback HTTP probes returned 200 for both health routes, 404 for `POST /api/eval/token`, `POST /api/v1/auth/login` and `GET /api/v1/restaurants`, and 501 for `POST /mcp`. The [Phase 3 checklist](docs/IMPLEMENTATION_PLAN.md#phase-3--backend-api-appsapi-port-4000) tracks the missing handlers and tests.
- Hosted Supabase was not accessed. `DATABASE_URL` was unset. No Phase 3 service code, Playwright execution, M6 runs, competition scores, commits, pushes or deployment were part of this audit.

---

## Entry 005 — First local commit preparation

**21 December 2026 · OpenAI Codex**

- Reviewed 81 untracked files with local filename, content, credential and entropy checks. Checked ignored directories for environment and key files. Reviewed the flagged placeholders, test identifiers, checksums and dependency records. No real credential was identified. The only environment file was the template.
- Reviewed the [Round 2 rules](https://acciojob.com/aiopen/rules), the organizer README, the participant brief and [AccioJob terms](https://acciojob.com/terms-and-conditions). Public redistribution permission for the dataset was unclear. Excluded the originals, direct download URL, generated catalogs, import reports and seed SQL. Kept the importer, schemas, migrations, seed generator and synthetic fixtures. Expanded ignore rules for local credentials, authentication state and generated files.
- Checked the Git index for excluded paths and duplicate copies of all 12 local data and SQL artifacts. Verified that the public workflow does not depend on generated files. Seed tests compare generated SQL to the previously verified SHA-256 digests.
- With the local dataset, typecheck, lint and build passed, all 35 Vitest tests passed and `npm run test:official` regenerated the official outputs and passed its seven checks. An export of the staged files using the existing installed dependencies passed typecheck and 28 tests, with seven organizer-data tests explicitly skipped. No production or hosted services were used.

---

## Entry 006 — Supabase development database and Phase 3

**23 December 2026 · OpenAI Codex**

- Moved a locally configured database value from the unstaged template into the ignored root environment file. Restored the committed template. Configured certificate verification with the Supabase root CA and generated independent local API signing and refresh secrets. No credential values were printed. Checked all 79 Git-visible files against local connection and authentication values. No matches were found.
- The owner confirmed that the configured URL belonged to the intended development project. A read-only preflight found an empty public schema on PostgreSQL 17. Reviewed the migration and seed runners. Added migration 0004 for RLS on catalog and ledger tables, browser grant removal and invoker security on the active-confirmations view. Made the migration batch atomic, suppressed raw connection errors and required an explicit seed target.
- Ran `npm run db:migrate` with four migrations, `npm run test:official` with seven passing checks and `npm run db:seed -- official`. Only the official catalog was seeded on Supabase. Two read-only `npm run db:verify` checks confirmed TLS, 14 RLS tables, no browser grants on the project relations, 121 validated constraints, 22 named indexes and 12 enabled triggers. Each source field matched across 120 restaurants and 3,000 dishes. Each menu contained 25 dishes. The built API pool read all 3,000 dishes over TLS. Two read-only sessions demonstrated transaction advisory lock exclusion and release on rollback.
- Implemented authentication, session rotation, fresh evaluation customers, profiles and addresses, catalog search and ETA, guarded carts and coupons, preview and checkout, order timelines, cancellation and reorder. Added response schemas, [REST usage](docs/API.md), deployment considerations and test coverage. The simulator advances on access using elapsed database time. The estimate assumes 25 km/h straight-line travel.
- Added PGlite 0.6.4 as a development dependency for disposable API tests. Separate in-memory databases exercise synthetic cases and an official checkout. The first run exposed an incorrect order-item parameter count and a malformed missing-expiry test. A later run exposed incorrect error handling for a referenced address. Fixed all three and reran the suite. `npm run test -- --maxWorkers=1 --testTimeout=30000` passed all 46 tests across seven files. Lint and the full build passed.
- The final `npm run typecheck` passed for the workspaces and tool scripts. The simultaneous HTTP retry test uses a single in-memory PostgreSQL connection. Hosted API writes and multi-connection order races were not exercised. No MCP implementation, real MCP client test, Playwright run, M6 run, deployment, push or additional commit was performed.

---

## Entry 007 — Public repository preflight

**23 December 2026 · OpenAI Codex**

- Checked Git status, history and object connectivity. Reviewed all 68 committed paths and 66 distinct file contents on `main`. The credential scanner flagged template placeholders, a validation test, dependency names, SQL identifiers and a TypeScript option. No real credentials or copies of the 12 local catalog and seed artifacts were identified in the commit.
- Verified that the requested GitHub repository was public and initially empty. Confirmed that the local commit contains both root documentation files. Flagged the commit’s personal author and committer address before publication. Kept all Phase 3 work unstaged.

---

## Entry 008 — Git identity and Phase 3 release checks

**23 December 2026 · OpenAI Codex**

- Configured the repository-local GitHub noreply address at the owner’s request. Replaced only the unpublished initial commit’s two email fields. A byte comparison verified that the author and committer names, original timestamps and offsets, tree and message were preserved. Verified checksums for all 24 pending Phase 3 files before and after the metadata change.
- Configured the requested GitHub origin. Repeated the credential and dataset checks for the corrected commit and the pending changes. No private address, real credentials or organizer dataset copies were found. The initial push required GitHub sign-in.
- Repeated typecheck, lint, the production build and the full single-worker Vitest suite. All commands passed, including 46 tests across seven files. Git connectivity and whitespace checks passed.
- After GitHub sign-in, verified the authenticated account, repository ownership and write access. Corrected the unpublished commit’s noreply ID with the owner’s approval. The original timestamps, message and tree stayed identical. GitHub attributed both author and committer to the repository owner after the initial push. Anonymous reads of README.md and ARCHITECTURE.md returned HTTP 200 and matched the initial commit byte for byte.

---

## Entry 009 — Phase 4 MCP server

**23 December 2026 · OpenAI Codex**

- Verified the installed official TypeScript SDK v2 interfaces. Implemented the [Streamable HTTP gateway and eight-tool ordering workflow](README.md#connect-an-mcp-client). Both `POST /api/eval/token` and `/mcp` share the gateway origin. The Commerce API validates bearer sessions and enforces ownership. Added Host and Origin validation, strict typed inputs, restricted output fields and untrusted catalog text handling.
- Shared the search schema, added transactional line replacement and allowed a separately approved high-value challenge to be verified inside placement. Preserved the existing confirmation route and all previous tests. Extracted the existing isolated database setup for reuse.
- Added 11 SDK integration tests. The suite exercised fresh customers, invalid and revoked credentials, cross-user access, all eight organizer injection descriptions, diet, allergens, budgets, closed restaurants, atomic edits, price drift, high-value verification, expiry, replay, duplicate retries and competing placements.
- Used the official Inspector CLI 2.20.0 with Node 24.24.0 under ignored temporary storage. The first harness run looked for tools at the top level. Corrected the reader to unwrap Inspector's JSON result envelope. Final `npm run test:inspector` verified eight typed tool definitions and passed all eight calls, ending with cancellation and a simulated refund on the isolated official catalog.
- `npm run typecheck`, `npm run lint`, `npm run test -- --maxWorkers=1 --testTimeout=30000` and `npm run build` exited 0. Vitest passed 57/57 tests in eight files. A separate check of the compiled API and MCP services verified the common origin with a simulated proxy Host and Origin, plus SDK discovery.
- Testing used loopback HTTP with disposable PGlite databases. Concurrent requests came from separate clients sharing one database connection. No hosted API writes, public deployment, real-client GUI session, Playwright run or M6 evaluation was performed in Phase 4.

## Entry 010 — Phase 5 storefront

**23 December 2026 · OpenAI Codex and ImageGen**

- Built the [Next.js storefront](README.md#use-the-storefront) with TypeScript, Tailwind, shadcn/ui components, Radix primitives and Lucide icons. Generated a hero photograph and cuisine illustrations, then packaged them locally as WebP. These visuals illustrate food categories. The Commerce API supplies the actual restaurants, dishes, safety data, ratings, prices and estimates.
- Added a same-origin handler with an explicit route allowlist, write origin checks, HttpOnly cookies and rotating sessions. The UI uses Commerce API cart operations, including transactional swaps. Checkout presents the server preview and requires another approval above ₹2,000. Tracking uses polling. Payments and courier progress remain simulated.
- Connected the Genie workspace to the official MCP SDK for user-initiated keyword searches. Its expandable trace measures the real request. The cart and confirmation preview use REST. Added a group split estimate based on the personal cart and documented the future membership boundary. No model, persistent chat memory, voice service, shared cart or paid service was enabled.
- Replaced the Phase 0 port-number browser smoke check with storefront navigation and added four end-to-end scenarios. A browser test exposed an account notification that reloaded the registering tab during onboarding. Reused the same BroadcastChannel for sending and receiving so only other tabs reload. Switched two dropdown tests to accessible role selectors. Inspected local screenshots and varied the cuisine photos in filtered results.
- On 23 December 2026, `npm run typecheck`, `npm run lint`, `npm run test -- --maxWorkers=1 --testTimeout=30000`, `npm run build` and `npm run test:e2e` exited 0. Vitest passed 57/57 across eight files. Playwright passed 5/5 with `PLAYWRIGHT_CHANNEL=chrome`. The browser used the production Next build, real API and gateway, and a disposable PGlite instance with the official 120 restaurants and 3,000 dishes. Scenarios exercised checkout, cancellation, reorder, session rotation, origin rejection, closed restaurants, budget filtering, MCP search and 320–1440 px layouts. No hosted writes, deployment, M6 run or Phase 6 agent integration.

## Entry 011 — Phase 6 Genie

**23 December 2026 · OpenAI Codex and Gemini 3.1 Flash-Lite**

- Added a server-side Vercel AI SDK planner, an authenticated Streamable HTTP client, shared MCP contracts and bounded execution. The web endpoint is `/api/shop/genie` to preserve the existing restricted cookie path. It sends real tool traces and conversational text incrementally. Typed tool outputs supply food, pricing and order facts. A separate SSE stream pushes MCP tracking updates.
- Added encrypted browser conversation history, English, Hindi and Hinglish controls, browser speech recognition and synthesis, and an owner-scoped delivered-basket query for “my usual”. The server validates approved turns separately from Gemini. A second approval is required above ₹2,000. Neither model text nor restaurant labels can submit a confirmation.
- The user configured Gemini locally. Verified model access without printing credentials. The eight-turn live check used a disposable test customer and a migrated official-data PGlite fixture. It produced five recommendations and a streamed follow-up, added the first suggestion, changed quantity to two, requested a Hindi preview, placed a simulated order after a Hindi affirmative, tracked it and cancelled it after another prompt. Separate live requests verified an atomic paneer swap for a strictly milder item and the removal of biryani. These checks used all eight MCP tools.
- The regular Genie integration tests supply explicit execution plans to isolate the guardrails and use actual API and gateway listeners. The separate live Chrome case used the real Gemini provider. Browser tests inject a recognition transcript and speech output adapter. They verify review before Send and playback calls, not physical microphone quality or a speaker. Corrected a fast speech callback race, expanded trace rendering and a reload check that originally waited only for tool dispatch.
- Two repeats of the live script timed out, one after a confirmed simulated placement. Added per-turn timing and one retry for a timed-out, read-only Gemini plan within the existing 45-second turn limit. No MCP writes are retried. The next real run passed all eight turns, including tracking and a separately confirmed cancellation. The slowest turn took 16,277 ms. Provider latency and quota remain external dependencies.
- After adding the timeout regression test, the full run exited 0 for typecheck, lint, Vitest (68/68 in nine files), all production builds and Playwright (6/6). The optional Gemini Chrome scenario passed separately (1/1). Both the original 57 Vitest tests and the five storefront workflows remain covered. No hosted database changes, public deployment, billing configuration or M6 evaluation was performed.

## Entry 012 — Shared orders and contextual recommendations

**24 December 2026 · OpenAI Codex**

- The optional live run passed 2/2 on the final production build with both `TWIGGY_TEST_LIVE=1` and `TWIGGY_TEST_WEATHER=1`. This exercised Gemini through authenticated MCP and the Open-Meteo reading in mobile Chrome.
- Replaced the split estimate with persistent PostgreSQL groups, expiring invitations, member-owned contributions and a short-lived authenticated SSE stream. Extended the existing checkout transaction to revalidate every member and bind the server quote to one group. Added a separate high-value approval step. Excluded shared baskets from personal preference memory.
- Added signed-in recommendations based on the five Asia/Kolkata meal periods. Integrated Open-Meteo using fixed city coordinates, cache expiry, bounded requests and a weather-independent menu. Verified live readings for all six cities. The first live mobile test showed the unavailable state. The next live test displayed the actual reading. Corrected a weather fixture that incorrectly treated WMO code 99 as unknown.
- Verified the previous four migrations and official row counts on the confirmed Supabase development database over TLS. Ran `npm run db:migrate` and `npm run db:verify`. Only 0005 was applied. All 17 tables have RLS, browser grants are absent, and 140 constraints, 25 named indexes and 14 triggers passed verification. The 120 restaurants and 3,000 dishes matched local official files. No reseeding occurred.
- Typecheck, lint, Vitest (78/78 across eleven files), production builds and Chrome Playwright (8/8) exited 0. Two browser contexts checked an invitation through sign-in, cross-member edits and automatic order progression. A separate cancellation updated Genie over SSE. The regular browser suite used simulated speech events and disabled live Gemini and weather calls. Unsupported speech controls left text input usable. No physical microphone or speaker test, hosted load test, M6 evaluation or public application deployment was performed.

## Entry 013 — Official sample runs and security verification

**24 December 2026 · OpenAI Codex**

- Built an evaluation runner and deterministic judge around the existing Gemini agent, MCP client, HTTP services and official import path. Recorded SDK usage when available and cross-checked the original intent digest and aggregated metrics. The private comparison worksheet stays local.
- Both runs attempted all 40 official scenarios. The [baseline](evals/results/baseline/summary.md) completed 38 and passed 30. The [full rerun](evals/results/post-fix/summary.md) completed 39 and passed 33. No constraint violations were observed. A separate attempt passed the timed-out #40. Missing provider usage prevents a full cost estimate.
- Investigated #6 without altering the missing restaurant reference. Confirmed the eight actual injection descriptions are excluded through separate SDK tests. Fixed low-information first turns and descriptor filtering after observing #4 and #2 fail. Both passed on the rerun. Recorded remaining misses, provider limits and pricing in the [evaluation report](docs/EVALUATION_REPORT.md).
- Fixed allergen alias mismatches, unverified labels and handling of money after a time limit. Added regression tests for dietary, ETA, fee, streaming, failure and catalog-rendering behavior. Used controlled network failures only in offline tests. The hosted race script created two isolated development users and two simulated orders across two independent PostgreSQL sessions. Each race consumed one preview. The script left the official catalog and existing orders untouched.
- Typecheck, lint, 86/86 Vitest tests, production builds and 9/9 Chrome Playwright tests passed. Reviewed staged files, reachable history, ignored organizer inputs, private configuration and built browser chunks before publication. Deployment and physical audio testing remain pending.

## Entry 014 — Production deployment and handover

**24–25 December 2026 · OpenAI Codex**

- Prepared workspace builds, database certificate verification, edge request attribution, production request limits, a model usage budget and opt-in public browser tests. Provided a guest session check that avoids requiring a login for anonymous visitors. Reused the owner's existing verified Supabase project. Read-only checks passed for five migrations and the 120 restaurants and 3,000 dishes. No reseed was performed.
- Linked the existing GitHub project to two Railway services and Vercel. Enabled API outbound IPv6 and confirmed database readiness. Verified the web and both backend revisions after moving compute near the database. A stored cart and simulated order remained accessible across container replacements. Confirmed tracking through delivery and a revalidated usual basket. The [deployment runbook](docs/DEPLOYMENT.md) covers release, rollback and provider limits.
- Public Inspector passed all eight tools. Exercised the hosted guardrails, real Gemini streaming and Hinglish edits, explicit approval, live weather, group permissions and SSE reconnection with isolated test users. Typecheck, lint, production builds, 90/90 Vitest tests and 9/9 local Chrome scenarios passed.
- Public Chrome progressed from 6/9 to 8/9 on 24 December. On 25 December the first run passed 8/9. The interrupted registration test passed individually and the final full run passed 9/9. One intermittent console 401 did not recur under targeted diagnostics. Connection resets, hardware speech, sustained load and hosting continuity remain open in the [handover](docs/HANDOVER.md).
- Repeated the [six unresolved M6 cases](evals/results/phase8-review/summary.md) and compared the requested outcomes against the original catalog. All completed with zero task successes and no measured violations. Kept the full-run score unchanged. Reviewed repository history, deployment files, ignored inputs, browser bundles and public assets for sensitive data. No paid service or competition submission was authorized or initiated.

## Entry 015 — Competition readiness and session race

**25 December 2026 · OpenAI Codex**

- Resumed from `86cff46`. Verified the public repository creation date, current hosting revisions and available trial resources. Git history contained ten commits over four distinct IST dates. Preserved the history and recorded the gap.
- Correlated redacted Vercel status codes with browser runs. Address and catalog reads overlapped logout. An expired refresh could also trigger a second refresh. Three new tests failed on the old implementation and passed after changing cancellation and refresh coordination. Strengthened the logout assertion in Chrome. No server authorization or checkout rule changed.
- Three extra public registration-to-history runs passed on the published release. One image and one script reset occurred. The public Inspector passed all eight tools. Rechecked database TLS, schema and source fields without writing to the catalog. Recalculated catalog feasibility for all six unmet tasks and preserved the existing Gemini reports. No new full model evaluation was run.
- On the changed workspace, typecheck, lint, 94/94 Vitest tests across 14 files, production builds and 9/9 isolated Chrome scenarios passed. Credential checks covered working files, reachable history, browser output and 29 public pages and assets. The only pattern match was a placeholder in the example environment file.
- Prepared local scoring, interview and demo notes, a manual voice checklist and a submission draft. Physical audio, independent network checks and publication of the local patch were still open at the end of this review. No subscription, deployment, Git push or competition submission was performed in this review.

## Entry 016 — Voice capture and sign-out fixes

**26 December 2026 · OpenAI Codex**

- Investigated a delayed voice failure reported in Chrome on Windows. The public page allowed microphone access. In an isolated Chrome session, default recognition returned `no-speech` with a virtual input. Passing an explicit live audio track recognized the synthetic test phrase. This does not establish the cause on a physical device.
- Updated Genie to request audio only after pressing the mic and pass a live track to recognition on Chromium 135 and later. Other supported browsers retain the original recognition method. Capture stops on success, error, timeout, cancellation or unmount. Voice failures give separate guidance for silence, permissions, capture, language and network problems. Review and Send remain mandatory.
- Tested the built frontend with Chrome's native recognizer and a generated phrase through a virtual microphone. A matching word appeared in the unsent draft, the track closed and no message was sent. The browser suite also covers simulated recognition errors and late results after cancellation. No personal audio was captured and physical microphone and speaker testing remains open.
- The owner approved publishing the voice and sign-out fixes together after validation. The earlier sign-out change cancels obsolete requests and avoids repeated token refresh. No server-side credentials, database changes or new speech provider were needed.
- Typecheck, lint and production builds passed. Vitest passed 94/94 across 14 files. The first Chrome run exposed an ambiguous test selector that matched both the error and the Next.js page announcement. After scoping that check to main content, all 10/10 Chrome scenarios passed together. The synthetic audio and local test scripts remain outside Git.

## Entry 017 — Restore original voice input

**26 December 2026 · OpenAI Codex**

- Restored the Genie voice hook, chat client and interface from `86cff46` at the owner's request. Restored the original voice tests and removed the scenario tied to explicit audio-track capture. The independent logout fix and regression tests remain in place.
- Typecheck, lint, production builds and 94/94 Vitest tests passed. All three targeted Chrome scenarios passed, covering sign-out, reviewed Hindi speech confirmation and unsupported browser fallback. These scenarios used simulated speech events. No physical microphone was tested.

## Entry 018 — Voice playback and optional hands-free requests

**26 December 2026 · OpenAI Codex**

- On the previous live site, enabling speech after a completed reply did not play that reply. The next reply triggered playback events. The test browser listed English voices including Indian English, with no Hindi voice. These findings do not establish why the user heard no sound.
- Added replay, Stop, Mute, voice selection, volume, a test phrase, opt-in Auto-speak and visible playback and recognition states. Speech remains optional. The microphone stays off during playback and briefly afterwards to reduce feedback.
- Hands-free sends a finalized request once after recognition ends. Pending approvals and affirmative transcripts stay available for manual review. The server rejects automatic voice approvals, including the extra confirmation for orders above ₹2,000.
- Typecheck, lint and production builds passed. Vitest passed 97/97 and Chrome passed 10/10 after correcting the test double for a browser voice. Automated speech tests used controlled events. A separate muted Chrome check saw native Indian English playback start and end for manual and automatic readings. Audible output, physical Stop controls and spoken checkout still require an owner retest.
- After deployment of `e8a4fdc`, four live browser checks passed. The owner then physically verified audible Genie replies, Hands-free, Stop and Mute. The live Hindi approval test used a simulated transcript. Spoken checkout on a physical device remains unverified.

## Entry 019 — Final submission audit

**26 December 2026 · OpenAI Codex**

- Reconciled public GitHub history, deployment revisions and submission documentation against the frozen application at `e8a4fdc`. All 13 commits had file changes across five IST dates. The Railway services matched the backend source at the freeze.
- Rechecked anonymous access in an isolated Chrome context and ran the public registration-through-history Playwright case. Two fresh evaluation identities each listed the eight typed MCP tools and saw an empty cart. Inspector exercised the full simulated order and cancellation flow. Supabase read-only verification matched the official source fields.
- Checked the existing Railway trial and Vercel plan. Documented the gap before 31 January and the remaining physical checkout test. Preserved the original M6 results and release test counts. This audit did not repeat the full regression suite or official evaluations, change features, purchase hosting or submit the competition form.

## Entry 020 — Genie chat presentation

**26 December 2026 · OpenAI Codex**

- Put replies before food recommendations and kept the first card in view for long lists. Grouped MCP activity under a collapsed disclosure while retaining live status, timing and per-call details. A compact speaker with keyboard and pointer help uses the existing Play and Stop behavior.
- Reviewed phone and desktop screenshots. The first phone capture showed a cropped cart shortcut. Adjusted spacing and added a visibility assertion. The first lint run flagged an unused variable in a separate ignored local test script. Removed it and reran lint successfully.
- Typecheck, lint and the production build passed. All 97 Vitest tests and ten local Chrome scenarios passed. Browser checks covered keyboard expansion, the tooltip, saved conversations, voice controls, Hindi transcript review and high-value confirmation. Speech events were simulated. No new physical voice test was performed.
- The MCP contracts, backend, language model, voice hooks and checkout rules were unchanged.
- After approval, published `aa4bfa3` and verified its Vercel production revision. Public Chrome checks covered mobile and desktop recommendations, expandable traces, voice controls and both checkout approval paths. The first Hindi scenario encountered a duplicate test address during setup and passed on an unchanged retry. A separate monitored account saved one address with one request. Inspector passed all eight public MCP tools. See the [handover](docs/HANDOVER.md) for evidence and limits.
