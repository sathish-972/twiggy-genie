# Twiggy Genie — Implementation Plan

> **Scoring Goal:** 100 Core Points + 30 Bonus Points
> **Governance Rule:** Do **not** begin the next phase without explicit user approval. After every phase, run typecheck, lint, build, and relevant tests and record real outputs in `AI_USAGE.md`.

---

## Architecture Principles

1. **Single Authoritative Backend (`apps/api`):** All authentication, ownership, pricing, coupon, dietary/budget, stock, and order-transition rules live in `apps/api`. Neither `apps/web` nor `apps/mcp` bypasses it.
2. **Thin Standards-Compliant MCP Adapter (`apps/mcp`):** Exposes official MCP tools over Streamable HTTP (`POST /mcp`, port `4001`). Authenticates callers with Bearer JWT and forwards requests to `apps/api`.
3. **Integer Minor Units:** All monetary values use integer paise (`100 paise = ₹1.00`) across DB, API, shared schemas, MCP tools, and UI formatters.
4. **Untrusted Data Handling:** Restaurant descriptions, menu items, allergen notes, and tool outputs are strictly untrusted data to defend against indirect prompt injection and XSS.
5. **Deterministic Verifiability:** Every phase ends with automated checks (Vitest / Playwright / typecheck / lint / build) and zero fabricated metrics.

---

## Phase Overview

| Phase | Name | Primary Deliverables | Exit Gate |
| --- | --- | --- | --- |
| **0** | Repo Initialization | Monorepo structure, root docs, configs, initial dependencies, compile/test stubs, implementation plan | `typecheck`, `lint`, `build`, `test` pass *(done)* |
| **1** | Shared Domain Contracts & Import Pipeline | `packages/shared` Zod schemas with exact public diet values (`veg`, `jain`, `eggetarian`, `nonveg`), internal dish mapping, server-generated `confirmationId` contract (expiry, single-use, ownership, cart-version, price-binding, extra confirmation > ₹2,000), tri-state allergens, required endpoints/8 MCP tool names, JSON/CSV importer, separated `data/synthetic/` vs `data/official/` | Contracts and official import verified locally |
| **2** | Database Schema & Deterministic Seed | PostgreSQL migrations, indexes, RLS baseline, transaction reference, separate synthetic and official seeds | Verified locally and on Supabase development |
| **3** | Core Auth & Backend API (`apps/api`) | JWT + refresh token rotation + bcrypt auth, RBAC & strict user ownership middleware, Helmet/CORS/rate limiting, restaurant/menu search & filters, addresses, cart engine (single-restaurant enforcement), order placement (transactional + idempotency key + server-side totals), order tracking, audit logs | API unit + integration + IDOR/ownership security tests pass |
| **4** | Official MCP Server (`apps/mcp`) | Streamable HTTP at `/mcp`, Host/Origin validation, per-user Bearer auth forwarding, the eight required tools in M3, untrusted data separation | Contract, security and real-client tests pass |
| **5** | Genie Web Application (`apps/web`) | Next.js App Router storefront (browse, search, dietary/spice/budget filters, restaurant detail, customization modal), auth pages, persistent cart drawer, checkout with idempotency key & live server quote, order history & live status timeline, shadcn/ui component primitives, accessible dark/light polished UI | Component checks + `next build` + responsive visual verification |
| **6** | Genie AI Chat Assistant | Streaming `/api/shop/genie` with Gemini, the Vercel AI SDK, authenticated MCP, voice, persistent chat context, delivered-basket preferences and explicit approval | Live conversations and safety integration tests |
| **7** | E2E Testing, Security Audit & AI Evals | Playwright E2E suite (`tests/e2e/`) covering auth -> browse -> Genie chat -> cart -> checkout -> order status -> cross-user isolation, automated AI/MCP eval harness outputting **verified** JSON/Markdown reports to `evals/results/`, OWASP Top 10 / LLM Top 10 checklist | All Vitest + Playwright suites pass; verified eval report saved |
| **8** | Bonus Features (30 pts target) & Demo Polish | Targeted high-impact bonus features (see below), OpenAPI/Swagger docs, MCP connection guide for Claude/Cursor/MCP Inspector, architecture ADR polish, demo script & interview defense guide | Full regression suite passes |
| **9** | Deployment Readiness *(Requires Approval)* | Vercel config (`apps/web`), Railway configs (`apps/api`, `apps/mcp`), health/readiness probes, secret checklist, production CORS/Origin hardening, rollback plan | Deployed **only after** explicit user approval |

---

## Detailed Core Checklist (100 Points Target)

### Phase 1 — Shared Contracts (`packages/shared`)
- Shared schemas cover authentication, the official eval profile, user preferences, addresses, catalog search, menu items, cart mutations, order quotes, confirmation records, order states and errors. `placeOrderSchema` requires a server-issued `confirmationId` and an `idempotencyKey`. A client boolean cannot confirm an order.
- Implement pure integer-paise money utilities (`formatINR`, `calculateLineTotalPaise`, `calculateOrderQuotePaise`) with zero floating-point drift.
- Implement untrusted-text sanitization / prompt-boundary framing helpers (`wrapUntrustedCatalogText`).

### Phase 2 — Database & Seed (`database/`, `data/`)
- Tables with strict foreign keys, `CHECK` constraints (`price_paise >= 0`, `quantity BETWEEN 1 AND 20`), and indexes:
  - `users`, `refresh_tokens`, `addresses`
  - `restaurants`, `menu_items`, `coupons`
  - `carts`, `cart_items`
  - `order_confirmations`, `orders`, `order_items`, `order_status_events`
  - `audit_logs`
- Trigram and GIN search indexes on names, cuisines and menu fields.
- [Official v1](DATA_IMPORT.md) contains 120 restaurants, 3,000 dishes and 40 sample intents. Preserve the eight untrusted descriptions in the official dataset.
- Keep synthetic fixtures separate, including their dedicated adversarial records and coupons.

### Phase 3 — Backend API (`apps/api`, port `4000`)

**23 December 2026.** The [REST implementation](API.md) builds on the existing Express bootstrap and shared contracts. See [AI usage and validation](../AI_USAGE.md) for the scope of live and local testing. Order transitions are computed from elapsed time on access. Direct API calls support the two-step high-value flow. The Genie approval dialogue and MCP tools belong to later phases.

Phase 3 implementation and verification checklist

1. **API foundation** — Validate environment settings, initialize a PostgreSQL connection pool and parameterized transaction helpers, constrain CORS, issue request IDs, redact structured logs, limit global and auth/eval traffic, validate request bodies, queries and parameters, and centralize JSON error handling. Finish strict cart and order response schemas.
2. **M1 authentication** — Implement `/api/v1/auth` register, login, refresh, logout and me. Hash passwords with configurable bcrypt rounds, verify JWT signature, issuer, audience and expiration, rotate hashed refresh tokens, revoke on logout, and enforce roles and per-user ownership.
3. **Evaluation token** — Implement exactly `POST /api/eval/token`. Parse `{diet, allergens, city, budget?}`, convert the rupee budget to paise, create an isolated customer each time, provision a usable city-appropriate default address for distance estimates and checkout, and return only `{token}`. Document and test the actual bearer-token flow.
4. **M1 profile and addresses** — Read and update city, diet, allergens, budget and spice preference. Implement address CRUD and default selection under `/api/v1/addresses`. Scope all operations to the authenticated user. Update profile versions and invalidate pending confirmations. Handle referenced addresses without breaking order history.
5. **M2 catalog** — Implement `/api/v1/restaurants` and `/api/v1/menu-items` search and menus with original R/D IDs. Filter by city, cuisine, price, rating, diet, Jain, allergens, spice, availability and ETA. Calculate dish prep plus distance-based travel from restaurant to address, paginate and sort safely, and treat descriptions as untrusted. Enforce closed status even when a client sends a dish ID directly.
6. **M2/M5 cart** — Implement `/api/v1/cart` read, add, update quantity or customizations, remove, clear, explicit restaurant switch and coupon apply/remove. Enforce availability, limits, single restaurant, diet, allergen safety including unknowns, and budget before mutation. Recompute full integer-paise quotes, invalidate stale previews and record audit events. Never trust caller-supplied identity, totals, role or approval flags.
7. **M3/M5 checkout** — Under `/api/v1/orders`, preview a server-priced cart and bind a five-minute, single-use confirmation ID to user, cart, version, profile, address, restaurant and quote. Verify a second challenge strictly above 200,000 paise. Place atomically under locks, recheck live eligibility, coupon, minimum, fees, tax and total, enforce per-user idempotency, consume the confirmation, snapshot the order, record events and clear the cart. Code must enforce these rules even for direct API calls.
8. **M2 lifecycle** — Implement own-order list, detail and tracking timeline, eligible cancellation with simulated refund, validated reorder and the simulator `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. Only PLACED or ACCEPTED can transition to CANCELLED. Preserve event history for G2 and G3.
9. **Exit checks** — Verify live DB ownership, transaction rollback, race handling, triggers, grants and RLS including the active-confirmations view. Exercise auth failures, fresh eval isolation, cross-user denial, ETA, closed restaurants, cart conflicts, diet/allergen/budget traps, injected text, price drift, stale/replayed IDs, threshold boundaries, duplicate requests and lifecycle transitions in API tests. Run typecheck, lint, tests and build. Update README and AI_USAGE.md with actual results.

### Phase 4 — MCP Server (`apps/mcp`, port `4001`)
The [gateway and ordering workflow](../README.md#connect-an-mcp-client) are implemented locally. The same origin serves both evaluation tokens and Streamable HTTP. See [AI_USAGE.md](../AI_USAGE.md) for client, Inspector and regression validation. Public hosting remains a deployment task.
- Official MCP TypeScript SDK with Streamable HTTP transport on `/mcp` and health endpoint on `/health`.
- DNS rebinding / Origin validation & strict Host allowlist for local and production environments.
- Stateless-friendly request handling so horizontal scaling on Railway works cleanly.
- Bearer JWT extraction per request -> passed directly to `apps/api` (never a shared admin/service token that could confuse users!).
- **M3** — Expose typed input and output schemas for exactly the required names `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. Additional cart edits and reorder support must preserve that contract.
- Mark all catalog text as untrusted. Return an itemized summary and server confirmation ID from `preview_order`. Require that unexpired ID and backend idempotency protection for `place_order`. Verify real-client use and negative paths.

### Phase 5 — Web Storefront (`apps/web`, port `3000`)
- **Verified locally on 23 December 2026.** All 57 Vitest checks and five Playwright scenarios passed. See [validation details](../README.md#evaluation-status). The Genie workspace supports direct MCP keyword search and manual checkout. Model-driven conversation remains in Phase 6.
- Clean, modern food-delivery UX built with Next.js App Router, Tailwind CSS v4, and shadcn/ui component architecture.
- Views:
  - `/` — Landing + featured restaurants, dietary quick chips, search, Genie prompt starter pills
  - `/restaurants/[slug]` — Menu explorer with categories, veg/vegan/GF/spice indicators, allergen tags, customization modal
  - `/genie` — Full-screen conversational Genie workspace with live side cart panel
  - `/cart` & `/checkout` — Address selector, coupon entry, exact server quote breakdown, explicit order confirmation button
  - `/orders` & `/orders/[id]` — Order history, live status timeline, reorder button
  - `/login` & `/register` — Accessible auth forms
  - `/mcp-connect` — Step-by-step instructions & safe config snippet for connecting external MCP clients
- Accessibility: semantic HTML, keyboard navigation, focus states, aria labels, contrast-checked color tokens.

### Phase 6 — Genie AI Assistant (Gemini + Vercel AI SDK)
- Server-side Next.js route handler (`/api/shop/genie`) within the existing authenticated cookie path. Gemini uses `@ai-sdk/google` and the Vercel AI SDK.
- **M4** — Use the same MCP tools as external assistants with the authenticated user's bearer token. Support multi-turn edits and ask one clarifying question for ambiguity. Keep the cart panel synchronized.
- **G1–G3** — Stream responses with a readable tool trace, recall preferences from the caller's own order history, and push live tracking into chat via SSE or WebSocket.
- **Safety guardrails:**
  - Clear system instructions framing all menu/restaurant content as untrusted data.
  - One model planning step, at most ten authenticated MCP calls and a 45-second request deadline.
  - Genie calls `preview_order`, shows the itemized cart and waits for an explicit “yes” before `place_order`. Repeat confirmation above ₹2,000 through the server-verified challenge.
  - Budget & dietary constraint verification re-checked deterministically before adding items / summarizing orders.

### Phase 7 — Testing, Security Verification & Evals

Verified on 24 December 2026. [Official M6 runs](EVALUATION_REPORT.md) improved from 30 to 33 successes in 40 attempts. The full rerun completed 39 cases with zero measured constraint violations. The one timed-out intent passed separately. [Security checks](SECURITY_AUDIT.md) include two hosted development PostgreSQL races. Typecheck, lint, production builds, 86 Vitest tests and nine Chrome scenarios passed. Keep the following targets as scope guidance and use the linked reports for executed coverage.
- **Unit tests (Vitest):** money math, pricing/tax/coupon engine, order state machine, Zod schemas, prompt-boundary escaping.
- **Integration & security tests (Vitest):** auth token lifecycle, expired/invalid/wrong-audience JWT rejection, cross-user IDOR attempts on carts/orders/addresses, client-tampered price/total rejection, single-restaurant conflict enforcement, idempotent double-submit protection, rate limiting, SQL injection payloads, XSS escaping.
- **MCP tests (Vitest + official MCP client):** Streamable HTTP handshake, tool discovery, happy-path multi-step ordering, unauthenticated tool rejection, cross-user isolation, server-side quote mismatch protection.
- **Playwright E2E (`tests/e2e/`):** signup/login -> filter veg dish under ₹300 -> add with customization -> checkout -> track order -> reorder -> Genie chat assisted cart building.
- **M6** — Run at least 25 of the 40 original `data/official/intents.json` cases end to end, keeping profile and expected outcomes intact. Publish measured task success, constraint violations, average tool calls, latency and cost in the README and verified run artifacts in `evals/results/`. Keep synthetic and adversarial extensions separate.

---

## Bonus features and supporting work

At the bonus milestone, all 78 Vitest tests, eight Chrome scenarios, typecheck, lint and production builds passed. The five development migrations and official catalog passed read-only verification. Hardware voice quality, production deployment and sustained load testing remain unverified.

- G1–G3 use streamed Gemini follow-ups and MCP traces, delivered personal order history and automatic tracking in chat.
- English, Hindi and Hinglish are available. Speech input requires a reviewed transcript and explicit Send. Spoken output is opt-in. Device testing remains open.
- Group ordering is available through expiring invitations with per-diner editing, SSE updates, server-side quote invalidation and host-only checkout.
- Signed-in home recommendations use Asia/Kolkata meal periods and optional Open-Meteo conditions. Only eligible official dishes are considered.

The storefront supports reorder and includes an MCP connection page. A budget combo helper, OpenAPI documentation and audit attribution remain planned. Price checks, dietary protection, simulated payment and the status simulator belong to the core backend.

## Dependencies and approvals

The [official brief](../PROBLEM_STATEMENT.md) and [v1 files](DATA_IMPORT.md) are available. The development database was migrated and seeded with official data only. Preserve the original profile and restaurant data for intent #6 despite its missing restaurant name.

Phase 7 was approved after the agent and bonus work. See [Genie setup](../README.md#talk-to-genie) and [validation results](../README.md#evaluation-status). The development database has all five migrations. Obtain explicit approval before deployment or paid service changes.
