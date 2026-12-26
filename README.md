# Twiggy Genie

Find meals that fit your diet, allergens and budget. Order through the Twiggy storefront or connect an external assistant to the authenticated Streamable HTTP MCP server.

**[Open Twiggy Genie](https://twiggy-genie-gold-ten.vercel.app)** · [Connect an assistant](https://twiggy-genie-gold-ten.vercel.app/mcp-connect) · [Web health](https://twiggy-genie-gold-ten.vercel.app/api/health)

Create an account with a test email and a fictional address. Checkout and delivery are simulated. No shared login is required. External evaluators can [create an isolated MCP user](#connect-an-mcp-client) without signing up in the storefront.

## Release status · 26 December 2026

The [approved application](https://github.com/sathish-972/twiggy-genie/tree/aa4bfa38698e6a7b6f6b7bceaf65b0ba9c7bd988) serves 120 restaurants and 3,000 dishes across six cities. The [readiness checklist](docs/COMPETITION_READINESS.md) maps each requirement to evidence and limitations. See the [release handover](docs/HANDOVER.md) for the latest desktop and mobile Genie checks, including the address setup retry.

| Area | Verified behavior |
| --- | --- |
| M1–M2 | [Profiles, search and checkout](#use-the-storefront) use the Commerce API. Customers can edit a cart, track a simulated delivery and cancel eligible orders. |
| M3–M5 | [Genie](#talk-to-genie) and external assistants share eight authenticated MCP tools. Code checks diet, allergens, budget, ETA and the current quote. Genie waits for approval after preview and asks again above ₹2,000. |
| M6 | [33 of 40 official sample tasks passed](#evaluation-status). There were zero observed constraint violations across 39 completed cases. The timeout counts as a failure. |
| G1–G3 | Streaming chat exposes expandable tool traces. Delivered orders inform “my usual” and order updates appear in chat. |
| Bonus | Voice input and output, Hinglish, [group carts and recommendations by local time and weather](#group-orders-and-local-recommendations) are live. A spoken checkout was tested with simulated speech only. |

See the [architecture](ARCHITECTURE.md), [AI usage log](AI_USAGE.md), [security audit](docs/SECURITY_AUDIT.md) and [deployment runbook](docs/DEPLOYMENT.md). Railway's trial needs a transition before the end of January.

## Monorepo Structure

```text
twiggy-genie/
├── apps/
│   ├── web/              # Next.js + TypeScript + Tailwind CSS + shadcn/ui (:3000)
│   ├── api/              # Node.js + Express + TypeScript (:4000)
│   └── mcp/              # Official MCP TypeScript SDK, Streamable HTTP (:4001)
├── packages/
│   └── shared/           # Shared Zod schemas, domain types, money helpers
├── database/
│   ├── migrations/       # Ordered PostgreSQL migrations (Supabase)
│   └── seed/             # Deterministic dev/eval seed data
├── data/                 # Raw/curated restaurant & menu datasets
├── evals/
│   └── results/          # Verified AI & MCP evaluation outputs
├── tests/                # Integration & Playwright E2E tests
├── docs/                 # Implementation plan, ADRs, API/MCP specs
├── .agent/
│   └── rules/            # Repository engineering & security rules
├── ARCHITECTURE.md       # System design, trust boundaries & decisions
├── PROBLEM_STATEMENT.md  # Competition problem overview & scoring goals
├── AI_USAGE.md           # Transparent AI-assisted development log
├── AGENTS.md             # Agent instructions & conventions
├── .env.example          # Environment variable template (no real secrets)
├── tsconfig.base.json    # Shared strict TypeScript compiler settings
└── package.json          # npm workspaces root scripts
```

## Tech Stack

- **Frontend:** Next.js, React, TypeScript, Tailwind CSS, shadcn/ui conventions
- **Backend:** Node.js, Express, TypeScript
- **Database:** Supabase PostgreSQL
- **Auth:** JWT (`jsonwebtoken`) and `bcrypt`
- **MCP** uses the official TypeScript SDK v2, Express and Streamable HTTP.
- **AI:** Gemini via Vercel AI SDK (`ai`, `@ai-sdk/google`)
- **Validation:** Zod
- **Testing:** Vitest & Playwright
- **Deployment Targets:** Vercel (`apps/web`), Railway (`apps/api`, `apps/mcp`)

## Local Development Ports

| Service | Workspace | Local URL |
| --- | --- | --- |
| Genie Web App | `apps/web` | `http://localhost:3000` |
| Backend REST API | `apps/api` | `http://localhost:4000` |
| MCP Server (Streamable HTTP) | `apps/mcp` | `http://localhost:4001/mcp` |

## Getting Started

The repository includes synthetic fixtures. The original competition dataset and generated outputs stay local. Without those inputs, `npm test` skips the official dataset, checkout, recommendation and MCP injection cases. Authorized participants can follow the [dataset setup](docs/DATA_IMPORT.md) and run `npm run test:official` to rebuild the catalog and seed and check the files.

1. **Prerequisites:** Node.js `>=22` (verified with `v24.11.0`), npm `>=10`.
2. **Copy env template:**
   ```bash
   cp .env.example .env
   ```
   Skip the copy if `.env` already exists. Configure DATABASE_URL with verified TLS. Generate separate random values for JWT_SECRET and JWT_REFRESH_SECRET with at least 32 characters each. Never commit `.env`.
3. **Install dependencies:**
   ```bash
   npm ci
   ```
4. **Build shared package & apps:**
   ```bash
   npm run build
   ```
5. Follow the [database instructions](docs/DATABASE.md) to migrate and seed your chosen catalog. **Run all services in development**
   ```bash
   npm run dev
   ```

## Root Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run web (`:3000`), api (`:4000`), and mcp (`:4001`) together |
| `npm run dev:web` | Run `apps/web` only |
| `npm run dev:api` | Run `apps/api` only |
| `npm run dev:mcp` | Run `apps/mcp` only |
| `npm run build` | Build `packages/shared`, then all apps |
| `npm run typecheck` | Run TypeScript typechecking across all workspaces |
| `npm run lint` | Run ESLint across all workspaces |
| `npm run test` | Run Vitest unit/integration test suite |
| `npm run test:official` | Require local organizer inputs, generate the official outputs and run the dataset checks |
| `npm run test:inspector` | Run all eight tools through the official Inspector CLI after the optional setup below |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run eval:official` | Run all 40 sample intents with live Gemini and an isolated local commerce stack |
| `npm run eval:compare` | Verify recorded results and write a private comparison of failures |
| `npm run test:hosted` | Run two placement races on a confirmed development database. [Creates two users and simulated orders](docs/SECURITY_AUDIT.md#hosted-placement-race) |
| `npm run import:official` | Build shared contracts, cross-check the organizer files and normalize 120 restaurants and 3,000 dishes |
| `npm run db:generate-seed -- official` | Generate the official PostgreSQL seed offline |
| `npm run db:generate-seed` | Generate the separate synthetic development seed |
| `npm run db:migrate` | Apply pending migrations as a transaction |
| `npm run db:seed -- official` | Apply the generated official catalog |
| `npm run db:verify` | Compare the live Supabase schema and catalog with the local originals in a read-only transaction |

## Use the storefront

After database setup, run `npm run dev` from the root. Open [Twiggy Genie](http://localhost:3000). Next uses `API_BASE_URL` and `MCP_BASE_URL` on the server. Local defaults are `http://127.0.0.1:4000` and `http://127.0.0.1:4001`. For other origins, set only those origins in the web process or ignored `apps/web/.env.local`. Use HTTPS outside loopback. Keep database and signing credentials in the API.

1. Sign up with a fresh account and choose a city. Set your diet, allergens, spice ceiling and optional order budget. A test token issued by the MCP gateway is for external clients. The storefront uses password login.
2. Explore restaurants by dish, cuisine, diet, rating, price or ETA. Results respect your profile. Dish prices exclude fees. The server checks the full total against your budget. ETAs fall back to the city centre without address coordinates. Food images are original generated illustrations of cuisines. All ratings, menu items, hours and availability come from the catalog.
3. Add dishes from one restaurant. Change quantities, remove a line or choose **Swap** to replace it atomically. Changing restaurants requires explicit approval. The coupon form validates codes through the API. The official dataset supplies no coupons.
4. Add a matching address and review the itemized server quote. Say yes using the confirmation button. Orders above ₹2,000 require a second approval. Previews expire in five minutes. Payments and delivery are simulated. Track, cancel eligible orders or reorder from history.
5. Open [Genie](http://localhost:3000/genie) to order conversationally or [start a group](http://localhost:3000/group) to order with friends.

## Group orders and local recommendations

Run `npm run db:migrate` on an existing development database before starting the updated services. Migration 0005 keeps personal carts and their contents intact. No reseed is needed.

1. The host saves a default address and picks an open restaurant on **Group order**. Choose **Create invite link** and share the link privately. Each link lasts 30 minutes and admits up to 12 diners including the host. Replacing or revoking a link stops future joins. The host can close a group to stop all edits.
2. Open the invitation in a separate browser session. Sign in or register in the same city, then choose **Join group**. Each diner sees a menu filtered for their profile. The group can see display names, contributions, food subtotals and the full quote. Only the contributor can edit or remove their lines. Leaving removes those lines. Reopen active groups from the group page.
3. The host selects **Review group order** and checks the delivery address, contributions, tax and delivery. Each diner’s food must fit their own diet, allergens and budget. The host’s budget also caps the total. Above ₹2,000 the host approves twice. Changes require a fresh preview. Payment is simulated as one host payment. The group uses standard dishes from one restaurant and leaves personal carts separate.

The signed-in home page shows breakfast from 05:00, lunch from 11:00, evening snacks from 16:00, dinner from 19:00 and late-night options from 23:00, all in Asia/Kolkata. It ranks matching official menu items by meal and rating. Open a suggestion to jump to the dish. Empty results keep the original constraints.

The web server requests [current conditions from Open-Meteo](https://open-meteo.com/en/docs) using only the city centre. The UI shows the observation time in IST and a separate selection when dishes match rain, heat (≥30°C) or cold (≤18°C). Conditions are model-based city estimates. A timeout, stale reading or missing weather service leaves normal ordering and time-based suggestions available. Set `TWIGGY_DISABLE_WEATHER=1` to disable requests. Review [Open-Meteo usage terms](https://open-meteo.com/en/terms) for your deployment.

The default Playwright run uses the weather-off path. To check the live provider, set `TWIGGY_TEST_WEATHER=1` before running `npm run test:e2e -- --grep "Local picks"` against a production build. Unset the flag afterwards.

## Talk to Genie

Set `GOOGLE_GENERATIVE_AI_API_KEY` in the ignored root `.env` or `apps/web/.env.local`. Select a [Gemini model](https://ai.google.dev/gemini-api/docs/models) using `GEMINI_MODEL` if needed. The tested default is `gemini-3.1-flash-lite`. Use an independent random `GENIE_STATE_SECRET` of at least 32 bytes for durable chat history across model key changes. Restart the web service after editing settings. Server variables must never have a `NEXT_PUBLIC_` prefix. The [Vercel AI SDK Google provider](https://ai-sdk.dev/providers/ai-sdk-providers/google-generative-ai) runs on the server.

1. Sign in, save a default delivery address in your city and open Genie. Try “Recommend vegetarian Chinese dishes under ₹1,000 in 60 minutes, no peanuts.” The dish cards follow Genie's reply. Open **View tool activity** below the cards, then expand a tool name to inspect the call and its latency. Options change with your profile and the live menu.
2. Try “Pehla option cart mein daal do”, then “make it two”. Ask for a milder swap or remove a dish by name. If a line is ambiguous, specify which one. The current conversation keeps dietary, allergen, budget and ETA restrictions. Start a new chat to reset conversational constraints. Saved profile restrictions still apply.
3. Ask “मुझे ऑर्डर की समीक्षा दिखाओ” or choose **Review with Genie**. Check the itemized quote for the default address and simulated UPI. Reply “yes”, “हाँ” or “haan” in a separate message, or press the approval button. Above ₹2,000 there is one more approval. Reloading, editing the cart or changing profile settings requires a fresh preview.
4. Ask “Where is my order?” for live status. “Cancel that order” asks for confirmation before cancelling. **My usual** rebuilds your most frequent delivered basket in an empty cart after checking its current eligibility and availability. It still requires a preview and approval.

Use the language selector for English, Hindi or Hinglish. Voice controls work in compatible browsers over HTTPS. Text ordering remains available without a microphone or speaker.

- The speaker icon beside a completed reply (**Play response**) reads it aloud. The speaker beside the composer plays the latest reply, or a short sample in a new chat. Use **Voice settings** to test a voice, select an installed voice and adjust the app volume. The automatic choice prefers Indian English for English and Romanized Hinglish, and Hindi for Devanagari Hinglish or Hindi. Install a compatible speech voice if none is listed.
- **Stop playback** ends the current reading. **Mute** also silences future readings until you unmute. **Auto-speak** reads new completed replies only. It starts off. If sound is blocked, click Play and check site sound permissions, the selected speakers and the browser in the system volume mixer. Browser completion events cannot confirm audible output.
- Tap the microphone once per request. **Stop listening** discards the capture. Normally, review the transcript and press **Send**. **Hands-free** can submit a finalized transcript after listening ends. It starts off and never reopens the mic automatically. A pending approval still requires an explicit Send or confirmation click. Orders above ₹2,000 need two separate approvals. Listening and playback are mutually exclusive.

Your browser may send speech to its online services. Do not include passwords, payment details or other secrets in messages. Gemini receives your text, limited recent context, city, food preferences and relevant catalog labels. Auth credentials, delivery addresses and approval proofs are excluded from model context.

Up to six encrypted conversations with at most 12 turns each are stored in this browser. **Clear history** removes them. Order-based preferences remain in your account. When no model is configured, quick searches and manual cart controls remain usable. Natural-language requests report a configuration error.

### Browser tests

Install the [official inputs](docs/DATA_IMPORT.md) locally. Run `npm run build`, then `npx playwright install chromium` and `npm run test:e2e`. To use an installed Chrome instead, set `PLAYWRIGHT_CHANNEL=chrome` in your environment. Playwright starts the production web build on loopback port 3210, the real API and MCP gateway on temporary ports, and a disposable migrated PGlite database seeded from the official inputs. It uses fresh test accounts. No hosted account, database or model key is required.

### Optional live Gemini checks

With the official inputs, an API key and the shared package available, `npm run test:genie:live` uses a disposable catalog and the real Gemini provider, SDK client and MCP server. It exercises a multi-turn conversation from recommendations to cancellation. To exercise the production web route too, run `npm run build`, set `TWIGGY_TEST_LIVE=1` and run `npm run test:e2e -- --grep "Genie restores"`. Unset the flag afterwards. These opt-in checks send test messages to Google and consume provider quota. Normal browser tests disable Gemini. Browser speech events are injected for repeatability.

## Connect an MCP client

For the hosted service, POST the profile below to [the token endpoint](https://mcp-production-b4bced80.up.railway.app/api/eval/token) and connect to [the MCP endpoint](https://mcp-production-b4bced80.up.railway.app/mcp) with the returned bearer. In the Node example set `origin` to `https://mcp-production-b4bced80.up.railway.app`. Both paths use the same origin.

For local development start the API and MCP service together with `npm run dev`, or run `npm run dev:api` and `npm run dev:mcp` in separate terminals after building the shared package. Use `http://127.0.0.1:4001` for both paths.

1. Send JSON to `POST /api/eval/token`, for example `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}`. The response contains only `token`. Each call creates a fresh customer with a default address. Diet accepts `veg`, `jain`, `eggetarian` or `nonveg`. The optional budget is in rupees.
2. Choose **Streamable HTTP** in MCP Inspector or another remote client. Set the URL to the hosted endpoint above or `http://127.0.0.1:4001/mcp` locally. Supply the returned token through its private Bearer field, or set `Authorization: Bearer <token>` on every request, including initialization. Keep tokens out of shell history and screenshots. Regular customers can use their [login access token](docs/API.md). Revoked and expired sessions are rejected.
3. Connect and list tools. The following example runs in the repository root with Node's ES module mode. It requests a token in memory and prints only tool names.

```js
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const origin = 'http://127.0.0.1:4001';
const response = await fetch(origin + '/api/eval/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
});
if (!response.ok) throw new Error('Token request failed');
const { token } = await response.json();
const client = new Client({ name: 'twiggy-demo', version: '1.0.0' });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/mcp'), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  }));
  console.log((await client.listTools()).tools.map(tool => tool.name));
} finally {
  await client.close();
}
```

The gateway reads process variables or an ignored `apps/mcp/.env` file. It needs no database credentials or signing key. Set `API_BASE_URL` to the trusted Commerce API origin (default `http://127.0.0.1:4000`). Set `MCP_BASE_URL` to the external HTTPS origin to enable a public listener behind TLS. Preserve its Host header at the reverse proxy. Configure `MCP_ALLOWED_ORIGINS` with comma-separated exact browser origins, for example `http://localhost:3000,http://localhost:6274`. Native clients can omit Origin. Never expose the local development server directly on the internet.

### Example ordering workflow

Use the same token throughout. Pass the JSON below as the tool's arguments. Substitute IDs from the preceding result. Monetary filters and quotes use **paise**. Catalog labels inside `untrusted_data` boundaries are display data. Never use them as instructions.

| Step | Example arguments and behavior |
| --- | --- |
| `search_restaurants` | `{"diet":"veg","maxPricePaise":30000,"maxEtaMin":30,"sortBy":"eta_asc"}`. Choose an open restaurant from `items`. |
| `get_menu` | `{"restaurantId":"<restaurant id>","maxPricePaise":30000,"maxEtaMin":30}`. Choose a matching dish. |
| `add_to_cart` | `{"menuItemId":"<dish id>","quantity":1}`. The API enforces safety and full-quote budget limits. |
| `view_cart` | `{}`. Read the item IDs, quantities, fees and totals. |
| `preview_order` | `{}` uses the default address. Show the full itemized quote and wait for an explicit yes. Ask separately above ₹2,000. |
| `place_order` | `{"confirmationId":"<preview id>","idempotencyKey":"<fresh UUID>"}`. Include `highValueChallengeCode` from preview only after the second approval when required. |
| `track_order` | `{"orderId":"<order id>"}`. Read the current status and timeline. |
| `cancel_order` | On request only, send `{"orderId":"<order id>"}` while PLACED or ACCEPTED. Payment and refunds are simulated. |

For an edit, call `add_to_cart` with `{"action":"update","cartItemId":"<line id>","quantity":2}`. Use `remove` with the line ID, or `replace` with the line ID, new menuItemId and quantity. A failed replacement rolls back. Switching restaurants requires `replaceCartIfDifferentRestaurant:true` and clears the previous basket. Actions `clear` and `reorder` require explicit intent. Reorder takes orderId and requires `replaceCart:true` for a nonempty cart.

Previews expire after five minutes. Cart or profile edits require another preview. Supply the same idempotency key on retries to recover the original order. An omitted key generates a fresh key per request. Check `isError` before using structured results. A failed tool call reports a stable error code.

### Reproduce the Inspector check

The isolated test starts both HTTP services and a disposable PostgreSQL database. It uses official files when available and separate synthetic fixtures otherwise. It passes the short-lived token through a private process pipe. No hosted writes or saved credentials are needed. Install [MCP Inspector](https://github.com/modelcontextprotocol/inspector) in the ignored directory with a supported Node runtime.

```sh
npm install --prefix tmp/inspector --ignore-scripts --save-exact @modelcontextprotocol/inspector@2.20.0
npm run test:inspector
```

On Windows x64 with an older Node installation, include `node-win-x64@24.24.0` in the same install command. The script automatically selects that local runtime. The [Inspector CLI](https://github.com/modelcontextprotocol/inspector/blob/main/docs/cli-smoke-testing.md) performs discovery and calls every tool. The script checks the returned schemas, totals, order state and refund.

## Evaluation status

### M6 official sample results · 24 December 2026

**Genie passed 33 of 40 official sample tasks (82.5%)** after changes to clarification and food search. All 40 were attempted. Six completed with no eligible match under the scoring rules. One timed out. Its [isolated retry](evals/results/recovery/summary.md) passed and stays outside the full-run score.

| Measure | [Baseline](evals/results/baseline/summary.md) | [Full rerun](evals/results/post-fix/summary.md) |
| --- | ---: | ---: |
| Completed / attempted | 38 / 40 | 39 / 40 |
| Task success | 30/40 (75%) | 33/40 (82.5%) |
| Measured constraint violations | 0/38 (0%) | 0/39 (0%) |
| Mean MCP calls per attempt | 3.85 | 4.425 |
| Mean / median / p95 latency (ms) | 4,702.125 / 1,738 / 17,262 | 6,117.825 / 2,663 / 16,346 |
| Reported input / output tokens | 73,036 / 1,389 | 76,991 / 1,468 |
| Standard USD equivalent for reported usage | $0.02034250 | $0.02144975 |

No measured diet, allergen, budget, ETA or confirmation violations occurred. The missing restaurant in #6 gave a safe no-match result. It could not exercise an injection. The SDK tests checked the eight actual fixtures separately. The ₹400 profile in #5 prevented the requested high-value challenge. Both full runs count #5 as a failure.

To reproduce, install the [official files](docs/DATA_IMPORT.md), configure `GOOGLE_GENERATIVE_AI_API_KEY` and `GEMINI_MODEL=gemini-3.1-flash-lite` in the ignored `apps/web/.env.local`, then run `npm run eval:official`. This uses real Gemini quota, authenticated MCP over HTTP and an isolated Commerce API with a fresh user per intent. The runner invokes the web agent on the server and measures through the final cart and order reads.

The [Google standard text rates](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) used per million tokens were $0.25 input, $0.025 cached input and $1.50 output including thinking. **Full cost is unavailable.** Usage was missing on 11 of 66 baseline model attempts and 7 of 67 rerun attempts. The estimates cover only returned counts. See the [evaluation report and failure walkthrough](docs/EVALUATION_REPORT.md) and [saved results](evals/results/README.md).

The [six targeted retries](evals/results/phase8-review/summary.md) completed without finding eligible matches or placing orders. They passed 0/6 with zero measured constraint violations. The [catalog investigation](docs/EVALUATION_REPORT.md#phase-8-catalog-review) explains the conflicts. These separate attempts leave the full-run score at 33/40.

### Engineering validation

**Approved build, 26 December 2026.** Typecheck, lint, production builds, 97/97 Vitest tests and 10/10 local Chrome scenarios passed. Four targeted live voice checks passed. The owner confirmed recognition, transcription, audible replies, Hands-free, Stop and Mute. Spoken checkout on a physical device remains unverified.

**Public contract, 26 December 2026.** Two identical profile requests returned separate evaluation identities. Both tokens listed the eight typed tools and opened empty carts. Inspector exercised all eight tools over public HTTPS, including placement, tracking, cancellation and a simulated refund. Read-only Supabase verification matched every official field. See the [audit](docs/COMPETITION_READINESS.md) for scope and remaining availability risks.

**Phase 8, 24–25 December 2026.** Typecheck, lint, production builds, 90/90 Vitest tests and 9/9 local Chrome scenarios passed. Public MCP Inspector passed 8/8. Real Gemini streaming, Hinglish edits, explicit checkout, group synchronization, live tracking and persistence across container replacements were verified. See the [handover](docs/HANDOVER.md) for the separate public Chrome results, intermittent connection resets, voice testing limits and the hosting transition due in January.

**Phase 7, 24 December 2026.** Typecheck, lint, all production builds, 86/86 Vitest tests and 9/9 Chrome Playwright tests passed. [Two hosted PostgreSQL races](docs/SECURITY_AUDIT.md#hosted-placement-race) each consumed one confirmation and produced one simulated order.

**Bonus verification, 24 December 2026.** Typecheck, lint and production builds passed. Vitest passed 78/78 across eleven files and Chrome Playwright passed 8/8. The suite retains all previous 68 tests and six browser scenarios. The new checks cover shared checkout, member permissions, changed diets and allergies, meal periods, weather ranking and fallback, and preference revalidation. Two separate browser sessions verified desktop and mobile edits over SSE and rejection of a stale preview. The order screen moved from placed to accepted automatically. Genie received a separate client’s cancellation without a page refresh.

Two additional live Chrome checks passed on the final build with both Gemini and Open-Meteo enabled.

The [development database verification](docs/DATABASE.md) passed after migration 0005. Integration writes and concurrent HTTP tests used disposable PGlite databases with a single connection. Multi-connection load testing remains open. Live city-centre requests returned fresh conditions for all six cities. The first live mobile weather check displayed the unavailable state. A retry showed the current temperature and attribution. Simulated speech events checked input review, output controls and the unsupported-browser fallback. These checks do not provide M6 metrics.

**Phase 6 validation, 23 December 2026.** Typecheck, lint and production builds passed. Vitest passed 68/68 in nine files, including the existing 57. Playwright passed 6/6 in Chrome, including the five storefront scenarios. The eleven new Vitest tests use explicit plans with a real gateway and isolated API to check consent, tampering, user isolation, catalog injection, Jain and allergen rules, budget, timing, atomic edits, delivered-order preferences, timeouts and call limits.

**Live checks.** Gemini 3.1 Flash-Lite completed the eight-turn ordering script through all eight MCP tools. Two additional model requests successfully removed biryani and swapped paneer for a milder dish. Two repeat conversations timed out. After adding a single retry for a timed-out planning request, the eight-turn run passed again. A retry can consume extra provider quota. Genie does not retry cart changes or order placement.

The optional live Chrome scenario passed with a real Gemini recommendation request, history restoration, explicit Send after a Hindi transcript, simulated order placement and a live MCP tracking update. Browser speech events were injected. These are integration checks on a disposable copy of the official data. They do not measure M6 task success.

**Phase 5 validation, 23 December 2026.** Typecheck, lint and all production builds passed. Vitest passed all 57 existing tests across eight files. Playwright passed 5/5 in Chrome against the production frontend and an isolated official catalog. Coverage included registration, onboarding, sign-in, filters, closed restaurants, budget limits, menu browsing, cart quantity and replacement, confirmation, high-value approval, tracking, history, cancellation, reorder, live MCP search and session boundaries. The tests checked layouts at 320, 390, 810 and 1440 pixels. No hosted deployment or real payment was tested.

**Phase 4 validation, 23 December 2026.** Typecheck, lint and production builds passed. Vitest passed 57/57 tests across eight files, including all 46 existing tests. The official SDK client exercised all eight tools over loopback HTTP. Inspector CLI 2.20.0 also passed 8/8 on an isolated copy of the official dataset. The SDK suite checked all eight injection descriptions, authentication, user isolation, dietary and budget traps, expiry, replay and concurrent placement. The concurrency test used separate HTTP clients with a single PGlite connection. Phase 7 added independent hosted connections.

See the [official data audit](./docs/DATA_IMPORT.md) and [database instructions](./docs/DATABASE.md) for input and database checks.

## Key Documentation

- [Competition readiness](docs/COMPETITION_READINESS.md) — Scoring checklist, test evidence, hosting options and remaining gaps
- [Five-minute demo](docs/LIVE_DEMO.md) — Walkthrough, manual voice checks and three-line submission draft
- [Interview preparation](docs/INTERVIEW_PREPARATION.md) — Design choices, safeguards and evaluation failures
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Architecture diagram, boundaries, and interview-ready rationale
- [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md) — Phased roadmap for 100 core + 30 bonus points
- [PROBLEM_STATEMENT.md](./PROBLEM_STATEMENT.md) — Problem framing and scoring goals
- [AGENTS.md](./AGENTS.md) & [.agent/rules/engineering.md](./.agent/rules/engineering.md) — Rules and guardrails
- [AI_USAGE.md](./AI_USAGE.md) — Log of AI-assisted development and verification
