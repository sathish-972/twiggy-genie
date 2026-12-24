# Database Architecture & Operations (Supabase PostgreSQL)

> [!NOTE]
> On 23 December 2026 the owner confirmed the development target. Supabase PostgreSQL 17 accepted a verified TLS connection. Four migrations and the official seed ran there. A read-only snapshot verified all 120 restaurants, all 3,000 dishes, 25 dishes per menu, all source fields, 121 validated constraints, 22 named indexes, 12 enabled triggers and RLS on all 14 tables. The project tables and active-confirmations view had no browser-role access. Synthetic fixtures and API write tests run in disposable local PGlite instances.

## Migrations (`database/migrations/`)
On 24 December 2026 the development project applied only migration 0005. A read-only verification found five migrations, 17 RLS tables, no browser grants, 140 validated constraints, 25 named indexes and 14 enabled triggers. All 120 restaurants and 3,000 dishes still matched the official files. No data was reseeded.

| File | Purpose |
| --- | --- |
| `0001_initial_schema.sql` | Tables, constraints, integer-paise money checks, tri-state allergen check (`unknown` + `NULL` vs `verified` + `TEXT[]`), diet profile (`veg`/`jain`/`eggetarian`/`nonveg`) vs dish classification (`veg`/`vegan`/`egg`/`non_veg`), `order_confirmations` with cart-version/price/high-value (> ₹2,000) checks, `orders` with `confirmation_id UNIQUE` + `UNIQUE(user_id, idempotency_key)`, triggers bumping `cart_version` and invalidating `PENDING` confirmations on cart changes. |
| `0002_indexes_and_rls.sql` | Trigram/GIN search indexes, user-ownership & expiry hot-path indexes, and Supabase RLS deny-by-default baseline on all user-scoped tables. |
| `0003_transaction_boundaries.sql` | Canonical locking/transaction sequence for `preview_order`, `place_order`, and `cancel_order`, plus `v_active_order_confirmations` view. |
| `0004_api_only_access.sql` | Enable RLS on catalog and migration tables. Revoke browser access on project tables and the view. Make the view run with invoker privileges. |
| `0005_group_orders.sql` | Add persistent groups, members and contributions, version triggers, restricted grants and an exclusive personal or group reference on each quote. |

The runner applies the ledger and all pending DDL in one transaction. Supabase default grants could otherwise allow browser access before the last migration commits. Backend access requires an appropriately privileged server connection. No browser role receives a direct SQL access policy. The backend enforces per-user ownership even when the database role can bypass RLS.

## Deterministic Seed (`database/seed/`)
- [generate-seed.ts](../database/seed/generate-seed.ts) reads validated fixtures via `@twiggy-genie/shared` and emits byte-identical, idempotent SQL (`ON CONFLICT DO UPDATE`).
- `0001_synthetic_dev_seed.sql` is strictly labeled `SYNTHETIC DEVELOPMENT FIXTURES ONLY` (`data_source = 'synthetic_dev'`).
- Official competition data stays separate (`data/official/` -> `0002_official_seed.sql`, `data_source = 'official'`).
- No plaintext passwords, JWT secrets, or real user accounts are included in seed files.

## Commands

Generate the catalog offline using the [import workflow](DATA_IMPORT.md). For live use, configure the intended database locally through `DATABASE_URL`. Choose one seed per database. Both seeds lock the catalog tables in a transaction, reject another data source and upsert by ID. No automatic deletion or reset is performed.

```bash
npm run test:official
npm run db:migrate
npm run db:seed -- official
npm run db:verify
```

Use a verified TLS connection for Supabase. Obtain the public root certificate from the [Supabase SSL settings](https://supabase.com/docs/guides/platform/ssl-enforcement). Put the file under the ignored `.supabase/` directory. Set `sslmode=verify-full` and `sslrootcert` to its absolute local path in the database connection parameters. Keep the full URL only in ignored local settings. The verifier checks the schema and original files in a read-only repeatable-read transaction.

For a separate development database, use `npm run db:seed -- synthetic` after applying migrations. The runner requires an explicit target. Never run this command against the official development database.
