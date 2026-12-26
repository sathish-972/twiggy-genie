# Twiggy Genie — System Architecture

## 1. High-Level Overview

This diagram shows the deployed paths for the [frozen application release](https://github.com/sathish-972/twiggy-genie/tree/e8a4fdc755229549f7c17d60f5ebb0753bf1a2dd). Port numbers are local defaults. Genie and external assistants call the same authenticated MCP tools. The adapter forwards the caller’s identity to the Express API, which owns commerce decisions and database access. The storefront uses a same-origin Next.js proxy for direct actions. See the [verification matrix](docs/COMPETITION_READINESS.md).

```mermaid
flowchart LR
    subgraph Clients
        WebUI["apps/web\nNext.js Storefront + Genie Chat\n(:3000)"]
        ExtAI["External MCP Clients\n(Claude, Cursor, etc.)"]
    end

    subgraph AI_Layer["AI & Protocol Adapters"]
        GenieAPI["Next.js /api/shop proxy + Genie\nSession and tool execution"]
        Model["Gemini via Vercel AI SDK"]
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
    GenieAPI -->|Request, preferences and limited history| Model
    Model -->|Typed intent and follow-up language| GenieAPI
    GenieAPI -->|REST + JWT| API
    GenieAPI -->|Fixed city coordinates only| Weather["Open-Meteo"]
    API -->|Group cart snapshots over SSE| GenieAPI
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

## 4. PostgreSQL data model

The [five migrations](database/migrations) define the active schema. The 26 December read-only check verified 17 tables with row-level security, 140 constraints, 25 named indexes and 14 triggers. Browser roles had no direct grants.

- `users` owns `refresh_tokens` and `addresses`. Diet, allergies, city, budget, maximum spice, profile version and eval account status are user fields. Addresses can carry coordinates for travel estimates.
- `restaurants` owns `menu_items`. Both keep the organizer IDs. Restaurant coordinates and per-dish prep minutes support address-dependent ETA. JSONB preserves opening hours and the exact numeric spice level alongside existing display labels. See [data mapping](docs/DATA_IMPORT.md).
- Each user has at most one `carts` row. It links one restaurant, optional `coupons` and versioned `cart_items` with quantities, selections and notes. Prices must come from the live catalog.
- `order_confirmations` binds a user, cart and profile versions, restaurant, address, quote, expiry and optional high-value challenge. Triggers invalidate pending quotes on changes. The API must check ownership and revalidate live state.
- `orders` references one unique confirmation and a per-user idempotency key. It stores an address snapshot, monetary breakdown and payment state. `order_items` contains immutable snapshots and `order_status_events` supplies a timeline. `audit_logs` records actor, request and source.
- Group sessions have separate membership and per-member contributions. A shared cart revision binds the owner’s confirmation to the group. The final order belongs to the owner. See [group ordering](#group-ordering).

## 5. REST transactions and simulation

The [Phase 3 REST API](docs/API.md) owns all mutations. The Express process validates its environment, assigns request IDs and keeps request bodies, query strings, credentials and tokens out of access logs. A regular access token identifies one active session. An opaque refresh token rotates with every refresh. Only its keyed digest is stored. Evaluation customers have short-lived bearer access and no password or refresh session.

Protected handlers run in a PostgreSQL transaction. Locking the customer first gives requests from the same user a consistent order across API instances. This adds contention for simultaneous reads by that user. Other customers can proceed independently. On placement the service checks for a matching retry, locks the confirmation and cart, and reads live catalog rows under shared locks. It compares each line and the full quote before consuming the confirmation. A failed write rolls back consumption, order snapshots, events and cart changes together.

An extra one-time challenge protects high-value checkout. MCP clients and Genie wait for separate user approval before submitting it. The server verifies the challenge digest and cannot verify the words a human spoke. Boolean fields cannot assert approval. The service rechecks eligibility even when an API caller bypasses the catalog search.

At the scale of the six-city dataset, PostgreSQL narrows the catalog by city and the service filters dishes with shared safety and pricing functions. The simulator calculates elapsed minutes at order access time and persists intermediate timeline events. Active Genie sessions receive order status by SSE backed by periodic MCP reads.

## 6. Phase 4 MCP gateway

The [connection guide and ordering example](README.md#connect-an-mcp-client) use one origin. The gateway accepts the strict evaluation profile and relays it to the existing Commerce API. Only the API creates users and signs tokens. Each HTTP request to `/mcp` checks the caller's bearer against `/api/v1/auth/me` before dispatch, including protocol negotiation and discovery. Only the request's own bearer accompanies the commerce call. The API rechecks live identity, session revocation and ownership in the operation's transaction.

The official [TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) handles protocol negotiation, typed tool discovery, JSON-RPC and Streamable HTTP. The Node adapter serves a fresh server per exchange with stateless legacy compatibility. There is no user cache, session affinity or shared admin account. Host and browser Origin checks run before parsing application requests. Remote origins require HTTPS. The HTTP client rejects redirects and ignores caller-supplied destination headers.

The extra authentication round trip keeps signing keys in the API and honors immediate logout. It adds latency and consumes an API rate-limit slot. A deployed gateway's users can share an upstream IP quota. Size rate limits and configure trusted ingress before load testing. The REST audit source currently defaults to web. Authenticated channel attribution remains future work.

Each tool has a strict input contract and a projected output schema. Catalog descriptions, notes, address snapshots and upstream error details stay out of both output channels. Display names and cuisines are delimited as untrusted strings. Suspicious labels are withheld. The gateway selects the REST route exclusively from typed actions and constrained IDs. No catalog string can issue a call, authorize an order or overwrite a price.

Cart edits and reorder are actions of `add_to_cart`. Replacement runs inside one customer transaction, so a failed safety or price check restores the previous line and its version. The API checks idempotency before verifying the optional high-value proof. Verification, preview consumption and order writes share a transaction. A price change rolls back approval too. A duplicate retry with the original key returns the existing order. A different key cannot reuse a consumed confirmation.

**Verification.** Local SDK and Inspector tests ran against the imported catalog with PGlite. The [hosted concurrency checks](docs/SECURITY_AUDIT.md#hosted-placement-race) used independent PostgreSQL connections. On 26 December, two public evaluation profiles received independent bearers and empty carts. MCP Inspector separately completed the eight-tool flow over Railway HTTPS, including simulated cancellation and refund.

## 7. Storefront and session boundary

Next.js App Router serves the public landing page and authenticated views. The browser sends same-origin requests to a method and path allowlist under `/api/shop`. The handler restricts upstream origins, rejects redirects, checks the origin and JSON content type on writes, and returns uncached responses. On login, registration and rotation, it projects the public profile and puts both credentials in HttpOnly, Strict cookies scoped to the handler path. HTTPS sets Secure. The only HTTP exception is loopback development. A shared in-tab refresh request handles access expiry. Login and logout notify other tabs. Authorization and revocation remain in Express. The [session client](apps/web/src/lib/shop.ts) cancels obsolete reads and coordinates logout with an active refresh. A rejected refresh ends the retry path, preventing a late request from restoring a signed-out session. [Regression tests](tests/shop-session.test.mjs) cover these races.

The storefront waits for server cart responses. A sequence number discards outdated reads. Visible tabs also read the cart on focus and every 15 seconds to pick up edits from external MCP clients. Tracking polls at the same interval. The cost is additional API traffic and a delay before external edits appear. Order placement checks live state regardless of polling. Each preview keeps its confirmation, proof and retry key in component memory. It presents the server quote and waits for consent, then requests separate high-value approval where required. A new preview gets a new key.

### Genie orchestration and consent

`POST /api/shop/genie` deliberately lives inside the existing cookie path. The Next handler checks the origin and content type, obtains the authenticated profile from Express and validates the request. It streams newline-delimited events for tool starts, completion summaries, model text and the finished turn. Status subscriptions use server-sent events. No chat request accepts a role, caller-selected user, tool result or raw confirmation ID.

The Vercel AI SDK asks Gemini to select one typed intent. The executor validates it and resolves references against the live cart and authenticated conversation history. The model receives a small selection of user preferences and up to six recent exchanges. Catalog names remain delimited data. Descriptions, raw errors, secrets and order proofs are excluded. The model may stream a short follow-up question within a restricted vocabulary. Wording outside that vocabulary falls back to a localized question. Dish names, prices, eligibility, status and receipts are rendered from validated tool results. Ambiguous edits ask for one missing detail.

A fresh official MCP SDK client uses only the caller’s bearer. The executor uses `search_restaurants` and `get_menu` to find options, `view_cart` to resolve lines, and `add_to_cart` for updates, removal, atomic replacement and reorder. `preview_order` returns the server quote. `place_order` is absent from the model’s functions. Only an exact affirmative user turn paired with the active sealed approval can invoke it. The application rechecks cart snapshot, profile version, price, availability, conversational constraints and expiry. A high-value first approval produces another prompt and a new sealed state. Placement uses a stable idempotency key for that preview. Cancellation separately binds consent to a specific order after `track_order`. Only then can `cancel_order` run. These flows use the same eight gateway tools as external assistants. Direct storefront controls in the side panel continue to use REST.

An account-specific key derived via HKDF from `GENIE_STATE_SECRET` or the server Gemini key protects AES-GCM history envelopes. Each use has a fresh nonce and a distinct purpose for history versus approval. Only encrypted history is saved in browser storage. The separate approval envelope stays in memory and binds the exact encrypted turn, profile, cart version and expiry. Reloading cannot restore approval. Without either secret, local manual controls use a process-local key. Changing the secret makes old browser history unreadable. History is browser-local and the server is stateless. The database remains authoritative for revocation, single-use confirmations and order ownership.

`GET /api/v1/orders/usual` ranks the caller’s delivered baskets by frequency and recency. Genie uses the returned reference to read the historical order through MCP and checks every item against current menu constraints before asking the API to rebuild the cart atomically. Customized historic baskets require manual review. This derives preferences from completed purchases without training a second model.

A turn is bounded by 45 seconds, ten MCP calls, one planning step, and at most one follow-up stream. A planning request that times out after 15 seconds gets one retry within this deadline. Gemini has no tool executors, so the retry cannot replay a write. Quota failures return immediately. Each MCP call has a nine-second timeout. A short-lived SSE connection reads the latest referenced order up to three times, twelve seconds apart, and reconnects while the chat is open. Connections stop on a terminal status. These reads trade extra API traffic for live updates without a background worker.

### Voice and checkout

The [recognition hook](apps/web/src/lib/genie/voice.ts) accepts one microphone session per tap. It ignores late callbacks and waits for recognition to end before Hands-free can submit a final transcript. A stopped or failed recording sends nothing. The [playback hook](apps/web/src/lib/genie/voice-output.ts) starts only outside capture, cancels queued speech on Stop or Mute and briefly blocks the microphone after speech. Browser support and installed voices vary. Typed controls remain available.

The [chat client](apps/web/src/lib/genie/client.ts) holds affirmative transcripts and pending approvals for review. It sends no approval envelope with an automatic transcript. The [server executor](apps/web/src/lib/genie/agent.ts) independently rejects automatic confirmations. A deliberate Send or button action must follow the preview, twice for an order above ₹2,000. The API still checks the single-use confirmation, ownership, current quote and challenge. A third-party MCP client controls how it asks its human for consent.

### Group ordering

The 24 December 2026 run passed 78 Vitest checks, eight Playwright scenarios, typecheck, lint and production builds. Two browser sessions demonstrated cross-member updates and automatic tracking. Concurrency tests used separate requests against a single PGlite connection. The hosted development database passed schema and official data checks.

Migration 0005 adds `order_groups`, `group_members` and `group_items`. A group belongs to one host and one restaurant. A composite foreign key binds a contribution to a membership. An authenticated diner can modify only rows selected by group, user and line. Personal carts are independent. All three tables have RLS and deny direct browser access.

A host generates 32 random bytes. Only the SHA-256 digest and a 30-minute expiry persist in PostgreSQL. The raw link is returned once and carried in a URL fragment. The browser removes the fragment and keeps the pending code in tab session storage across sign-in until dismissal or successful join. A separate POST redeems it. Rotation replaces the previous digest. Revocation blocks new joins while existing members retain access.

The API serializes edits on the group row. Membership and item triggers advance the revision and invalidate pending confirmations. An authenticated SSE connection streams up to ten snapshots, 2.5 seconds apart. Each read verifies the bearer, active session and membership in a fresh transaction. The web proxy forwards frames without caching. A reconnect picks up changes made during a disconnect. This works across API instances at the cost of repeated database reads.

Each confirmation references exactly one personal cart or group. The host’s preview records the live cart and all member profile versions. Group checkout reuses the confirmation and order transaction, with a separate high-value approval endpoint. It locks and checks member profiles, menu data, eligibility, subtotals, host budget and current quote. A competing member write can produce a retryable conflict instead of waiting in a lock cycle. Successful placement closes the group, removes its invite and creates one owner-scoped order. The same idempotency key recovers the receipt. Group purchases are excluded from personal preference memory.

### Time and weather

The commerce catalog applies profile and availability filters before ranking official dishes for five Asia/Kolkata periods and three weather categories. The ranking uses food keywords, then ratings and stable IDs. Name variants are deduplicated. The Next handler selects the matching category after the commerce transaction ends. It sends fixed city coordinates to Open-Meteo. A per-process cache shares in-flight requests, caches successes for up to ten minutes and failures for 30 seconds. A three-second timeout, unknown condition, invalid response or reading older than 30 minutes suppresses the weather row. No weather call runs during checkout. Personal recommendations are never placed in the city cache.

## 8. Production deployment

At the 26 December freeze, GitHub and Vercel matched `e8a4fdc`. Railway reported `3c04304` for both services. Comparing those revisions showed no changes to the API, MCP, shared package, migrations, Dockerfile or root dependency manifests. The [release audit](docs/COMPETITION_READINESS.md#hosting-through-31-january-2027) distinguishes service health at verification time from availability during judging.

- [Vercel](https://twiggy-genie-gold-ten.vercel.app) runs Next.js and Genie in Dublin. Same-origin writes and strict Secure HttpOnly cookies protect the browser session. The server streams model events and proxies order and group SSE. The [web dependency probe](https://twiggy-genie-gold-ten.vercel.app/api/health) avoids model calls and checkout.
- The [Railway Commerce API](https://api-production-a2dfbe85.up.railway.app/ready) owns authentication, authorization, pricing and database access. The [Railway MCP gateway](https://mcp-production-b4bced80.up.railway.app/mcp) serves both `POST /api/eval/token` and `/mcp`. The gateway delegates to Commerce. A shared server credential authenticates forwarded client attribution. User actions still require the customer's bearer.
- Both Railway services use one EU West replica near Supabase in Ireland. The API verifies the database hostname and CA over outbound IPv6. PostgreSQL persists carts and orders across process replacement. Development and production currently share this database. Keep synthetic data and test migrations isolated.
- Admission counters are in memory. A restart resets them and multiple replicas would need shared limits. The [runbook](docs/DEPLOYMENT.md) covers provider configuration, probes, limits and rollback. The [handover](docs/HANDOVER.md) records release checks.

## Evaluation and verification

`npm run eval:official` starts the HTTP Commerce API and Streamable HTTP MCP gateway against a disposable, migrated PGlite database populated with the strict official importer. Each case uses a fresh evaluation token and the production Genie orchestration function with the normal Gemini provider and authenticated MCP client. An async-local usage observer records counts per model attempt without exposing private prompt or token values to the browser.

The simulated customer uses normal chat and button actions. The agent never receives expected outcomes. A separate judge evaluates traces, recommendations and authenticated final-state reads against the local source catalog. Public checkpoints contain aggregate measurements and redacted turn metadata. Raw organizer comparisons remain local. See [M6 measurement limits](docs/EVALUATION_REPORT.md).

The opt-in [hosted race check](docs/SECURITY_AUDIT.md#hosted-placement-race) exercises independent PostgreSQL transactions through two local API instances. It creates fresh development accounts and simulated orders. It runs separately from the isolated evaluator and normal CI.
