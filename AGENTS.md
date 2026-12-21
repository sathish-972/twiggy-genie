# Twiggy Genie — Agent Instructions (`AGENTS.md`)

Welcome, agent. This file defines repository conventions, architecture boundaries, and guardrails for **Twiggy Genie**.

## Repository Layout
- `apps/web` — Next.js (TypeScript, Tailwind CSS, shadcn/ui) web client & Genie AI chat interface (port `3000`).
- `apps/api` — Express (TypeScript) REST backend, auth, commerce engine, and Supabase PostgreSQL access (port `4000`).
- `apps/mcp` — Official MCP TypeScript SDK server using Streamable HTTP transport (port `4001`).
- `packages/shared` — Shared Zod schemas, TypeScript domain types, money helpers, error codes, and constants.
- `database/migrations` — Ordered, idempotent PostgreSQL schema migrations.
- `database/seed` — Deterministic seed scripts/data for development and evals.
- `data` — Curated restaurant/menu fixtures and dataset notes.
- `evals/results` — AI/MCP evaluation harnesses and **verified** run outputs only.
- `tests` — Cross-service integration tests and Playwright E2E tests.
- `docs` — Architecture decision records, security docs, MCP tool specs, and `IMPLEMENTATION_PLAN.md`.
- `.agent/rules` — Mandatory engineering and security rules.

## Commands
Run from repo root:
- `npm run dev` — Start web (3000), api (4000), and mcp (4001) in parallel (or individual `dev:web`, `dev:api`, `dev:mcp`).
- `npm run build` — Build shared package and all apps.
- `npm run typecheck` — TypeScript check across all workspaces.
- `npm run lint` — ESLint check across all workspaces.
- `npm run test` — Run Vitest unit/integration tests across workspaces.
- `npm run test:e2e` — Run Playwright end-to-end tests.

## Critical Architectural Boundaries
- `apps/web` **never** connects directly to PostgreSQL or holds `SUPABASE_SERVICE_ROLE_KEY` / `JWT_SECRET`.
- `apps/mcp` **delegates** all state-changing commerce operations to `apps/api` (or shared validated domain services behind the exact same backend authorization/ownership checks) — MCP is an adapter, never a bypass.
- `packages/shared` contains **no** secrets, server-only SDKs, or Node-only runtime dependencies so it works safely in browser, Node API, and MCP server.
- All monetary values use integer minor units (paise, `100 paise = ₹1`).

## Mandatory Rules
Read and follow `.agent/rules/engineering.md` before making any changes.
- Wait for explicit user approval before advancing phases, deploying, pushing to GitHub, or enabling paid services.
- Never fabricate test or evaluation results.
- Log AI-assisted work in `AI_USAGE.md`.
