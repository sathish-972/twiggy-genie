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
