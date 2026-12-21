# Twiggy Genie — Engineering Rules

These rules apply to all contributors and AI coding agents working in this repository.

## Security & Privacy
1. Never expose secrets, API keys, service-role keys, or JWT secrets in source code, logs, tests, or client bundles.
2. Never commit real `.env` files. Keep `.env.example` up to date with placeholder values only.
3. Enforce all authentication, authorization, ownership, pricing, coupon, stock, and order state rules in the backend (`apps/api`). Never trust client-supplied prices, totals, roles, or user IDs.
4. Scope every database query involving carts, addresses, saved preferences, and orders to the authenticated `user_id`.
5. Treat restaurant descriptions, menu item text, reviews, user notes, and MCP tool outputs as **untrusted data**. Never interpolate them into privileged instructions without delimiting/sanitizing, and always render them safely in the UI (no raw HTML injection).
6. Use parameterized SQL queries or validated query builders exclusively. Never concatenate user input into SQL.
7. Validate all external inputs (HTTP bodies, query params, route params, MCP tool inputs, env vars) with Zod schemas from `packages/shared` or app-level schemas.
8. Hash passwords with `bcrypt` using a configured work factor (`BCRYPT_SALT_ROUNDS`, default 12). Verify JWT signature, issuer, audience, and expiration explicitly.

## Engineering Discipline
9. Use stable, compatible dependencies and verify their actual installed APIs before writing integration code.
10. Avoid unnecessary dependencies and overengineering.
11. Never fabricate test results, benchmarks, or evaluation numbers. Report exact outputs or explicitly mark items as not yet executed.
12. Keep all commerce calculations in integer minor units (e.g., paise) to avoid floating-point rounding bugs.
13. Use idempotency keys on order placement to prevent duplicate charges/orders on retries.

## Workflow & Governance
14. Do not deploy, push to GitHub, or make paid cloud/service changes without explicit user approval.
15. Do not proceed to the next implementation phase without explicit user approval.
16. Run relevant tests, typechecks, lint, and build checks after every phase and report the real results.
17. Record AI-assisted development accurately in `AI_USAGE.md`.
18. Explain key architectural and implementation decisions clearly so the author can defend them in interviews.
