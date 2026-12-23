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
        GenieAPI["Next.js /api/shop\nSession and MCP keyword search"]
        MCPServer["apps/mcp\nStreamable HTTP /mcp\nPOST /api/eval/token (:4001)"]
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

    WebUI -->|Same origin and HttpOnly cookies| GenieAPI
    GenieAPI -->|REST + JWT| API
    GenieAPI -->|Streamable HTTP + user JWT| MCPServer
    ExtAI -->|Streamable HTTP + Bearer JWT| MCPServer
    MCPServer -->|Verify bearer and delegate REST| API
    MCPServer -->|Create fresh evaluation profile| API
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

An extra one-time challenge protects high-value checkout. MCP clients and the future Genie client must wait for separate user approval before submitting it. The server verifies the challenge digest and cannot verify the words a human spoke. Boolean fields cannot assert approval. The service rechecks eligibility even when an API caller bypasses the catalog search.

At the scale of the six-city dataset, PostgreSQL narrows the catalog by city and the service filters dishes with shared safety and pricing functions. The simulator calculates elapsed minutes at order access time and persists intermediate timeline events. A future G3 push client will need a periodic status read or a background worker to deliver updates while the chat is idle.

## 6. Phase 4 MCP gateway

The [connection guide and ordering example](README.md#connect-an-mcp-client) use one origin. The gateway accepts the strict evaluation profile and relays it to the existing Commerce API. Only the API creates users and signs tokens. Each HTTP request to `/mcp` checks the caller's bearer against `/api/v1/auth/me` before dispatch, including protocol negotiation and discovery. Only the request's own bearer accompanies the commerce call. The API rechecks live identity, session revocation and ownership in the operation's transaction.

The official [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) handles protocol negotiation, typed tool discovery, JSON-RPC and Streamable HTTP. The Node adapter serves a fresh server per exchange with stateless legacy compatibility. There is no user cache, session affinity or shared admin account. Host and browser Origin checks run before parsing application requests. Remote origins require HTTPS. The HTTP client rejects redirects and ignores caller-supplied destination headers.

The extra authentication round trip keeps signing keys in the API and honors immediate logout. It adds latency and consumes an API rate-limit slot. A deployed gateway's users can share an upstream IP quota. Size rate limits and configure trusted ingress before load testing. The REST audit source currently defaults to web. Authenticated channel attribution remains future work.

Each tool has a strict input contract and a projected output schema. Catalog descriptions, notes, address snapshots and upstream error details stay out of both output channels. Display names and cuisines are delimited as untrusted strings. Suspicious labels are withheld. The gateway selects the REST route exclusively from typed actions and constrained IDs. No catalog string can issue a call, authorize an order or overwrite a price.

Cart edits and reorder are actions of `add_to_cart`. Replacement runs inside one customer transaction, so a failed safety or price check restores the previous line and its version. The API checks idempotency before verifying the optional high-value proof. Verification, preview consumption and order writes share a transaction. A price change rolls back approval too. A duplicate retry with the original key returns the existing order. A different key cannot reuse a consumed confirmation.

**Verified locally on 23 December 2026.** The official SDK client and MCP Inspector CLI 2.20.0 each exercised all eight tools through the gateway. Inspector placed, tracked and cancelled a simulated order from a separate in-memory copy of the official dataset. The compiled services also accepted a configured external Host and Origin in a loopback proxy simulation. All 57 tests passed. The concurrency check used two real clients and one embedded database connection. A hosted TLS endpoint, a reverse proxy and competing PostgreSQL connections remain deployment checks.

## 7. Storefront and session boundary

Next.js App Router serves the public landing page and authenticated views. The browser sends same-origin requests to a method and path allowlist under `/api/shop`. The handler restricts upstream origins, rejects redirects, checks the origin and JSON content type on writes, and returns uncached responses. On login, registration and rotation, it projects the public profile and puts both credentials in HttpOnly, Strict cookies scoped to the handler path. HTTPS sets Secure. The only HTTP exception is loopback development. A shared in-tab refresh request handles access expiry. Login and logout notify other tabs. Authorization and revocation remain in Express.

The storefront waits for server cart responses. A sequence number discards outdated reads. Visible tabs also read the cart on focus and every 15 seconds to pick up edits from external MCP clients. Tracking polls at the same interval. The cost is additional API traffic and a delay before external edits appear. Order placement checks live state regardless of polling. Each preview keeps its confirmation, proof and retry key in component memory. It presents the server quote and waits for consent, then requests separate high-value approval where required. A new preview gets a new key.

The Genie workspace forwards explicit keyword searches to a fresh SDK client for the current bearer. Only `search_restaurants` can be dispatched here. Direct cart controls call REST. Traces show completed searches and end-to-end duration. React renders names as text, discards catalog descriptions from views and never interprets a result as an instruction. No model is connected in Phase 5.

The group view derives a split estimate from a personal cart in integer paise. A future shared cart needs an owner, expiring and revocable invites, membership checks per operation, per-member food constraints and owner-only preview and placement. Sharing an account token would violate isolation.

## 8. Planned Deployment Architecture (Requires Approval)

- **Vercel** runs `apps/web` with server-only `API_BASE_URL` and `MCP_BASE_URL`. Phase 6 will also need server-side model configuration.
- **Railway (Service 1):** `apps/api` (port from `PORT` env, `DATABASE_URL`, `JWT_SECRET`, `CORS_ALLOWED_ORIGINS`).
- **Railway (Service 2)** runs `apps/mcp` with `PORT`, `API_BASE_URL`, `MCP_BASE_URL` and `MCP_ALLOWED_ORIGINS`. Publish both evaluation and MCP paths at the same HTTPS origin. Keep the API signing keys and PostgreSQL URL out of this service.
- **Supabase:** Managed PostgreSQL database with migrations applied from `database/migrations`.
