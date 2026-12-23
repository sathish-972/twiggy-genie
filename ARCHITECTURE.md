# Twiggy Genie — System Architecture

## 1. High-Level Overview

This diagram describes the target architecture. Both Genie and external assistants call the same authenticated MCP tools. The MCP adapter forwards the caller's identity to the Express API, which owns commerce decisions and database access. The storefront can use REST for account management and non-agent views. See [implementation status](docs/IMPLEMENTATION_PLAN.md).

```mermaid
flowchart LR
    subgraph Clients
        WebUI["apps/web\nNext.js Storefront + Genie Chat\n(:3000)"]
        ExtAI["External MCP Clients\n(Claude, Cursor, etc.)"]
    end

    subgraph AI_Layer["AI & Protocol Adapters"]
        GenieAPI["Next.js Route Handler\nGemini + Vercel AI SDK"]
        MCPServer["apps/mcp\nMCP TypeScript SDK\nStreamable HTTP (:4001/mcp)"]
    end

    subgraph Core["Authoritative Backend"]
        API["apps/api\nExpress + TypeScript\n(:4000)"]
    end

    subgraph Shared["Shared Contracts"]
        SharedPkg["packages/shared\nZod schemas, types, money helpers"]
    end

    subgraph Storage["Data Layer"]
        DB[("Supabase PostgreSQL")]
    end

    WebUI --> GenieAPI
    WebUI -->|REST + JWT| API
    GenieAPI -->|Streamable HTTP + user JWT| MCPServer
    ExtAI -->|Streamable HTTP + Bearer JWT| MCPServer
    MCPServer -->|REST + user JWT| API
    API -->|Parameterized SQL| DB

    WebUI -.-> SharedPkg
    MCPServer -.-> SharedPkg
    API -.-> SharedPkg
```

## 2. Monorepo Boundaries & Design Decisions

| Workspace | Responsibility | Local Port | Deployment Target |
| --- | --- | --- | --- |
| `apps/web` | Customer storefront, auth UI, cart/checkout, order tracking, and Genie AI chat (Gemini via Vercel AI SDK). | `3000` | Vercel |
| `apps/api` | Authoritative REST API: JWT + bcrypt auth, restaurant/menu search, cart management, order placement, ownership checks, pricing engine, rate limiting. | `4000` | Railway |
| `apps/mcp` | Official MCP TypeScript SDK server exposing Streamable HTTP endpoint at `/mcp`. Thin, validated adapter that forwards calls with the caller's JWT to `apps/api`. | `4001` | Railway |
| `packages/shared` | Pure TypeScript + Zod schemas, DTOs, error codes, currency (integer paise) helpers, and constants shared across all runtimes. Zero secrets or Node-only deps. | — | Workspace library |

### Key Decisions (Interview-Ready Rationale)

1. **Why a separate `apps/mcp` instead of embedding database queries inside MCP tools?**
   - **Security & single source of truth:** If MCP queried PostgreSQL directly, pricing math, ownership checks, coupon rules, and idempotency logic would be duplicated and could drift between REST and MCP. Making `apps/mcp` a thin authenticated adapter over `apps/api` guarantees identical invariants across web UI, Genie chat, and external MCP clients.
2. **Why Streamable HTTP transport instead of legacy SSE?**
   - Streamable HTTP (single `/mcp` endpoint) is the current MCP standard transport, works cleanly across reverse proxies and cloud platforms like Railway, and supports stateless horizontal scaling without sticky dual-endpoint (`/sse` + `/message`) sessions.
3. **Why integer minor units (paise) for all money?**
   - IEEE 754 floats introduce rounding errors (`0.1 + 0.2 !== 0.3`). Storing and computing prices, taxes, delivery fees, and discounts as integers (paise, `100 = ₹1.00`) guarantees exact reconciliation between line items, tax, and grand total.
4. **Why npm workspaces over Turborepo/Nx for now?**
   - Fewer dependencies, zero extra build-graph config overhead, native Node/npm support, and trivial onboarding for judges/interviewers. Scripts orchestrate `packages/shared` build first cleanly.
5. **Why TypeScript + Zod end-to-end?**
   - TypeScript checks contracts at compile time; Zod validates untrusted inputs at runtime (HTTP bodies, query params, MCP tool arguments, env vars, and AI tool calls) from a single schema definition in `packages/shared`.
6. **Why PostgreSQL via Supabase?**
   - Strong relational integrity (foreign keys, transactions, row-level constraints) for carts and orders, plus built-in support for `pg_trgm`/full-text search and optional `pgvector` for semantic menu discovery later.

## 3. Trust Boundaries & Security Model

1. **Client -> API / MCP:** All inputs are untrusted and validated with Zod. Access tokens are short-lived JWTs verified for signature, issuer, audience, and expiry. Passwords are hashed with `bcrypt` (`BCRYPT_SALT_ROUNDS`, default `12`).
2. **User Ownership Enforcement:** Every cart, address, and order query includes `WHERE user_id = $authenticatedUserId`. Client-supplied `userId`, `price`, `tax`, or `total` fields are rejected or ignored in favor of server-computed values.
3. **Order Integrity, Confirmation Binding & Idempotency:**
   - `preview_order` creates a server-generated `confirmation_id` bound to the authenticated `user_id`, `cart_id`, `cart_version`, live `quoted_total_paise`, and `expires_at` (5-minute TTL).
   - Cart mutations increment `cart_version` and automatically invalidate any `PENDING` confirmations.
   - `place_order` requires a valid, unconsumed, unexpired `confirmation_id` **plus** an `idempotency_key` (`confirmedByUser: true` and `idempotencyKey` are never substitutes for `confirmation_id`).
   - Orders strictly above **₹2,000 (`200,000` paise)** require an additional explicit high-value confirmation step.
   - Execution runs inside a PostgreSQL transaction (`SELECT ... FOR UPDATE` on confirmation + cart), enforces single-use consumption (`confirmation_id UNIQUE` on `orders`), re-verifies live menu prices & availability, and writes immutable item/price/allergen snapshots.
4. **Allergen & Dietary Safety Contract:**
   - Public evaluation API diet values are strictly `veg`, `jain`, `eggetarian`, `nonveg` (user dietary profiles).
   - Internal catalogue dish classifications (`veg`, `vegan`, `egg`, `non_veg` + `is_jain_compatible`) remain distinct and map via explicit helpers (`isDishCompatibleWithDietProfile`).
   - Allergen metadata is tri-state: verified empty (`allergen_status = 'verified'`, `allergens = []`) is strictly distinct from missing/unverified (`allergen_status = 'unknown'`, `allergens = NULL`). Unknown allergen tokens are preserved in `unrecognized_allergens` and never silently normalized into safe values.
5. **Required Contract Surface:**
   - Evaluation token endpoint `POST /api/eval/token` accepts `{diet, allergens, city, budget?}` with a rupee budget. A fresh isolated user receives `{token}`. Translate validated profiles to internal preferences with `evalProfileToPreferences`.
   - MCP endpoint: `/mcp` (Streamable HTTP)
   - Required 8 MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
6. **Indirect Prompt Injection Defense (Defense-in-Depth):** Restaurant names, descriptions, menu items, and notes are **untrusted data**.
   - Prompt-injection pattern detection and delimiter escaping (`<untrusted_data>`) are **defense-in-depth telemetry only**, never the sole security control.
   - Primary security comes from backend authentication, user ownership checks, server-generated expiring single-use confirmation IDs, cart-version/price binding, extra confirmation above ₹2,000, structural data separation, and React text escaping (no raw HTML).
7. **Secrets Isolation:** `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `JWT_SECRET`, and `GOOGLE_GENERATIVE_AI_API_KEY` stay strictly on the server. Only `NEXT_PUBLIC_*` non-secret URLs reach the browser bundle.

## 4. Phase 2 data model

The [schema](database/migrations/0001_initial_schema.sql) defines the following relationships.

- `users` owns `refresh_tokens` and `addresses`. Diet, allergies, city, budget, maximum spice, profile version and eval account status are user fields. Addresses can carry coordinates for travel estimates.
- `restaurants` owns `menu_items`. Both keep the organizer IDs. Restaurant coordinates and per-dish prep minutes support address-dependent ETA. JSONB preserves opening hours and the exact numeric spice level alongside existing display labels. See [data mapping](docs/DATA_IMPORT.md).
- Each user has at most one `carts` row. It links one restaurant, optional `coupons` and versioned `cart_items` with quantities, selections and notes. Prices must come from the live catalog.
- `order_confirmations` binds a user, cart and profile versions, restaurant, address, quote, expiry and optional high-value challenge. Triggers invalidate pending quotes on changes. The API must check ownership and revalidate live state.
- `orders` references one unique confirmation and a per-user idempotency key. It stores an address snapshot, monetary breakdown and payment state. `order_items` contains immutable snapshots and `order_status_events` supplies a timeline. `audit_logs` records actor, request and source.

## 5. REST transactions and simulation

The [Phase 3 REST API](docs/API.md) owns all mutations. The Express process validates its environment, assigns request IDs and keeps request bodies, query strings, credentials and tokens out of access logs. A regular access token identifies one active session. An opaque refresh token rotates with every refresh. Only its keyed digest is stored. Evaluation customers have short-lived bearer access and no password or refresh session.

Protected handlers run in a PostgreSQL transaction. Locking the customer first gives requests from the same user a consistent order across API instances. This adds contention for simultaneous reads by that user. Other customers can proceed independently. On placement the service checks for a matching retry, locks the confirmation and cart, and reads live catalog rows under shared locks. It compares each line and the full quote before consuming the confirmation. A failed write rolls back consumption, order snapshots, events and cart changes together.

An extra one-time challenge protects high-value checkout. The future MCP and Genie clients must wait for explicit user approval before submitting it. Request fields cannot assert approval. The service rechecks eligibility even when an API caller bypasses the catalog search.

At the scale of the six-city dataset, PostgreSQL narrows the catalog by city and the service filters dishes with shared safety and pricing functions. The simulator calculates elapsed minutes at order access time and persists intermediate timeline events. A future G3 push client will need a periodic status read or a background worker to deliver updates while the chat is idle.

## 6. Planned Deployment Architecture (Requires Approval)

- **Vercel:** `apps/web` (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_MCP_URL`, server-side `GOOGLE_GENERATIVE_AI_API_KEY`).
- **Railway (Service 1):** `apps/api` (port from `PORT` env, `DATABASE_URL`, `JWT_SECRET`, `CORS_ALLOWED_ORIGINS`).
- **Railway (Service 2):** `apps/mcp` (port from `PORT` env, `API_BASE_URL`, `JWT_SECRET`, `MCP_ALLOWED_ORIGINS`).
- **Supabase:** Managed PostgreSQL database with migrations applied from `database/migrations`.
