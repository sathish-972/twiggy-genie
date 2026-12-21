# Database Architecture & Operations (Supabase PostgreSQL)

> [!NOTE]
> Local verification used a disposable PostgreSQL instance in PGlite 0.6.4. All three SQL migrations and the official seed ran twice. All restaurant and dish fields matched the source after price conversion. Both mixed-source attempts rolled back. The hosted Supabase connection, roles, grants and live transaction behavior remain unverified.

## Migrations (`database/migrations/`)
| File | Purpose |
| --- | --- |
| `0001_initial_schema.sql` | Tables, constraints, integer-paise money checks, tri-state allergen check (`unknown` + `NULL` vs `verified` + `TEXT[]`), diet profile (`veg`/`jain`/`eggetarian`/`nonveg`) vs dish classification (`veg`/`vegan`/`egg`/`non_veg`), `order_confirmations` with cart-version/price/high-value (> ₹2,000) checks, `orders` with `confirmation_id UNIQUE` + `UNIQUE(user_id, idempotency_key)`, triggers bumping `cart_version` and invalidating `PENDING` confirmations on cart changes. |
| `0002_indexes_and_rls.sql` | Trigram/GIN search indexes, user-ownership & expiry hot-path indexes, and Supabase RLS deny-by-default baseline on all user-scoped tables. |
| `0003_transaction_boundaries.sql` | Canonical locking/transaction sequence for `preview_order`, `place_order`, and `cancel_order`, plus `v_active_order_confirmations` view. |

## Deterministic Seed (`database/seed/`)
- [generate-seed.ts](../database/seed/generate-seed.ts) reads validated fixtures via `@twiggy-genie/shared` and emits byte-identical, idempotent SQL (`ON CONFLICT DO UPDATE`).
- `0001_synthetic_dev_seed.sql` is strictly labeled `SYNTHETIC DEVELOPMENT FIXTURES ONLY` (`data_source = 'synthetic_dev'`).
- Official competition data stays separate (`data/official/` -> `0002_official_seed.sql`, `data_source = 'official'`).
- No plaintext passwords, JWT secrets, or real user accounts are included in seed files.

## Commands

Generate the catalog offline using the [import workflow](DATA_IMPORT.md). For live use, configure the intended database locally through `DATABASE_URL`. Choose one seed per database. Both seeds lock the catalog tables in a transaction, reject another data source and upsert by ID. No automatic deletion or reset is performed.

```bash
npm run db:migrate
npm run db:seed -- official
```

For a separate development database, use `npm run db:seed -- synthetic` after applying migrations. The default target without an argument is synthetic.
