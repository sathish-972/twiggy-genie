# Twiggy Genie

An AI-powered food delivery platform that lets users discover food, manage carts, and place orders through **any MCP-compatible AI assistant** (Streamable HTTP) and through our own **Genie web application** (Next.js + Gemini via Vercel AI SDK).

> **Status as of 21 December 2026** — Shared contracts, dataset import, migrations and deterministic seeds are implemented. The official catalog was verified with local embedded PostgreSQL. Hosted Supabase is unverified. The API has a health route and bootstrap middleware. Authentication, commerce routes, MCP tools and Genie are pending. See the [Phase 3 checklist](./docs/IMPLEMENTATION_PLAN.md#phase-3--backend-api-appsapi-port-4000).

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

The repository includes synthetic fixtures. The original competition dataset and generated outputs stay local. With no official inputs, `npm test` runs the independent suite and explicitly skips the seven dataset checks. Authorized participants can follow the [dataset setup](docs/DATA_IMPORT.md) and run `npm run test:official` to rebuild the catalog and seed and run those checks.

1. **Prerequisites:** Node.js `>=22` (verified with `v24.11.0`), npm `>=10`.
2. **Copy env template:**
   ```bash
   cp .env.example .env
   ```
   Fill in local secrets (never commit `.env`).
3. **Install dependencies:**
   ```bash
   npm install
   ```
4. **Build shared package & apps:**
   ```bash
   npm run build
   ```
5. **Run all services in development:**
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

## Test access and evaluation status

**Planned contract.** The token route has no handler yet. `POST /mcp` currently returns 501. There is no working test login. Once the API and MCP implementations are available, request a fresh test account from the API with this profile.

```sh
curl -X POST http://localhost:4000/api/eval/token -H "Content-Type: application/json" -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Use the returned `token` as the per-user bearer token in your Streamable HTTP client at `http://localhost:4001/mcp`. Keep tokens private. The required tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`.

All 40 supplied intent profiles validate offline. **M6 has not run.** Report success, constraint violations, average tool calls, latency and cost here after running at least 25 sample intents end to end. See the [official data audit](./docs/DATA_IMPORT.md) and [database instructions](./docs/DATABASE.md).

## Key Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Architecture diagram, boundaries, and interview-ready rationale
- [docs/IMPLEMENTATION_PLAN.md](./docs/IMPLEMENTATION_PLAN.md) — Phased roadmap for 100 core + 30 bonus points
- [PROBLEM_STATEMENT.md](./PROBLEM_STATEMENT.md) — Problem framing and scoring goals
- [AGENTS.md](./AGENTS.md) & [.agent/rules/engineering.md](./.agent/rules/engineering.md) — Rules and guardrails
- [AI_USAGE.md](./AI_USAGE.md) — Log of AI-assisted development and verification
