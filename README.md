# Twiggy Genie

An AI-powered food delivery platform that lets users discover food, manage carts, and place orders through **any MCP-compatible AI assistant** (Streamable HTTP) and through our own **Genie web application** (Next.js + Gemini via Vercel AI SDK).

> **23 December 2026** — The Supabase development database contains 120 official restaurants and 3,000 official dishes. The [REST API](docs/API.md) implements authentication, profile and addresses, search, carts, confirmed checkout and simulated order tracking. MCP tools, Genie, the web ordering flow, bonus features and M6 evaluations remain planned.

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
- **MCP:** Official MCP TypeScript SDK (`@modelcontextprotocol/server`, `@modelcontextprotocol/express`, `@modelcontextprotocol/node` or `@modelcontextprotocol/sdk`), Streamable HTTP transport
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

The repository includes synthetic fixtures. The original competition dataset and generated outputs stay local. With no official inputs, `npm test` skips the seven dataset checks and one official checkout test. Authorized participants can follow the [dataset setup](docs/DATA_IMPORT.md) and run `npm run test:official` to rebuild the catalog and seed and check the files.

1. **Prerequisites:** Node.js `>=22` (verified with `v24.11.0`), npm `>=10`.
2. **Copy env template:**
   ```bash
   cp .env.example .env
   ```
   Skip the copy if `.env` already exists. Configure DATABASE_URL with verified TLS. Generate separate random values for JWT_SECRET and JWT_REFRESH_SECRET with at least 32 characters each. Never commit `.env`.
3. **Install dependencies:**
   ```bash
   npm install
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
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run import:official` | Build shared contracts, cross-check the organizer files and normalize 120 restaurants and 3,000 dishes |
| `npm run db:generate-seed -- official` | Generate the official PostgreSQL seed offline |
| `npm run db:generate-seed` | Generate the separate synthetic development seed |
| `npm run db:migrate` | Apply pending migrations as a transaction |
| `npm run db:seed -- official` | Apply the generated official catalog |
| `npm run db:verify` | Compare the live Supabase schema and catalog with the local originals in a read-only transaction |

## Test access and evaluation status

Each call to `POST /api/eval/token` creates a fresh isolated account with a default address. For a regular login, register a new customer using the [authentication routes](docs/API.md). There are no shared test passwords. With the API running, this shell example keeps the bearer token out of terminal output.

```sh
TOKEN=$(curl -fsS -X POST http://localhost:4000/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')
printf 'Authorization: Bearer %s\n' "$TOKEN" | curl -fsS -H @- http://localhost:4000/api/v1/cart
unset TOKEN
```

The token works on protected API routes. Phase 4 will forward the same per-user bearer token through Streamable HTTP at `http://localhost:4001/mcp`. The current MCP stub returns 501. The required tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`.

All 40 supplied intent profiles validate offline. **M6 has not run.** Report success, constraint violations, average tool calls, latency and cost here after running at least 25 sample intents end to end. See the [official data audit](./docs/DATA_IMPORT.md) and [database instructions](./docs/DATABASE.md).

## Key Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Architecture diagram, boundaries, and interview-ready rationale
- [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md) — Phased roadmap for 100 core + 30 bonus points
- [PROBLEM_STATEMENT.md](./PROBLEM_STATEMENT.md) — Problem framing and scoring goals
- [AGENTS.md](./AGENTS.md) & [.agent/rules/engineering.md](./.agent/rules/engineering.md) — Rules and guardrails
- [AI_USAGE.md](./AI_USAGE.md) — Log of AI-assisted development and verification
